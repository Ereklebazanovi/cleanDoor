/**
 * Password reset by email, sent by us through Resend instead of by Firebase.
 *
 * 🔑 Firebase still owns the secret part: `generatePasswordResetLink` mints
 * the one-time code (`oobCode`), and the client SDK on /reset-password checks
 * and spends it. What moves here is only the envelope: the sender, the words,
 * the language and the address the link opens on.
 *
 * Everything that can be decided without a network is a pure function below
 * and a unit test in `tests/accounts.test.mjs`.
 */
import { createHash } from "node:crypto";
import { tbilisiDayKey } from "@/lib/date";

/** `passwordResets/{resetKey(email)}`: server-only, see firestore.rules. */
export const PASSWORD_RESETS_COLLECTION = "passwordResets";

/** At most one email per address per minute... */
export const RESET_MIN_INTERVAL_MS = 60_000;
/** ...and five per Tbilisi day. */
export const RESET_MAX_PER_DAY = 5;

export const RESET_FROM = "Clean Door <noreply@cleandoor.ge>";

/** What is stored per address. */
export interface ResetRate {
  /** ISO instant of the last email sent. */
  lastAt: string;
  /** Tbilisi day (`YYYY-MM-DD`) that `count` belongs to. */
  day: string;
  count: number;
}

/**
 * The address's document id: a SHA-256 of the lowercased address, so the
 * collection holds no email addresses, only a counter per hash. Lowercased
 * because Firebase Auth treats `A@x.ge` and `a@x.ge` as one account, and a
 * limit that two spellings could double is not a limit.
 */
export function resetKey(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase(), "utf8").digest("hex");
}

/**
 * Something that can be an email address, and no more: the same shape the
 * rules require of a lead (`.+@.+\..+`), no whitespace, at most 200
 * characters. Whether it has an account is deliberately not this function's
 * business.
 */
export function isEmailAddress(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length <= 200 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  );
}

/**
 * ⏱ May another reset email go to this address now? Pure.
 *
 * Applied to EVERY address, with or without an account: a limit only on
 * real accounts would be a way to find out which addresses are real. Over
 * the limit the caller answers exactly as it does for a sent email; the
 * person asking learns nothing either way, and the inbox being flooded is
 * spared.
 *
 * A refusal changes nothing stored, so hammering the button does not push
 * the minute forward; only an email actually sent counts.
 */
export function decideResetRate(
  current: ResetRate | null,
  now: Date,
): { allowed: true; next: ResetRate } | { allowed: false } {
  if (
    current &&
    now.getTime() - new Date(current.lastAt).getTime() < RESET_MIN_INTERVAL_MS
  ) {
    return { allowed: false };
  }
  const day = tbilisiDayKey(now);
  const sentToday = current?.day === day ? current.count : 0;
  if (sentToday >= RESET_MAX_PER_DAY) return { allowed: false };
  return {
    allowed: true,
    next: { lastAt: now.toISOString(), day, count: sentToday + 1 },
  };
}

/**
 * The one-time code out of the link Firebase generated, or `null`. The link
 * itself points at Firebase's hosted handler, which we never send anyone to.
 */
export function oobCodeFrom(link: string): string | null {
  try {
    return new URL(link).searchParams.get("oobCode") || null;
  } catch {
    return null;
  }
}

/** Where the client goes to choose a new password: our page, on our domain. */
export function resetPageUrl(origin: string, oobCode: string): string {
  const url = new URL("/reset-password", origin);
  url.searchParams.set("oobCode", oobCode);
  return url.toString();
}

/**
 * Send one email through Resend's REST API. `ok: false` with a reason on any
 * failure, never a throw. The reason is Resend's status and error name only:
 * the message body holds the reset link, and that never goes into a log.
 */
export async function sendWithResend(
  apiKey: string,
  message: { to: string; subject: string; html: string; text: string },
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: RESET_FROM,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { ok: false, reason: `network: ${(e as Error).name}` };
  }
  const data = (await res.json().catch(() => ({}))) as { id?: string; name?: string };
  if (!res.ok) return { ok: false, reason: `http_${res.status} ${data.name ?? ""}`.trim() };
  return { ok: true, id: String(data.id ?? "") };
}
