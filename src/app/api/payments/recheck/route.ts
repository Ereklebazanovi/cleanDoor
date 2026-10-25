import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdmin } from "@/lib/firebaseAdmin";
import { fetchFlittOrderStatus, flittConfig } from "@/lib/server/flitt";
import { isOrderId, PAYMENTS_COLLECTION } from "@/lib/server/paymentLedger";
import {
  decideInFlightRefund,
  recordRefund,
  updateReservation,
  type InFlightVerdict,
} from "@/lib/server/refunds";
import { reportError, reportMessage } from "@/lib/server/report";
import { kept, settleFlittReport } from "@/lib/server/settlePayment";
import type { Payment, User } from "@/types";

export const runtime = "nodejs";
/** Every press asks Flitt afresh; nothing here may be cached. */
export const dynamic = "force-dynamic";

/**
 * 🔎 "Flitt-ში გადამოწმება": ask Flitt what became of one order and settle
 * whatever it says. Admin only.
 *
 * The third road to the same function as the callback and the return page,
 * and the one a PERSON drives: a payment whose callback never arrived and
 * whose client never came back, a reversal made from Flitt's own portal, or
 * simply a row that looks wrong. `settleFlittReport` makes it as safe as the
 * other two: it checks the report against the ledger, grants at most once,
 * and never lets money going back touch the subscription. Logged with
 * `via: "admin"` so the order's history says who asked.
 *
 * 💸 It is also where a refund whose answer never came is RECONCILED. With a
 * reservation on the order (`refundInFlight`), Flitt's cumulative
 * `reversal_amount` decides it (`decideInFlightRefund`): the refund is
 * written down exactly as if Flitt had answered yes (reverse id
 * "reconciled", days off, the client told), or taken off because Flitt never
 * carried it out, or left in place, logged, for a person.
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

  const caller = await admin.db.collection("users").doc(callerUid).get();
  if (!caller.exists || (caller.data() as User).role !== "admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const cfg = flittConfig();
  if (!cfg.ok) {
    return NextResponse.json({ error: "payments_unavailable" }, { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as { orderId?: unknown };
  if (!isOrderId(body.orderId)) {
    return NextResponse.json({ error: "invalid_order" }, { status: 400 });
  }

  const status = await fetchFlittOrderStatus(cfg.config, body.orderId);
  if (!status.ok) {
    return NextResponse.json(
      { error: "status_unavailable", code: status.error.code, detail: status.error.message },
      { status: 502 },
    );
  }

  try {
    const report = status.value;
    const decision = await settleFlittReport(admin.db, report, "admin");

    let inFlight: InFlightVerdict | null = null;
    const snap = await admin.db.collection(PAYMENTS_COLLECTION).doc(body.orderId).get();
    const record = snap.exists ? (snap.data() as Payment) : null;
    const pending = record?.refundInFlight;
    if (record && pending) {
      const reported = Number(report.reversal_amount ?? 0);
      inFlight = decideInFlightRefund({
        reported: Number.isFinite(reported) ? reported : 0,
        refunded: record.refundedAmount ?? 0,
        inFlight: pending,
        now: new Date(),
      });
      if (inFlight === "record") {
        const outcome = await recordRefund(admin.db, {
          orderId: body.orderId,
          token: pending.at,
          amount: pending.amount,
          days: pending.days,
          reason: pending.reason ?? "other",
          by: pending.by,
          recordedBy: callerUid,
          reverseId: "reconciled",
          report: kept(report),
        });
        console.warn(
          `[payments] refund of ${pending.amount} on ${body.orderId} reconciled from Flitt's total (${reported}): ${outcome.recorded ? "recorded" : "already settled"}`,
        );
      } else if (inFlight === "clear") {
        await updateReservation(admin.db, body.orderId, pending.at, {
          refundInFlight: FieldValue.delete(),
        });
        console.warn(
          `[payments] refund of ${pending.amount} on ${body.orderId} never happened at Flitt (total ${reported}); reservation cleared`,
        );
      } else if (inFlight === "unclear") {
        console.error(
          `[payments] 🚨 refund of ${pending.amount} on ${body.orderId} cannot be reconciled: Flitt reports ${reported} reversed, we recorded ${record.refundedAmount ?? 0}. Reservation left for a person.`,
        );
        reportMessage("refund in flight cannot be reconciled", "error", "payments", {
          orderId: body.orderId,
          inFlight: pending.amount,
          reported,
          recorded: record.refundedAmount ?? 0,
        });
      }
    }

    return NextResponse.json({
      decision: decision.kind,
      orderStatus: String(report.order_status ?? ""),
      inFlight,
    });
  } catch (e) {
    reportError(e, "payments", { what: "recheck_failed", orderId: body.orderId });
    return NextResponse.json(
      { error: "settle_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }
}
