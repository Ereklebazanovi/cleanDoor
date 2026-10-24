import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { fetchFlittOrderStatus, flittConfig } from "@/lib/server/flitt";
import { isOrderId } from "@/lib/server/paymentLedger";
import { settleFlittReport } from "@/lib/server/settlePayment";
import type { User } from "@/types";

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
    const decision = await settleFlittReport(admin.db, status.value, "admin");
    return NextResponse.json({
      decision: decision.kind,
      orderStatus: String(status.value.order_status ?? ""),
    });
  } catch (e) {
    return NextResponse.json(
      { error: "settle_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }
}
