import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { renderPasswordResetEmail } from "@/lib/email/passwordResetEmail";
import { reportError, reportMessage } from "@/lib/server/report";
import {
  decideResetRate,
  isEmailAddress,
  oobCodeFrom,
  PASSWORD_RESETS_COLLECTION,
  resetKey,
  resetPageUrl,
  sendWithResend,
  type ResetRate,
} from "@/lib/server/passwordReset";

// firebase-admin and node:crypto need the Node.js runtime (not Edge).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The one answer every valid address gets, sent or not. See below for why.
 */
const SAME_FOR_EVERYONE = { ok: true } as const;

/**
 * ✉️ "Send me a reset link", in our words, from our address, to our page.
 *
 * Body `{ email }`. Answers:
 *
 *   400  not an email address at all. Says nothing about any account.
 *   503  `{ fallback: true }`: this deployment cannot send (no Resend key, or
 *        no Firebase admin). /forgot-password then asks Firebase to send its
 *        own email exactly as before, so a missing key degrades the look of
 *        the email, never the ability to reset.
 *   200  the same `{ ok: true }` for EVERY other case: sent, no such account,
 *        over the rate limit, or a send that failed. Whether an address has
 *        an account is not something this endpoint will tell whoever asks,
 *        and an attacker cannot use the answer, or a 429, to find out.
 *
 * 🔒 The link and its code are never logged: anyone holding them can set the
 * account's password for the next hour.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { email?: unknown };
  if (!isEmailAddress(body.email)) {
    return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  }
  const email = body.email.trim().toLowerCase();

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({ fallback: true }, { status: 503 });
  }

  let admin: ReturnType<typeof getAdmin>;
  try {
    admin = getAdmin();
  } catch {
    return NextResponse.json({ fallback: true }, { status: 503 });
  }

  // ⏱ Counted per address whether or not it has an account (see
  // `decideResetRate`), in a transaction so two requests in the same second
  // cannot both pass.
  const now = new Date();
  const rateRef = admin.db.collection(PASSWORD_RESETS_COLLECTION).doc(resetKey(email));
  let allowed: boolean;
  try {
    allowed = await admin.db.runTransaction(async (tx) => {
      const snap = await tx.get(rateRef);
      const decision = decideResetRate(
        snap.exists ? (snap.data() as ResetRate) : null,
        now,
      );
      if (decision.allowed) tx.set(rateRef, decision.next);
      return decision.allowed;
    });
  } catch (e) {
    console.error(`[auth] reset rate check failed: ${(e as Error).message}`);
    reportError(e, "auth", { what: "reset_rate_check" });
    return NextResponse.json({ fallback: true }, { status: 503 });
  }
  if (!allowed) return NextResponse.json(SAME_FOR_EVERYONE);

  // WITHOUT actionCodeSettings: Firebase's own continue URL is irrelevant,
  // only the one-time code is taken from the link it returns.
  let link: string;
  try {
    link = await admin.auth.generatePasswordResetLink(email);
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (code !== "auth/user-not-found" && code !== "auth/email-not-found") {
      console.error(`[auth] reset link could not be generated: ${code || (e as Error).message}`);
      reportMessage("reset link could not be generated", "error", "auth", { code });
    }
    return NextResponse.json(SAME_FOR_EVERYONE);
  }

  const oobCode = oobCodeFrom(link);
  if (!oobCode) {
    console.error("[auth] reset link from Firebase carried no oobCode");
    reportMessage("reset link carried no oobCode", "error", "auth");
    return NextResponse.json(SAME_FOR_EVERYONE);
  }

  const message = renderPasswordResetEmail(
    resetPageUrl(new URL(request.url).origin, oobCode),
  );
  const sent = await sendWithResend(apiKey, { to: email, ...message });
  if (!sent.ok) {
    // Logged without the address or the link; the reason is Resend's status.
    console.error(`[auth] reset email not sent: ${sent.reason}`);
    // Reported loudly: the client was told a link is on its way.
    reportMessage("reset email not sent", "error", "auth", { reason: sent.reason });
  }
  return NextResponse.json(SAME_FOR_EVERYONE);
}
