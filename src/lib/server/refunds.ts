/**
 * Refunds once Flitt has answered, or failed to: what the answer means, and
 * how a refund is written down. Shared by `/api/payments/refund`, which asks
 * Flitt, and `/api/payments/recheck`, which reconciles a refund whose answer
 * never arrived.
 *
 * 💸 The one rule this file exists for: a refund whose outcome is UNKNOWN is
 * never retried blind. A timeout or an unreadable reply may well mean the
 * money already went back, so the reservation (`refundInFlight`) stays on the
 * order, marked `uncertain`, until Flitt's own total says what happened.
 * Only a definite "no" from Flitt frees the order for another attempt.
 *
 * Every write is guarded by the reservation it belongs to (`refundInFlight.at`,
 * the token). A refund call still waiting on Flitt and an admin reconciling
 * the same order can therefore never both record it: whichever writes first
 * takes the reservation off, and the other finds it gone and writes nothing.
 */
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { addDays, type RefundReason } from "@/lib/billing";
import { tbilisiMidnightISO } from "@/lib/date";
import { notifyUser } from "@/lib/server/notify";
import { PAYMENTS_COLLECTION } from "@/lib/server/paymentLedger";
import { foldReversal } from "@/lib/server/settlePayment";
import { buildEvent } from "@/lib/sms/events";
import type { Payment, PaymentRefund, Subscription } from "@/types";

/**
 * How long a reservation NOT marked uncertain is taken to be a refund call
 * still running. The refund route may run for 60 s (`maxDuration`); twice
 * that, and a reservation with no answer is one whose call died.
 */
export const IN_FLIGHT_GRACE_MS = 120_000;

/**
 * Did Flitt definitely refuse, or might the money have moved?
 *
 * Definite: one of Flitt's numeric error codes (`1127 Amount exceeds
 * available for reverse`, `1018 Order not found`…), or a SIGNED reply whose
 * `reverse_status` is something other than `approved`. Either way Flitt
 * answered, and the answer was no.
 *
 * Uncertain: everything where we did not get a trustworthy answer at all:
 * `network` (a timeout included), `http_*`, `bad_reply`, `bad_signature`, and
 * a signed reply that names no `reverse_status`. The request may have reached
 * Flitt and been carried out.
 */
export function refundFailureKind(code: string): "refused" | "uncertain" {
  if (/^\d+$/.test(code)) return "refused";
  if (code.startsWith("reverse_") && code !== "reverse_missing") return "refused";
  return "uncertain";
}

/** What to do about a reservation, given Flitt's own running total. */
export type InFlightVerdict =
  /** Flitt's total includes it: write it down as a refund that happened. */
  | "record"
  /** Flitt's total is what we already recorded: it never happened. */
  | "clear"
  /** Neither: leave the reservation and get a person to look. */
  | "unclear"
  /** A refund call is probably still waiting on Flitt: touch nothing. */
  | "wait";

/**
 * 🔎 Reconciling a refund in flight against Flitt's cumulative
 * `reversal_amount` (R), the total we have recorded (A) and the reservation's
 * amount (X). Pure, so every branch is a unit test.
 *
 *   R ≥ A + X   Flitt sent at least this much back: it happened.
 *   R = A       nothing beyond what we know: it did not happen.
 *   otherwise   R between the two, or below what we recorded: something we
 *               cannot explain from here (a refund made in Flitt's own
 *               portal, a partial amount). Left for a person.
 *
 * A reservation that is not marked uncertain and is younger than
 * `IN_FLIGHT_GRACE_MS` belongs to a call that may still answer; clearing it
 * now could let a second refund start while the first one lands.
 */
export function decideInFlightRefund({
  reported,
  refunded,
  inFlight,
  now,
}: {
  reported: number;
  refunded: number;
  inFlight: { amount: number; at: string; uncertain?: boolean };
  now: Date;
}): InFlightVerdict {
  const age = now.getTime() - new Date(inFlight.at).getTime();
  if (!inFlight.uncertain && age < IN_FLIGHT_GRACE_MS) return "wait";
  if (reported >= refunded + inFlight.amount) return "record";
  if (reported === refunded) return "clear";
  return "unclear";
}

/**
 * Change the reservation's fields, but only if it is still the reservation
 * `token` names. `false` when it was already taken off (or replaced).
 */
export async function updateReservation(
  db: Firestore,
  orderId: string,
  token: string,
  fields: Record<string, unknown>,
): Promise<boolean> {
  const ref = db.collection(PAYMENTS_COLLECTION).doc(orderId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const record = snap.exists ? (snap.data() as Payment) : null;
    if (record?.refundInFlight?.at !== token) return false;
    tx.update(ref, fields);
    return true;
  });
}

export interface RefundToRecord {
  orderId: string;
  /** `refundInFlight.at` of the reservation being recorded. */
  token: string;
  amount: number;
  days: number;
  reason: RefundReason;
  /** The admin who asked for the refund. */
  by: string;
  /** Flitt's reversal id, or "reconciled" when Flitt's total proved it. */
  reverseId: string;
  /** The parts of Flitt's report kept in the order's log. */
  report: Record<string, string>;
  /** The admin who recorded it, when that is not the one who asked. */
  recordedBy?: string;
  /**
   * Flitt's own confirmation of this one refund (its reply), counted into
   * `flittReversals` like any refund-shaped report. Absent for a
   * reconciliation, whose evidence was a running total, not a reply.
   */
  flittReversal?: { key: string; amount: number };
}

export type RecordOutcome =
  | { recorded: false }
  | {
      recorded: true;
      uid: string;
      refundedAmount: number;
      full: boolean;
      paidUntil?: string;
      /** The refund took back every day of a month that had not started. */
      ended?: boolean;
      refundId: string;
    };

/**
 * Write a refund down, in ONE transaction: the order's new `refundedAmount`,
 * the reservation off, `refunds/{id}`, a line in `events/`, `reversed` once
 * the whole amount is back, and `days` × 24 h off the subscription's
 * `paidUntil` (status untouched: `effectiveStatus` reads it from the date).
 * Then tell the client, in the app and by SMS.
 *
 * Writes nothing, and says so, when the reservation is no longer the one
 * named: somebody else has recorded or cleared it in the meantime.
 *
 * Throws only when the database does. The caller decides what that means.
 */
export async function recordRefund(
  db: Firestore,
  r: RefundToRecord,
  now: Date = new Date(),
): Promise<RecordOutcome> {
  const nowISO = now.toISOString();
  const ref = db.collection(PAYMENTS_COLLECTION).doc(r.orderId);
  const refundRef = ref.collection("refunds").doc();
  const eventRef = ref.collection("events").doc();

  const outcome = await db.runTransaction(async (tx): Promise<RecordOutcome> => {
    const snap = await tx.get(ref);
    const record = snap.exists ? (snap.data() as Payment) : null;
    if (!record || record.refundInFlight?.at !== r.token) return { recorded: false };
    const subRef = db.collection("subscriptions").doc(record.uid);
    const subSnap = await tx.get(subRef);

    const refundedAmount = (record.refundedAmount ?? 0) + r.amount;
    const full = refundedAmount >= record.amount;
    const folded = r.flittReversal
      ? foldReversal(record, {
          reportedAmount: r.flittReversal.amount,
          perRefund: true,
          key: r.flittReversal.key,
        })
      : null;
    tx.update(ref, {
      refundedAmount,
      refundInFlight: FieldValue.delete(),
      refundError: FieldValue.delete(),
      ...(full ? { state: "reversed", reversedAt: nowISO } : {}),
      ...(folded
        ? {
            flittReversals: folded.flittReversals,
            flittReversedAmount: folded.flittReversedAmount,
          }
        : {}),
    });
    const entry: PaymentRefund = {
      amount: r.amount,
      days: r.days,
      reason: r.reason,
      by: r.by,
      at: nowISO,
      reverseId: r.reverseId,
    };
    tx.create(refundRef, entry);
    tx.set(eventRef, {
      receivedAt: nowISO,
      via: "admin",
      decision: "refund",
      by: r.recordedBy ?? r.by,
      ...(r.reverseId === "reconciled" ? { reconciled: true } : {}),
      report: r.report,
    });

    // The days the money paid for are no longer paid for.
    let paidUntil: string | undefined;
    let ended = false;
    const sub = subSnap.exists ? (subSnap.data() as Subscription) : null;
    if (sub?.paidUntil) {
      paidUntil = addDays(sub.paidUntil, -r.days);
      // 💸 Every day of a month that had not started yet is refunded: the
      // new `paidUntil` lands on the start date's midnight, still in the
      // future, and the client read "active, first visit tomorrow" all day
      // with their money back (audit F-04). Nothing is left to serve, so the
      // subscription ends now. A refund that leaves any day keeps it as is.
      if (sub.startsOn && paidUntil <= tbilisiMidnightISO(sub.startsOn)) {
        ended = true;
        paidUntil = nowISO;
        tx.update(subRef, {
          paidUntil,
          status: "canceled",
          cancelAtPeriodEnd: FieldValue.delete(),
        });
      } else {
        tx.update(subRef, { paidUntil });
      }
    }
    return {
      recorded: true,
      uid: record.uid,
      refundedAmount,
      full,
      paidUntil,
      ended,
      refundId: refundRef.id,
    };
  });

  if (outcome.recorded && outcome.paidUntil) {
    try {
      const event = buildEvent({
        name: "refunded",
        uid: outcome.uid,
        amountTetri: r.amount,
        paidUntil: outcome.paidUntil,
        ended: outcome.ended,
        refundId: outcome.refundId,
      });
      await notifyUser(db, outcome.uid, event, now);
    } catch {
      // The money is back and recorded; a notice that failed does not undo it.
    }
  }
  return outcome;
}
