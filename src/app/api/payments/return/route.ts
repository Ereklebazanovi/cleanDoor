import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import type { ReturnOutcome } from "@/lib/paymentCopy";
import { fetchFlittOrderStatus, flittConfig } from "@/lib/server/flitt";
import { isOrderId } from "@/lib/server/paymentLedger";
import { reportError } from "@/lib/server/report";
import { settleFlittReport, type Settlement } from "@/lib/server/settlePayment";

export const runtime = "nodejs";
/** Every visit asks Flitt afresh; nothing here may be cached. */
export const dynamic = "force-dynamic";

/**
 * 💳 Where the client's browser lands after Flitt's payment page.
 *
 * Nothing the browser brings is trusted, not even fields Flitt may post along
 * with it. The order id from our own URL is the only input: this route asks
 * Flitt directly what became of that order, checks the signed answer, and
 * settles it through the same function as the callback. Then it sends the
 * client to the portal with a word about how it went.
 *
 * Why ask at all, when the callback will come? Because it does not always
 * come first, and on localhost it never comes: Flitt cannot reach a laptop.
 * This road makes the payment show up the moment the client is back, makes
 * every local run testable end to end, and recovers a callback that was lost.
 * The ledger makes the two roads safe together: whichever settles second
 * finds the order already paid.
 *
 * GET and POST both: Flitt's docs do not say which one brings the browser
 * back. Either way the answer is a 303, so the portal is loaded with a GET.
 */
async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const to = (outcome: ReturnOutcome) =>
    NextResponse.redirect(new URL(`/portal?payment=${outcome}`, url.origin), 303);

  const orderId = url.searchParams.get("order");
  if (!isOrderId(orderId)) return to("error");

  const cfg = flittConfig();
  if (!cfg.ok) return to("unavailable");

  // Flitt unreachable or not answering: the payment may well have gone
  // through, and the callback is still on its way. "pending" is the honest
  // word for that, never "failed".
  const status = await fetchFlittOrderStatus(cfg.config, orderId);
  if (!status.ok) {
    console.warn(
      `[payments] return for ${orderId}: status unavailable (${status.error.code})`,
    );
    return to("pending");
  }

  let decision: Settlement;
  try {
    decision = await settleFlittReport(getAdmin().db, status.value, "return");
  } catch (e) {
    console.error(`[payments] return for ${orderId} failed: ${(e as Error).message}`);
    reportError(e, "payments", { what: "return_failed", orderId });
    return to("pending");
  }

  return to(OUTCOME[decision.kind === "final" ? decision.state : decision.kind]);
}

/**
 * What the portal is told, by what the report turned out to mean. The words
 * the client then reads are in `@/lib/paymentCopy`.
 */
const OUTCOME: Record<
  Exclude<Settlement["kind"], "final"> | "declined" | "expired",
  ReturnOutcome
> = {
  apply: "paid",
  already_paid: "paid",
  declined: "declined",
  expired: "expired",
  pending: "pending",
  // A person has to look at these; the client is told it is being checked,
  // never that the money vanished.
  mismatch: "review",
  reversed: "review",
  ignored: "review",
  unknown_order: "error",
};

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
