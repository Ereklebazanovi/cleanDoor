import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdmin } from "@/lib/firebaseAdmin";
import { isCreditDays, isRefundReason } from "@/lib/billing";
import { flittConfig, reverseFlittOrder } from "@/lib/server/flitt";
import {
  decideRefund,
  isOrderId,
  PAYMENTS_COLLECTION,
} from "@/lib/server/paymentLedger";
import {
  recordRefund,
  refundFailureKind,
  updateReservation,
} from "@/lib/server/refunds";
import { reportError, reportMessage } from "@/lib/server/report";
import { kept } from "@/lib/server/settlePayment";
import { AUDIT_TEXT } from "@/lib/audit";
import { recordAudit } from "@/lib/server/audit";
import type { Payment, User } from "@/types";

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
 *   3. RECORD (`recordRefund`, in one transaction): the order's new
 *      `refundedAmount`, the refund in `refunds/`, a line in `events/`,
 *      `reversed` once the whole amount is back, and `days` × 24 h off the
 *      subscription's `paidUntil`. The client is told in the app and by SMS.
 *
 * When Flitt does not say yes, WHICH kind of no decides everything
 * (`refundFailureKind`):
 *
 *   · a definite refusal (a Flitt error code such as 1127, or a signed
 *     `reverse_status` other than approved): nothing moved. The reservation
 *     comes off, the error is kept, 502 `refund_failed`;
 *   · no trustworthy answer (network, http, an unreadable or unsigned reply):
 *     the money may have moved. The reservation STAYS, marked `uncertain`,
 *     502 `refund_uncertain`, and nobody can press again until
 *     "Flitt-ში გადამოწმება" has reconciled it against Flitt's own total.
 *
 * If step 3 itself fails after Flitt said yes, the reservation is likewise
 * left in place and marked: the money has moved and our records do not say
 * so yet. It is logged loudly.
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
  // Whose payment it is, for the history line.
  let payerUid: string | undefined;
  try {
    reserved = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const record = snap.exists ? (snap.data() as Payment) : null;
      payerUid = record?.uid;
      const decision = decideRefund(record, {
        days,
        merchantId: cfg.config.merchantId,
      });
      if (!decision.ok) return decision;
      tx.update(ref, {
        refundInFlight: { days, amount: decision.amount, by: callerUid, at: nowISO, reason },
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
  // `nowISO` is the reservation's `at`, and from here on its token: every
  // write below happens only while the reservation is still this one.
  const token = nowISO;
  const reversed = await reverseFlittOrder(cfg.config, { orderId, amountTetri: amount });

  if (!reversed.ok) {
    const { code, message } = reversed.error;
    const refundError = { code, message, at: new Date().toISOString() };

    if (refundFailureKind(code) === "uncertain") {
      // 🚨 No trustworthy answer: the money may already be on its way back.
      // The reservation stays, marked, so nobody can press again until
      // "Flitt-ში გადამოწმება" has asked Flitt what really happened.
      console.error(
        `[payments] refund of ${amount} on ${orderId} UNCERTAIN (${code} ${message}); reservation kept`,
      );
      reportMessage("refund outcome uncertain", "error", "payments", { orderId, amount, code });
      await updateReservation(db, orderId, token, {
        "refundInFlight.uncertain": true,
        refundError,
      }).catch(() => {});
      return NextResponse.json(
        { error: "refund_uncertain", code, detail: message },
        { status: 502 },
      );
    }

    // Flitt answered, and the answer was no: nothing moved, try again freely.
    console.error(`[payments] refund of ${amount} on ${orderId} refused: ${code} ${message}`);
    reportMessage("refund refused by Flitt", "warning", "payments", { orderId, amount, code });
    await updateReservation(db, orderId, token, {
      refundInFlight: FieldValue.delete(),
      refundError,
    }).catch(() => {});
    return NextResponse.json(
      { error: "refund_failed", code, detail: message },
      { status: 502 },
    );
  }

  // ── 3. Record ─────────────────────────────────────────────────────────────
  const { reverseId, reversalAmount, reply } = reversed.value;
  let outcome: Awaited<ReturnType<typeof recordRefund>>;
  try {
    outcome = await recordRefund(db, {
      orderId,
      token,
      amount,
      days,
      reason,
      by: callerUid,
      reverseId,
      report: { ...kept(reply), ...(reverseId ? { reverse_id: reverseId } : {}) },
      flittReversal: {
        key: String(reply.transaction_id || reply.reverse_id || "_"),
        amount: reversalAmount,
      },
    });
  } catch (e) {
    // Flitt said yes and our record failed. The reservation is left on, and
    // marked, so the order cannot be refunded twice before a person (or a
    // reconciliation against Flitt's total) has looked.
    console.error(
      `[payments] 🚨 refund of ${amount} on ${orderId} APPROVED by Flitt (reverse ${reverseId}) but not recorded: ${(e as Error).message}. refundInFlight left in place.`,
    );
    reportError(e, "payments", { what: "refund_not_recorded", orderId, amount, reverseId });
    await updateReservation(db, orderId, token, {
      "refundInFlight.uncertain": true,
    }).catch(() => {});
    return NextResponse.json(
      { error: "refund_not_recorded", detail: (e as Error).message },
      { status: 500 },
    );
  }

  if (!outcome.recorded) {
    // Reconciled from Flitt's own total while we waited for its answer: the
    // refund is already written down, once.
    return NextResponse.json({ refunded: true, alreadyRecorded: true, amount });
  }
  await recordAudit(db, callerUid, {
    action: "card_refunded",
    text: AUDIT_TEXT.cardRefunded(amount, days, reason),
    ...(payerUid ? { targetUid: payerUid } : {}),
  });
  return NextResponse.json({
    refunded: true,
    amount,
    refundedAmount: outcome.refundedAmount,
    reversed: outcome.full,
    paidUntil: outcome.paidUntil ?? null,
  });
}
