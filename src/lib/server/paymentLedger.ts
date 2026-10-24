/**
 * The card-payment ledger: `payments/{orderId}`, one record per attempt.
 *
 * 💳 Written by the checkout BEFORE the client is sent to Flitt, read by the
 * settlement when Flitt reports back. Its document id is our order id, which
 * is what makes a repeated report harmless: there is exactly one record to
 * settle, and settling it twice finds it already settled.
 */
import { randomBytes } from "node:crypto";
import { refundTetri } from "@/lib/billing";
import type { Payment } from "@/types";

export const PAYMENTS_COLLECTION = "payments";

/**
 * How long a payment page stays usable. An hour is long enough to find a card
 * and short enough that an abandoned page cannot be paid days later, at a
 * price that may have changed since.
 */
export const CHECKOUT_LIFETIME_SECONDS = 3600;

/**
 * A fresh order id, e.g. `cd_mh3x9k2a_1f2e3d4c5b6a`.
 *
 * Unique forever, because Flitt accepts an id once per merchant, and the
 * public test merchant is shared with every developer who reads Flitt's docs.
 * The time keeps them in order in the console; the 48 random bits keep two
 * clients paying in the same millisecond apart. Letters, digits and
 * underscores only, so it is a safe Firestore document id as it stands.
 */
export function newOrderId(now: Date = new Date()): string {
  return `cd_${now.getTime().toString(36)}_${randomBytes(6).toString("hex")}`;
}

/**
 * Is this one of OUR order ids? Checked before a value from a URL or a report
 * becomes a document path or a question to Flitt.
 */
export function isOrderId(value: unknown): value is string {
  return typeof value === "string" && /^cd_[0-9a-z]{1,12}_[0-9a-f]{12}$/.test(value);
}

/**
 * Where Flitt sends the client back to, and where it reports the result.
 *
 * Built from the origin the checkout request arrived on, so the same code is
 * right on localhost, on every preview and on cleandoor.ge, with no address
 * to configure (going live stays two variables). On Vercel the origin cannot
 * be forged: a request only reaches this deployment through one of its own
 * domains.
 *
 * The order id rides in the return URL itself, so the return page knows which
 * order it is about whether Flitt sends the browser back by GET or by POST.
 *
 * 🔓 On a Vercel PREVIEW, deployment protection answers every request without
 * a Vercel login with a 401, Flitt's callback included. When the project has
 * "Protection Bypass for Automation" switched on, Vercel provides its secret
 * as `VERCEL_AUTOMATION_BYPASS_SECRET`, and the callback URL carries it.
 * Never on production: production is not protected, and the secret would
 * otherwise sit in Flitt's logs for nothing.
 */
export function paymentUrls(
  origin: string,
  orderId: string,
  env: Record<string, string | undefined> = process.env,
): { responseUrl: string; callbackUrl: string } {
  const responseUrl = new URL("/api/payments/return", origin);
  responseUrl.searchParams.set("order", orderId);

  const callbackUrl = new URL("/api/payments/callback", origin);
  const bypass = env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  if (bypass && env.VERCEL_ENV !== "production") {
    callbackUrl.searchParams.set("x-vercel-protection-bypass", bypass);
  }

  return {
    responseUrl: responseUrl.toString(),
    callbackUrl: callbackUrl.toString(),
  };
}

/**
 * 🔁 The payment page this client already has open, if there is one worth
 * sending them back to. `null` means open a new one.
 *
 * Without it every press of the pay button opened another page. A client who
 * went back from Flitt, or tapped twice on a slow phone, ended up holding two
 * live pages for the same month; paying both is two months taken where one
 * was meant, and nothing on either page says the other exists.
 *
 * Only a page that can still be paid counts: `open`, with the address it was
 * opened at, and not yet expired. A record still `opening` has no address to
 * send anyone to. Anything settled never blocks a new payment: once a month
 * is paid, paying early for the next one is exactly what a renewal is.
 *
 * And only a page that is the order we would open NOW, same merchant, same
 * price. On launch day the merchant changes from Flitt's test account to the
 * real one, and a test page opened an hour earlier would otherwise be handed
 * to the first real payment: no money moves on it, and its report is signed
 * with a key this deployment no longer holds, so no month arrives either.
 *
 * The newest one wins if there are several (a race between two presses).
 */
export function pickReusableOrder(
  records: readonly (Payment & { id: string })[],
  now: Date,
  wanted: { merchantId: number; amount: number },
): { orderId: string; checkoutUrl: string } | null {
  let best: (Payment & { id: string }) | null = null;
  for (const r of records) {
    if (r.state !== "open" || !r.checkoutUrl) continue;
    if (!(Date.parse(r.expiresAt) > now.getTime())) continue;
    if (r.merchantId !== wanted.merchantId || r.amount !== wanted.amount) continue;
    if (!best || r.createdAt > best.createdAt) best = r;
  }
  return best && best.checkoutUrl
    ? { orderId: best.id, checkoutUrl: best.checkoutUrl }
    : null;
}

/** Why a refund was refused before Flitt was asked anything. */
export type RefundRefusal =
  | "no_such_order"
  | "not_flitt"
  | "not_paid"
  | "other_merchant"
  | "in_flight"
  | "exceeds_payment";

/**
 * 💸 May `days` of this order go back to the card, and how much is that?
 *
 * The whole rule, with no database, so each refusal is a unit test:
 *
 *   · an order we opened, through Flitt, that was PAID (a declined or expired
 *     one took nothing, and a reversed one has nothing left);
 *   · under the merchant this deployment holds keys for. A sandbox order
 *     cannot be reversed with the real keys, and asking would only fail at
 *     Flitt after the reservation was taken;
 *   · no other refund already on its way (`refundInFlight`);
 *   · and never more, in total, than the order took (`refundedAmount`).
 */
export function decideRefund(
  record: Payment | null,
  { days, merchantId }: { days: number; merchantId: number },
): { ok: true; amount: number } | { ok: false; reason: RefundRefusal } {
  if (!record) return { ok: false, reason: "no_such_order" };
  if (record.provider !== "flitt") return { ok: false, reason: "not_flitt" };
  if (record.state !== "paid") return { ok: false, reason: "not_paid" };
  if (record.merchantId !== merchantId) return { ok: false, reason: "other_merchant" };
  if (record.refundInFlight) return { ok: false, reason: "in_flight" };
  const amount = refundTetri(record.amount, days);
  if ((record.refundedAmount ?? 0) + amount > record.amount) {
    return { ok: false, reason: "exceeds_payment" };
  }
  return { ok: true, amount };
}
