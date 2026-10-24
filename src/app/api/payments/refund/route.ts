import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdmin } from "@/lib/firebaseAdmin";
import { addDays, isCreditDays, isRefundReason } from "@/lib/billing";
import { flittConfig, reverseFlittOrder } from "@/lib/server/flitt";
import { notifyUser } from "@/lib/server/notify";
import {
  decideRefund,
  isOrderId,
  PAYMENTS_COLLECTION,
} from "@/lib/server/paymentLedger";
import { kept } from "@/lib/server/settlePayment";
import { buildEvent } from "@/lib/sms/events";
import type { Payment, PaymentRefund, Subscription, User } from "@/types";

// firebase-admin and node:crypto need the Node.js runtime (not Edge).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/**
 * Flitt may take up to 15 s to answer, and what comes AFTER its answer is the
 * part that must not be cut off: the record of money that has already moved.
 */
export const maxDuration = 60;

/**
 * 💸 Send `days` of a card month back to the client's card. Admin only.
 *
 * Body `{ orderId, days, reason }`: days 1 to 30 of the 30-day cycle, priced
 * from what THIS order took (`refundTetri`), reason `company_fault` or
 * `other`. What may be refunded at all is `decideRefund`'s call.
 *
 * Three steps, because the middle one is a bank and cannot be part of a
 * database transaction:
 *
 *   1. RESERVE. In a transaction, check everything and write
 *      `refundInFlight` on the order. A second admin, or the same one
 *      clicking twice, finds it and is refused (`in_flight`) instead of
 *      sending the money back twice.
 *   2. ASK FLITT (`reverseFlittOrder`, signed both ways).
 *   3. RECORD, in one transaction: the order's new `refundedAmount`, the
 *      refund in `refunds/`, a line in `events/`, `reversed` once the whole
 *      amount is back, and `days` × 24 h taken off the subscription's
 *      `paidUntil` (its status is left alone: `effectiveStatus` reads it from
 *      the date). Or, if Flitt said no: clear the reservation, keep the
 *      error on the order, and answer 502.
 *
 * If step 3 itself fails after Flitt said yes, the reservation is left in
 * place on purpose. The money has moved and our records do not say so yet;
 * blocking further refunds on that order until a person has looked is the
 * only answer that cannot send it back twice. It is logged loudly.
 *
 * The client is told in the app and by SMS, after the commit.
 */
export async function POST(request: Request) {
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

  let callerUid: string;
  try {
    callerUid = (await admin.auth.verifyIdToken(idToken)).uid;
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const db = admin.db;
  const caller = await db.collection("users").doc(callerUid).get();
  if (!caller.exists || (caller.data() as User).role !== "admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const cfg = flittConfig();
  if (!cfg.ok) {
    return NextResponse.json({ error: "payments_unavailable" }, { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    orderId?: unknown;
    days?: unknown;
    reason?: unknown;
  };
  const { orderId, days, reason } = body;
  if (!isOrderId(orderId)) {
    return NextResponse.json({ error: "invalid_order" }, { status: 400 });
  }
  // The same 1-30 whole days as a credit: a share of one 30-day cycle.
  if (!isCreditDays(days)) {
    return NextResponse.json({ error: "invalid_days" }, { status: 400 });
  }
  if (!isRefundReason(reason)) {
    return NextResponse.json({ error: "invalid_reason" }, { status: 400 });
  }

  const ref = db.collection(PAYMENTS_COLLECTION).doc(orderId);
  const nowISO = new Date().toISOString();

  // ── 1. Reserve ────────────────────────────────────────────────────────────
  let reserved: ReturnType<typeof decideRefund>;
  try {
    reserved = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const record = snap.exists ? (snap.data() as Payment) : null;
      const decision = decideRefund(record, {
        days,
        merchantId: cfg.config.merchantId,
      });
      if (!decision.ok) return decision;
      tx.update(ref, {
        refundInFlight: { days, amount: decision.amount, by: callerUid, at: nowISO },
      });
      return decision;
    });
  } catch (e) {
    // Nothing reserved, nothing asked of Flitt: safe to press again.
    return NextResponse.json(
      { error: "write_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }
  if (!reserved.ok) {
    return NextResponse.json(
      { error: reserved.reason },
      { status: reserved.reason === "no_such_order" ? 404 : 409 },
    );
  }
  const amount = reserved.amount;

  // ── 2. Ask Flitt ──────────────────────────────────────────────────────────
  const reversed = await reverseFlittOrder(cfg.config, { orderId, amountTetri: amount });

  if (!reversed.ok) {
    console.error(
      `[payments] refund of ${amount} on ${orderId} refused: ${reversed.error.code} ${reversed.error.message}`,
    );
    await ref
      .update({
        refundInFlight: FieldValue.delete(),
        refundError: { ...reversed.error, at: new Date().toISOString() },
      })
      .catch(() => {});
    return NextResponse.json(
      { error: "refund_failed", code: reversed.error.code, detail: reversed.error.message },
      { status: 502 },
    );
  }

  // ── 3. Record ─────────────────────────────────────────────────────────────
  const { reverseId, reply } = reversed.value;
  const refundRef = ref.collection("refunds").doc();
  const eventRef = ref.collection("events").doc();
  let outcome: { uid: string; refundedAmount: number; full: boolean; paidUntil?: string };
  try {
    outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const record = snap.data() as Payment;
      const subRef = db.collection("subscriptions").doc(record.uid);
      const subSnap = await tx.get(subRef);

      const refundedAmount = (record.refundedAmount ?? 0) + amount;
      const full = refundedAmount >= record.amount;
      tx.update(ref, {
        refundedAmount,
        refundInFlight: FieldValue.delete(),
        refundError: FieldValue.delete(),
        ...(full ? { state: "reversed", reversedAt: nowISO } : {}),
      });
      const entry: PaymentRefund = {
        amount,
        days,
        reason,
        by: callerUid,
        at: nowISO,
        reverseId,
      };
      tx.create(refundRef, entry);
      tx.set(eventRef, {
        receivedAt: nowISO,
        via: "admin",
        decision: "refund",
        by: callerUid,
        report: { ...kept(reply), ...(reverseId ? { reverse_id: reverseId } : {}) },
      });

      // The days the money paid for are no longer paid for. Status untouched:
      // a month that now ends in the past reads as lapsed by its date alone.
      let paidUntil: string | undefined;
      const sub = subSnap.exists ? (subSnap.data() as Subscription) : null;
      if (sub?.paidUntil) {
        paidUntil = addDays(sub.paidUntil, -days);
        tx.update(subRef, { paidUntil });
      }
      return { uid: record.uid, refundedAmount, full, paidUntil };
    });
  } catch (e) {
    console.error(
      `[payments] 🚨 refund of ${amount} on ${orderId} APPROVED by Flitt (reverse ${reverseId}) but not recorded: ${(e as Error).message}. refundInFlight left in place.`,
    );
    return NextResponse.json(
      { error: "refund_not_recorded", detail: (e as Error).message },
      { status: 500 },
    );
  }

  if (outcome.paidUntil) {
    try {
      const event = buildEvent({
        name: "refunded",
        uid: outcome.uid,
        amountTetri: amount,
        paidUntil: outcome.paidUntil,
        refundId: refundRef.id,
      });
      await notifyUser(db, outcome.uid, event, new Date());
    } catch {
      // The money is back and recorded; a notice that failed does not undo it.
    }
  }

  return NextResponse.json({
    refunded: true,
    amount,
    refundedAmount: outcome.refundedAmount,
    reversed: outcome.full,
    paidUntil: outcome.paidUntil ?? null,
  });
}
