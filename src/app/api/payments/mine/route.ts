import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { PAYMENTS_COLLECTION } from "@/lib/server/paymentLedger";
import type { MyCardPayment, Payment } from "@/types";

export const runtime = "nodejs";
/** A list that changes when money moves; nothing here may be cached. */
export const dynamic = "force-dynamic";

/**
 * 💳 "გადახდები" in the portal: the signed-in client's OWN card payments.
 *
 * The ledger stays closed to browsers (firestore.rules), clients included:
 * every record carries Flitt's ids, the merchant, the checkout address and a
 * log of every report, none of which a client needs and all of which a
 * browser could probe. This route reads it with the Admin SDK for the uid in
 * the verified token, and hands back three fields per payment.
 *
 * Only payments that took money: `paid`, and `reversed` (paid, then sent
 * back). An abandoned page or a declined card is not a payment to list.
 *
 * The amount returned is the larger of what we refunded and what Flitt
 * reported reversed, so a refund an admin made in Flitt's own portal still
 * shows up for the client once it has been reported (or re-checked).
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let admin: ReturnType<typeof getAdmin>;
  try {
    admin = getAdmin();
  } catch (e) {
    return NextResponse.json(
      { error: "server_misconfigured", detail: (e as Error).message },
      { status: 500 },
    );
  }

  let uid: string;
  try {
    uid = (await admin.auth.verifyIdToken(idToken)).uid;
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const snap = await admin.db
    .collection(PAYMENTS_COLLECTION)
    .where("uid", "==", uid)
    .get();

  const payments: MyCardPayment[] = snap.docs
    .map((d) => d.data() as Payment)
    .filter((p) => p.state === "paid" || p.state === "reversed")
    .map((p) => ({
      at: p.paidAt ?? p.createdAt,
      amount: p.amount,
      refundedAmount: Math.max(p.refundedAmount ?? 0, p.flittReversedAmount ?? 0),
    }))
    .sort((a, b) => b.at.localeCompare(a.at));

  return NextResponse.json({ payments });
}
