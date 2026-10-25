import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import {
  flittConfig,
  verifyFlittSignature,
  type FlittOrder,
} from "@/lib/server/flitt";
import { reportError, reportMessage } from "@/lib/server/report";
import { settleFlittReport } from "@/lib/server/settlePayment";

export const runtime = "nodejs";
/** A report about one payment; nothing here may be cached. */
export const dynamic = "force-dynamic";

/**
 * 💳 Flitt's server-to-server report on an order: the main road by which a
 * paid month is granted.
 *
 * Flitt POSTs JSON here when an order changes, and keeps POSTing (2 s, 1 min,
 * 5 min, 10 min, 1 h, 24 h) until it gets a 200. That retry is a feature to
 * lean on, so the answers are chosen for what they make Flitt do:
 *
 *   200  handled, including "already granted" and "not ours": stop sending.
 *   403  not signed with our key. Not Flitt, or not for this deployment.
 *   500  our database failed: send it again, we still owe this one.
 *   503  card payments are not configured here.
 *
 * 🔓 The URL is public and its body is whatever the sender writes. The
 * signature is checked here, before anything else; every other check (is it
 * our order, the right amount, an approval) is in `settleFlittReport`.
 */
export async function POST(request: Request) {
  const cfg = flittConfig();
  if (!cfg.ok) {
    return NextResponse.json({ error: "payments_unavailable" }, { status: 503 });
  }

  const report = await readReport(request);
  if (!report) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  if (!verifyFlittSignature(cfg.config.secretKey, report)) {
    console.warn(
      `[payments] callback with a bad signature for ${String(report.order_id ?? "?")}`,
    );
    // A wrong FLITT_SECRET_KEY looks exactly like this, on every payment.
    reportMessage("callback with a bad signature", "warning", "payments", {
      orderId: String(report.order_id ?? ""),
    });
    return NextResponse.json({ error: "bad_signature" }, { status: 403 });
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

  try {
    const decision = await settleFlittReport(
      admin.db,
      report as FlittOrder,
      "callback",
    );
    return NextResponse.json({ ok: true, decision: decision.kind });
  } catch (e) {
    console.error(
      `[payments] callback for ${String(report.order_id)} failed: ${(e as Error).message}`,
    );
    reportError(e, "payments", { what: "callback_failed", orderId: String(report.order_id ?? "") });
    return NextResponse.json({ error: "settle_failed" }, { status: 500 });
  }
}

/**
 * The report as a flat object. Documented as JSON; a form-encoded body is
 * accepted too, since it costs four lines and an unannounced change of format
 * would otherwise be a day of retries ending in silence. An object wrapped in
 * `{ response }`, the shape of Flitt's API replies, is unwrapped.
 */
async function readReport(
  request: Request,
): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    return null;
  }

  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const inner = parsed.response;
      const body =
        inner && typeof inner === "object" && !Array.isArray(inner)
          ? (inner as Record<string, unknown>)
          : parsed;
      return typeof body === "object" && body !== null ? body : null;
    } catch {
      return null;
    }
  }

  const form = new URLSearchParams(trimmed);
  return [...form.keys()].length > 0 ? Object.fromEntries(form) : null;
}
