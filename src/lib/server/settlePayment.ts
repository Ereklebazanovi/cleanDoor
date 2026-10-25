/**
 * Settling a card payment: Flitt says something about an order, and this file
 * decides what, if anything, that is worth.
 *
 * 💳 Two roads lead here with the same signed report: Flitt's callback, and
 * the return page asking Flitt itself. Either may come first, both usually
 * come, and Flitt repeats a callback until it hears a 200. So everything here
 * is safe to run any number of times for one order: the ledger record and the
 * subscription are read and written in ONE transaction, and a record that is
 * already `paid` turns every further approval into a note in its log.
 *
 * A month is granted only when ALL of these hold:
 *   · the report is signed with our key (checked by the caller);
 *   · the order is one we opened (`payments/{orderId}` exists);
 *   · merchant, amount, currency and Flitt's payment id match what that record
 *     says the client was asked to pay. A signature proves Flitt said it, not
 *     that it is about this order at this price;
 *   · `order_status` is `approved` and `tran_type` is `purchase`;
 *   · nothing was granted for this order before.
 *
 * Money going BACK (a reversal or refund) never grants and never revokes: it
 * is recorded on the order and left for a person, because whether to stop a
 * client's visits is not a decision a webhook should take on its own. Only a
 * reversal of the WHOLE amount turns the order `reversed`; a partial one is
 * kept as `flittReversedAmount` and the order stays `paid`. How much has gone
 * back is counted from both shapes Flitt reports it in (see `foldReversal`).
 * Refunds an admin
 * makes through `/api/payments/refund` shorten the subscription there, by the
 * days they paid for, and that route is the only place that does.
 *
 * Every signed report about a known order is kept in `payments/{id}/events`,
 * whatever it was decided to mean. Nothing is silently dropped.
 */
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { applyPayment, serviceStartsOn } from "@/lib/billing";
import type { FlittOrder } from "@/lib/server/flitt";
import { notifyUser } from "@/lib/server/notify";
import { reportMessage } from "@/lib/server/report";
import { isOrderId, PAYMENTS_COLLECTION } from "@/lib/server/paymentLedger";
import { buildEvent, type EventInput } from "@/lib/sms/events";
import type { Payment, Subscription } from "@/types";

/** What one report about an order turned out to mean. */
export type Settlement =
  /** Approved, matching, first time: the month is granted. */
  | { kind: "apply" }
  /** Approved again, or anything after a grant: logged, nothing changes. */
  | { kind: "already_paid" }
  /** Signed, but not about what the ledger says: logged, flagged, never granted. */
  | {
      kind: "mismatch";
      field: "merchant_id" | "amount" | "currency" | "payment_id";
    }
  /**
   * Money going back. Recorded on the order; the subscription is untouched.
   * `reportedAmount` is Flitt's `reversal_amount` (tetri, 0 when absent), and
   * what it MEANS depends on the shape, measured on the sandbox 2026-10-25:
   *
   *   · `perRefund`: the reply to a refund itself (it has `reverse_status`)
   *     carries THAT refund's amount only, keyed by its `transaction_id`;
   *   · otherwise the status shape, which a callback also arrives in, carries
   *     the order's running total (`order_status` still `approved`).
   */
  | { kind: "reversed"; reportedAmount: number; perRefund: boolean; key?: string }
  /** The order ended without payment. */
  | { kind: "final"; state: "declined" | "expired" }
  /** Not decided yet (`created`, `processing`). */
  | { kind: "pending" }
  /** Something this product does not act on, kept for a person to read. */
  | { kind: "ignored"; why: string }
  /** Not an order we opened. Nothing is written. */
  | { kind: "unknown_order" };

/**
 * Is this report about money going back?
 *
 * Checked on every signal, because the two shapes Flitt uses do not share one:
 * the order's status after a reversal is `order_status: "reversed"` with
 * `tran_type` still `purchase`, while the reversal's own reply has no
 * `order_status` at all, only `reverse_status` and `reversal_amount` (both
 * seen on the sandbox, 2026-10-23).
 */
function isMoneyGoingBack(report: FlittOrder): boolean {
  const tranType = String(report.tran_type ?? "");
  return (
    report.order_status === "reversed" ||
    tranType === "reverse" ||
    tranType === "refund" ||
    // Present and non-empty: an empty field on an ordinary payment must not
    // turn an approval into a reversal that is never granted.
    (typeof report.reverse_status === "string" && report.reverse_status !== "") ||
    Number(report.reversal_amount ?? 0) > 0
  );
}

/**
 * The decision, with no database: what a report about an order means, given
 * that order's ledger record. Pure, so every rule above is a unit test.
 */
export function decideSettlement(
  record: Payment | null,
  report: FlittOrder,
): Settlement {
  if (!record) return { kind: "unknown_order" };

  if (String(report.merchant_id ?? "") !== String(record.merchantId)) {
    return { kind: "mismatch", field: "merchant_id" };
  }

  // Before the amount check: a reversal's own reply carries no `amount`, and
  // it must be recorded as what it is rather than as a disagreement.
  if (isMoneyGoingBack(report)) {
    const reported = Number(report.reversal_amount ?? 0);
    const reportedAmount = Number.isFinite(reported) && reported > 0 ? reported : 0;
    const perRefund =
      typeof report.reverse_status === "string" && report.reverse_status !== "";
    return perRefund
      ? {
          kind: "reversed",
          reportedAmount,
          perRefund,
          key: String(report.transaction_id || report.reverse_id || "_"),
        }
      : { kind: "reversed", reportedAmount, perRefund };
  }

  if (String(report.currency ?? "") !== record.currency) {
    return { kind: "mismatch", field: "currency" };
  }
  // Strictly: "7000" matches 7000, while "", "70" and "7000.5" do not.
  if (String(report.amount ?? "") !== String(record.amount)) {
    return { kind: "mismatch", field: "amount" };
  }
  // Only when we know it: a record whose checkout reply was never stored
  // (the update after Flitt opened the page failed) can still be paid.
  if (record.paymentId && String(report.payment_id ?? "") !== record.paymentId) {
    return { kind: "mismatch", field: "payment_id" };
  }

  const tranType = String(report.tran_type ?? "");
  if (tranType !== "purchase") {
    return { kind: "ignored", why: `tran_type ${tranType || "missing"}` };
  }

  // Once granted, always granted: a repeated approval, a late decline and a
  // stray `processing` alike change nothing.
  if (record.state === "paid" || record.state === "reversed") {
    return { kind: "already_paid" };
  }

  const status = String(report.order_status ?? "");
  switch (status) {
    case "approved":
      // `success` describes the call, not the payment (a decline says
      // `success` too), but an approval without it is not one to act on.
      return report.response_status === "success"
        ? { kind: "apply" }
        : { kind: "ignored", why: "approved without response_status success" };
    case "declined":
    case "expired":
      return { kind: "final", state: status };
    case "created":
    case "processing":
      return { kind: "pending" };
    default:
      return { kind: "ignored", why: `order_status ${status || "missing"}` };
  }
}

/**
 * 💸 How much of an order has gone back, once one more reversal report is
 * counted. Pure, and the reason it exists is that Flitt reports the same
 * money in two shapes that must not be read the same way:
 *
 *   · a refund REPLY (`perRefund`) is one refund: 1167, then 1167 again for a
 *     second refund of the same size. Each is kept under its transaction id
 *     in `flittReversals`, so a repeat of the same reply counts once and two
 *     refunds count twice; their SUM is what they add up to.
 *   · a STATUS report or callback is the running total: 2334 after those two.
 *     The largest one seen is what it says.
 *
 * `flittReversedAmount` is the larger of the two readings, never smaller than
 * it already was. Taking the max of a status total and a per-refund single
 * amount, as before, read two refunds of 1167 as 1167 in all.
 *
 * `full` once the total covers everything the order took: only then does the
 * order become `reversed` (by the amount, never by the word "reversed").
 */
export function foldReversal(
  record: Pick<Payment, "amount" | "flittReversals" | "flittReversedAmount">,
  reversal: { reportedAmount: number; perRefund: boolean; key?: string },
): { flittReversals: Record<string, number>; flittReversedAmount: number; full: boolean } {
  const flittReversals = { ...(record.flittReversals ?? {}) };
  let cumulative = 0;
  if (reversal.perRefund) {
    const key = reversal.key || "_";
    flittReversals[key] = Math.max(flittReversals[key] ?? 0, reversal.reportedAmount);
  } else {
    cumulative = reversal.reportedAmount;
  }
  const sum = Object.values(flittReversals).reduce((total, amount) => total + amount, 0);
  const flittReversedAmount = Math.max(record.flittReversedAmount ?? 0, sum, cumulative);
  return { flittReversals, flittReversedAmount, full: flittReversedAmount >= record.amount };
}

/**
 * The parts of a report worth keeping. Not the whole body: it repeats the
 * order's own fields, and a log of somebody's payment needs what happened,
 * not every field the processor knows.
 */
const KEPT = [
  "order_status",
  "tran_type",
  "response_status",
  "reverse_status",
  "amount",
  "actual_amount",
  "reversal_amount",
  "currency",
  "payment_id",
  "masked_card",
  "card_type",
  "rrn",
  "approval_code",
  "response_code",
  "response_description",
  "order_time",
] as const;

export function kept(report: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of KEPT) {
    const value = report[key];
    if (value !== undefined && value !== null && value !== "") out[key] = String(value);
  }
  return out;
}

/**
 * Apply one signed report about one order. The caller has ALREADY verified
 * Flitt's signature; this checks everything else.
 *
 * Throws only when the database does, and then the caller answers 500 so that
 * Flitt tries again: a callback we failed to record is one Flitt still owes us.
 */
export async function settleFlittReport(
  db: Firestore,
  report: FlittOrder,
  via: "callback" | "return" | "admin",
  now: Date = new Date(),
): Promise<Settlement> {
  const orderId = report.order_id;
  if (!isOrderId(orderId)) return { kind: "unknown_order" };

  const nowISO = now.toISOString();
  const ref = db.collection(PAYMENTS_COLLECTION).doc(orderId);
  // Created once, outside the transaction: a retried transaction writes the
  // same log entry again instead of adding a second one.
  const eventRef = ref.collection("events").doc();

  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const record = snap.exists ? (snap.data() as Payment) : null;
    const decision = decideSettlement(record, report);
    if (!record) return { decision };

    let notice: EventInput | undefined;
    const flittStatus = String(report.order_status ?? report.reverse_status ?? "");

    switch (decision.kind) {
      case "apply": {
        // Firestore wants every read before any write.
        const subRef = db.collection("subscriptions").doc(record.uid);
        const subSnap = await tx.get(subRef);
        const current = subSnap.exists ? (subSnap.data() as Subscription) : null;

        const paid = applyPayment(current, now, {
          by: record.uid,
          via: "card",
          ref: orderId,
        });
        const write = { ...paid.next, previousBilling: paid.previousBilling };
        if (subSnap.exists) {
          tx.update(subRef, {
            ...write,
            ...Object.fromEntries(paid.remove.map((f) => [f, FieldValue.delete()])),
          });
        } else {
          tx.create(subRef, write);
        }
        tx.update(ref, {
          state: "paid",
          paidAt: nowISO,
          settledVia: via,
          flittStatus,
        });

        // Same two messages as an admin-recorded payment: a first month says
        // when we come, a renewal is a receipt.
        const paidUntil = paid.next.paidUntil ?? nowISO;
        notice = current
          ? { name: "payment", uid: record.uid, paidUntil, startsOn: paid.startedOn }
          : {
              name: "activated",
              uid: record.uid,
              paidUntil,
              startsOn: paid.startedOn ?? serviceStartsOn(now),
            };
        break;
      }
      case "reversed": {
        // Counted from both shapes (`foldReversal`). The first report that
        // brings the total to the whole amount also sets the state and the
        // date; repeats and smaller numbers only add to the log.
        const folded = foldReversal(record, decision);
        const update: Record<string, unknown> = {};
        if (decision.perRefund) update.flittReversals = folded.flittReversals;
        if (folded.flittReversedAmount > (record.flittReversedAmount ?? 0)) {
          update.flittReversedAmount = folded.flittReversedAmount;
        }
        if (folded.full && record.state !== "reversed") {
          Object.assign(update, { state: "reversed", reversedAt: nowISO, flittStatus });
        }
        if (Object.keys(update).length) tx.update(ref, update);
        break;
      }
      case "final":
        tx.update(ref, { state: decision.state, flittStatus });
        break;
      case "mismatch":
        tx.update(ref, { mismatch: decision.field });
        break;
      // already_paid, pending, ignored: the log entry below is the whole effect.
    }

    tx.set(eventRef, {
      receivedAt: nowISO,
      via,
      decision: decision.kind,
      ...(decision.kind === "mismatch" ? { field: decision.field } : {}),
      ...(decision.kind === "ignored" ? { why: decision.why } : {}),
      report: kept(report),
    });

    return { decision, uid: record.uid, notice };
  });

  const { decision } = outcome;
  if (decision.kind === "unknown_order") {
    console.warn(`[payments] signed report for unknown order ${orderId}`);
    reportMessage("signed report for an unknown order", "warning", "payments", { orderId, via });
  } else if (decision.kind === "mismatch") {
    console.error(`[payments] ${orderId}: report disagrees on ${decision.field}, nothing granted`);
    reportMessage("payment report disagrees with the ledger", "error", "payments", {
      orderId,
      field: decision.field,
      via,
    });
  } else if (decision.kind === "reversed") {
    console.warn(`[payments] ${orderId}: money reversed, subscription left for a person`);
  }

  // After the commit, and only for the report that actually granted the
  // month: a duplicate must not send a second receipt.
  if (outcome.notice && outcome.uid) {
    try {
      await notifyUser(db, outcome.uid, buildEvent(outcome.notice), now);
    } catch {
      // The month is granted; a receipt that failed to send does not undo it.
    }
  }

  return decision;
}
