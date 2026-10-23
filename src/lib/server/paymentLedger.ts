/**
 * The card-payment ledger: `payments/{orderId}`, one record per attempt.
 *
 * 💳 Written by the checkout BEFORE the client is sent to Flitt, read by the
 * settlement when Flitt reports back. Its document id is our order id, which
 * is what makes a repeated report harmless: there is exactly one record to
 * settle, and settling it twice finds it already settled.
 */
import { randomBytes } from "node:crypto";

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
