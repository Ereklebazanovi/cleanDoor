/**
 * Flitt: the card processor that takes Clean Door's monthly payment.
 *
 * 💳 One prepaid month per payment, nothing stored, nothing recurring (that would
 * be a separate integration). This file is the whole conversation with Flitt: who we are
 * (`flittConfig`), how a message is signed and checked (`flittSignature`,
 * `verifyFlittSignature`), and the three calls we make (`createFlittCheckout`,
 * `fetchFlittOrderStatus`, `reverseFlittOrder`). Nothing here touches Firestore; deciding what a
 * payment is worth happens in `applyPayment` and nowhere else.
 *
 * 🧪 Checked against Flitt's PUBLIC sandbox on 2026-10-23 rather than taken
 * from the docs, because the docs are wrong where it matters most: the example
 * signature they print does not match their own example string. What was
 * verified with real requests, and is pinned in `tests/flitt.test.mjs`:
 *
 *   · the signature algorithm below, for requests AND for Flitt's replies;
 *   · Georgian text is signed as UTF-8;
 *   · `amount` is in TETRI: 7000 showed as "70.00 GEL" on their payment page;
 *   · a failed call still answers HTTP 200, with `response_status: "failure"`,
 *     so the status field is checked and the HTTP code is not trusted;
 *   · an `order_id` is accepted once per merchant (`1013 Duplicate order`).
 *
 * ⚙️ Configured by two server-only variables and nothing else, so going live is
 * a change of environment, never of code:
 *
 *   FLITT_MERCHANT_ID   the numeric merchant id
 *   FLITT_SECRET_KEY    the payment key that signs everything
 *
 * Either one missing means card payments are OFF, not broken: the portal says
 * the card payment is coming and the endpoints answer 503.
 */
import { createHash, timingSafeEqual } from "node:crypto";

export const FLITT_API = "https://pay.flitt.com/api";

/** The only currency the product charges in. */
export const FLITT_CURRENCY = "GEL";

/**
 * Flitt's public test merchant, printed in their documentation for anyone to
 * use. Approves and declines on the documented test cards and moves no money.
 */
export const SANDBOX_MERCHANT_ID = 1549901;
export const SANDBOX_SECRET_KEY = "test";

/** Fields that are never part of what they sign. */
const UNSIGNED = new Set(["signature", "response_signature_string"]);

/** How long we wait for Flitt before calling it a network failure. */
const TIMEOUT_MS = 15_000;

export interface FlittConfig {
  merchantId: number;
  secretKey: string;
  /** The public test merchant: test cards only, no money moves. */
  sandbox: boolean;
}

export type FlittConfigResult =
  | { ok: true; config: FlittConfig }
  | {
      ok: false;
      /**
       * `unset`                  one or both variables missing: payments off.
       * `invalid_merchant_id`    the id is not a number.
       * `sandbox_in_production`  refused outright, see below.
       */
      reason: "unset" | "invalid_merchant_id" | "sandbox_in_production";
    };

/**
 * Who we are to Flitt, read from the environment on every call.
 *
 * 🚨 The sandbox key is PUBLIC. Flitt prints it in its docs, so anyone can sign
 * an "approved" callback with it. A production deployment carrying the sandbox
 * merchant would therefore grant a real month to whoever posts one, or to
 * anybody paying with a test card copied from the same page. It is refused
 * here rather than trusted to a checklist, the same rule `paymentsMode()`
 * applies to the mock: on production, the pretend path does not exist.
 *
 * `VERCEL_ENV` is set by the platform at runtime; `NEXT_PUBLIC_VERCEL_ENV` is
 * the same fact inlined at build time. Either one saying production is enough.
 *
 * 🧪 One deliberate exception: `FLITT_ALLOW_SANDBOX_ON_PRODUCTION=yes`, for
 * rehearsing the whole service on the real site before launch (the user's
 * call, 2026-10-24: the emulators made testing harder to follow than the
 * site itself). Exactly `yes`, nothing looser, and it changes nothing once
 * the real keys are in: they are not the sandbox, so there is nothing left
 * for it to allow. What it costs while it is on: anyone who copies a test
 * card from Flitt's docs can pay for a month in an open building. The button
 * says "ტესტური გადახდა" the whole time, and the go-live checklist deletes it.
 */
export function flittConfig(
  env: Record<string, string | undefined> = process.env,
): FlittConfigResult {
  const rawId = env.FLITT_MERCHANT_ID?.trim() ?? "";
  const secretKey = env.FLITT_SECRET_KEY?.trim() ?? "";
  if (!rawId || !secretKey) return { ok: false, reason: "unset" };
  if (!/^\d+$/.test(rawId)) return { ok: false, reason: "invalid_merchant_id" };

  const merchantId = Number(rawId);
  const sandbox =
    merchantId === SANDBOX_MERCHANT_ID || secretKey === SANDBOX_SECRET_KEY;
  const production =
    env.VERCEL_ENV === "production" || env.NEXT_PUBLIC_VERCEL_ENV === "production";
  const rehearsal = env.FLITT_ALLOW_SANDBOX_ON_PRODUCTION?.trim() === "yes";
  if (sandbox && production && !rehearsal) {
    return { ok: false, reason: "sandbox_in_production" };
  }

  return { ok: true, config: { merchantId, secretKey, sandbox } };
}

/**
 * Flitt's signature over a request or a reply.
 *
 * SHA1, lowercase hex, of the secret key followed by every value, ordered by
 * field name and joined with `|`. Empty values are left out entirely (no
 * empty slot between two bars), while a zero is a value and stays in: replies
 * carry `"0"` in fields like `reversal_amount`, and dropping it breaks the
 * match. `signature` and `response_signature_string` never sign themselves.
 *
 * ⚠️ The docs' own example prints `91ea7d…` for a string that hashes to
 * `cd0edb…`. The algorithm is right and the printed value is not; a real
 * request signed this way was accepted, and one signed wrongly was refused
 * with `1014 Invalid signature`.
 */
export function flittSignature(
  secretKey: string,
  params: Record<string, unknown>,
): string {
  const values = Object.keys(params)
    .filter((key) => !UNSIGNED.has(key))
    .sort()
    .map((key) => params[key])
    .filter((value) => value !== undefined && value !== null && value !== "")
    .map(String);
  return createHash("sha1")
    .update([secretKey, ...values].join("|"), "utf8")
    .digest("hex");
}

/**
 * Did Flitt sign this, with OUR key?
 *
 * The only thing standing between a stranger and a free month: the callback
 * URL is public, and its body is whatever the sender wants it to be.
 * Compared in constant time, and a missing or malformed signature is a no.
 */
export function verifyFlittSignature(
  secretKey: string,
  params: Record<string, unknown>,
): boolean {
  const given =
    typeof params.signature === "string" ? params.signature.toLowerCase() : "";
  if (!/^[0-9a-f]{40}$/.test(given)) return false;
  const expected = flittSignature(secretKey, params);
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Why a call to Flitt did not produce what was asked for. */
export interface FlittError {
  /**
   * Flitt's own numeric code as a string (`"1014"`, `"1013"`…), or one of ours:
   * `network`, `http_<status>`, `bad_reply`, `bad_signature`.
   */
  code: string;
  message: string;
}

export type FlittResult<T> = { ok: true; value: T } | { ok: false; error: FlittError };

/**
 * An order as Flitt reports it. Only the fields this product reads are named;
 * the rest arrive too and are kept, because the signature covers all of them.
 */
export interface FlittOrder {
  order_id: string;
  /** created | processing | approved | declined | expired | reversed */
  order_status: string;
  /** `purchase` for a payment; refunds and reversals say otherwise. */
  tran_type?: string;
  /** Tetri. Arrives as a string in replies. */
  amount: string | number;
  currency: string;
  merchant_id: string | number;
  payment_id: string | number;
  signature?: string;
  [field: string]: unknown;
}

/** POST `{ request }` to Flitt and unwrap `{ response }`. */
async function call(
  path: string,
  request: Record<string, unknown>,
): Promise<FlittResult<Record<string, unknown>>> {
  let res: Response;
  try {
    res = await fetch(`${FLITT_API}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ request }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    return { ok: false, error: { code: "network", message: (e as Error).message } };
  }
  if (!res.ok) {
    return {
      ok: false,
      error: { code: `http_${res.status}`, message: res.statusText },
    };
  }

  let reply: Record<string, unknown> | undefined;
  try {
    reply = ((await res.json()) as { response?: Record<string, unknown> }).response;
  } catch {
    reply = undefined;
  }
  if (!reply || typeof reply !== "object") {
    return { ok: false, error: { code: "bad_reply", message: "no `response` object" } };
  }

  // ⚠️ HTTP 200 does not mean success here. A refused signature, a duplicate
  // order id and a malformed request all arrive as 200 with this field set
  // to "failure".
  if (reply.response_status !== "success") {
    return {
      ok: false,
      error: {
        code: String(reply.error_code ?? "bad_reply"),
        message: String(reply.error_message ?? "response_status is not success"),
      },
    };
  }
  return { ok: true, value: reply };
}

export interface CheckoutRequest {
  /** Ours, unique forever: Flitt refuses a second order with the same id. */
  orderId: string;
  /** In TETRI. 7000 is 70.00 ₾. Must be a positive whole number. */
  amountTetri: number;
  /** Shown to the client on the payment page and in their bank statement. */
  description: string;
  /** Where the client's browser is sent back to afterwards. */
  responseUrl: string;
  /** Where Flitt reports the result, server to server. */
  callbackUrl: string;
  /** How long the payment page stays usable. Flitt's default is ten hours. */
  lifetimeSeconds?: number;
  /** Payment page language, e.g. `ka`. */
  lang?: string;
}

/**
 * Open a payment page for one order. Returns the URL to send the client to.
 *
 * Throws only on a programming error (an amount that is not whole tetri);
 * everything Flitt or the network can do wrong comes back as `ok: false`.
 */
export async function createFlittCheckout(
  config: FlittConfig,
  order: CheckoutRequest,
): Promise<FlittResult<{ checkoutUrl: string; paymentId: string }>> {
  if (!Number.isSafeInteger(order.amountTetri) || order.amountTetri <= 0) {
    throw new Error(`amountTetri must be a positive whole number, got ${order.amountTetri}`);
  }

  const request: Record<string, unknown> = {
    order_id: order.orderId,
    merchant_id: config.merchantId,
    order_desc: order.description,
    amount: order.amountTetri,
    currency: FLITT_CURRENCY,
    response_url: order.responseUrl,
    server_callback_url: order.callbackUrl,
    ...(order.lifetimeSeconds ? { lifetime: order.lifetimeSeconds } : {}),
    ...(order.lang ? { lang: order.lang } : {}),
  };
  request.signature = flittSignature(config.secretKey, request);

  const result = await call("checkout/url", request);
  if (!result.ok) return result;

  const checkoutUrl = result.value.checkout_url;
  const paymentId = result.value.payment_id;
  if (typeof checkoutUrl !== "string" || !checkoutUrl.startsWith("https://")) {
    return { ok: false, error: { code: "bad_reply", message: "no checkout_url" } };
  }
  return {
    ok: true,
    value: { checkoutUrl, paymentId: paymentId == null ? "" : String(paymentId) },
  };
}

/**
 * Ask Flitt what became of an order, and check that the answer is signed.
 *
 * The second road to the same truth the callback carries. It is how the
 * return page settles a payment whose callback cannot reach us (any local
 * run) or has not arrived yet, and how a lost callback is ever recovered.
 */
export async function fetchFlittOrderStatus(
  config: FlittConfig,
  orderId: string,
): Promise<FlittResult<FlittOrder>> {
  const request: Record<string, unknown> = {
    order_id: orderId,
    merchant_id: config.merchantId,
  };
  request.signature = flittSignature(config.secretKey, request);

  const result = await call("status/order_id", request);
  if (!result.ok) return result;

  // A reply that is not signed with our key is not an answer, however it got
  // here. Settling on it would make this path the soft one.
  if (!verifyFlittSignature(config.secretKey, result.value)) {
    return { ok: false, error: { code: "bad_signature", message: "status reply" } };
  }
  return { ok: true, value: result.value as FlittOrder };
}

/** What Flitt said when it agreed to send money back. */
export interface FlittReversal {
  /**
   * Flitt's id for the reversal. Came back EMPTY from the sandbox on
   * 2026-10-23, so `transaction_id` stands in for it then: the log entry must
   * name something a person can look up in Flitt's merchant portal.
   */
  reverseId: string;
  /**
   * Tetri: THIS refund's amount only. Measured on the sandbox 2026-10-25:
   * two refunds of 1167 replied 1167 and 1167, while the order's status then
   * reported 2334. The running total comes from a status report, never here.
   */
  reversalAmount: number;
  /** The verified reply, for the ledger's log. */
  reply: Record<string, unknown>;
}

/**
 * 💸 Send part or all of an order's money back to the client's card.
 *
 * Flitt's `reverse/order_id`. The same envelope and signature as every other
 * call, and the reply is checked the same way as a status reply: signed with
 * our key or it is not an answer. Money is involved in the other direction
 * here, so a forged "approved" would make us believe a refund happened that
 * did not, and take days off a subscription for it.
 *
 * Success is BOTH `response_status: "success"` (the call worked) and
 * `reverse_status: "approved"` (the money is going back). The first alone is
 * a call that went through and a reversal that may still have been refused.
 *
 * Throws only on a programming error (an amount that is not whole tetri);
 * everything Flitt or the network can do wrong comes back as `ok: false`.
 */
export async function reverseFlittOrder(
  config: FlittConfig,
  { orderId, amountTetri }: { orderId: string; amountTetri: number },
): Promise<FlittResult<FlittReversal>> {
  if (!Number.isSafeInteger(amountTetri) || amountTetri <= 0) {
    throw new Error(`amountTetri must be a positive whole number, got ${amountTetri}`);
  }

  const request: Record<string, unknown> = {
    order_id: orderId,
    merchant_id: config.merchantId,
    amount: amountTetri,
    currency: FLITT_CURRENCY,
  };
  request.signature = flittSignature(config.secretKey, request);

  const result = await call("reverse/order_id", request);
  if (!result.ok) return result;

  const reply = result.value;
  if (!verifyFlittSignature(config.secretKey, reply)) {
    return { ok: false, error: { code: "bad_signature", message: "reverse reply" } };
  }
  if (reply.reverse_status !== "approved") {
    return {
      ok: false,
      error: {
        code: `reverse_${String(reply.reverse_status || "missing")}`,
        message: String(
          reply.response_description || reply.response_code || "reverse_status is not approved",
        ),
      },
    };
  }

  const reverseId = String(reply.reverse_id || reply.transaction_id || "");
  const reversalAmount = Number(reply.reversal_amount);
  return {
    ok: true,
    value: {
      reverseId,
      reversalAmount: Number.isFinite(reversalAmount) ? reversalAmount : 0,
      reply,
    },
  };
}
