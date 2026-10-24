/**
 * Clean Door — the card-payment ledger.
 *
 * 💳 `payments/{orderId}` is what Flitt's reports are checked against, so its
 * id has to be unique forever, its amount has to be what the client was
 * actually asked to pay, and the addresses handed to Flitt have to lead back
 * to this deployment.
 *
 * Run with: npm run test:payments
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  formatTetri,
  MONTHLY_PRICE_GEL,
  MONTHLY_PRICE_TETRI,
  refundTetri,
} from "@/lib/billing.ts";
import {
  decideRefund,
  isOrderId,
  newOrderId,
  paymentUrls,
  pickReusableOrder,
} from "@/lib/server/paymentLedger.ts";
import { decideSettlement, foldReversal } from "@/lib/server/settlePayment.ts";
import {
  decideInFlightRefund,
  IN_FLIGHT_GRACE_MS,
  refundFailureKind,
} from "@/lib/server/refunds.ts";

describe("the price", () => {
  test("is charged in tetri, derived from the one GEL constant", () => {
    assert.equal(MONTHLY_PRICE_TETRI, MONTHLY_PRICE_GEL * 100);
    assert.ok(Number.isSafeInteger(MONTHLY_PRICE_TETRI), "Flitt takes whole tetri only");
  });
});

describe("newOrderId", () => {
  test("letters, digits and underscores only: a safe document id as it stands", () => {
    assert.match(newOrderId(), /^cd_[0-9a-z]+_[0-9a-f]{12}$/);
  });

  test("two clients paying in the same millisecond still get two orders", () => {
    // Flitt refuses a second order with the same id, and the sandbox merchant
    // is shared with everyone reading its docs.
    const now = new Date("2026-10-23T12:00:00.000Z");
    const ids = new Set(Array.from({ length: 10_000 }, () => newOrderId(now)));
    assert.equal(ids.size, 10_000);
  });

  test("later orders sort after earlier ones in the console", () => {
    const a = newOrderId(new Date("2026-10-23T12:00:00.000Z"));
    const b = newOrderId(new Date("2026-10-23T12:00:01.000Z"));
    assert.ok(a.slice(0, 11) < b.slice(0, 11), `${a} vs ${b}`);
  });
});

describe("paymentUrls", () => {
  const ORDER = "cd_mh3x9k2a_1f2e3d4c5b6a";

  test("both addresses lead back to the origin the client came from", () => {
    assert.deepEqual(paymentUrls("http://localhost:3003", ORDER, {}), {
      responseUrl: `http://localhost:3003/api/payments/return?order=${ORDER}`,
      callbackUrl: "http://localhost:3003/api/payments/callback",
    });
    assert.deepEqual(paymentUrls("https://cleandoor.ge", ORDER, { VERCEL_ENV: "production" }), {
      responseUrl: `https://cleandoor.ge/api/payments/return?order=${ORDER}`,
      callbackUrl: "https://cleandoor.ge/api/payments/callback",
    });
  });

  test("🔓 on a protected preview, the callback carries the bypass secret", () => {
    const { callbackUrl } = paymentUrls("https://clean-door-git-x.vercel.app", ORDER, {
      VERCEL_ENV: "preview",
      VERCEL_AUTOMATION_BYPASS_SECRET: "bypass123",
    });
    assert.equal(
      callbackUrl,
      "https://clean-door-git-x.vercel.app/api/payments/callback?x-vercel-protection-bypass=bypass123",
    );
  });

  test("never on production, where it would only leak into Flitt's logs", () => {
    const { callbackUrl } = paymentUrls("https://cleandoor.ge", ORDER, {
      VERCEL_ENV: "production",
      VERCEL_AUTOMATION_BYPASS_SECRET: "bypass123",
    });
    assert.equal(callbackUrl, "https://cleandoor.ge/api/payments/callback");
  });

  test("the return address never carries the secret: it passes through a browser", () => {
    const { responseUrl } = paymentUrls("https://clean-door-git-x.vercel.app", ORDER, {
      VERCEL_ENV: "preview",
      VERCEL_AUTOMATION_BYPASS_SECRET: "bypass123",
    });
    assert.ok(!responseUrl.includes("bypass123"), responseUrl);
  });
});

describe("isOrderId", () => {
  test("our own ids pass, everything else does not", () => {
    assert.equal(isOrderId(newOrderId()), true);
    for (const bad of ["", "cd_", "../payments/x", "cd_abc_123", "cd-sigcheck-1792699478527", null, 42]) {
      assert.equal(isOrderId(bad), false, String(bad));
    }
  });
});

describe("decideSettlement", () => {
  const ORDER = "cd_mh3x9k2a_1f2e3d4c5b6a";
  /** What the checkout wrote when the client was sent to pay. */
  const RECORD = {
    uid: "client-uid",
    provider: "flitt",
    amount: 7000,
    currency: "GEL",
    merchantId: 1549901,
    sandbox: true,
    state: "open",
    createdAt: "2026-10-23T12:00:00.000Z",
    expiresAt: "2026-10-23T13:00:00.000Z",
    paymentId: "1024882697",
  };
  /** Flitt's report of that order paid, in the shape the sandbox sends. */
  const APPROVED = {
    order_id: ORDER,
    order_status: "approved",
    tran_type: "purchase",
    response_status: "success",
    amount: "7000",
    actual_amount: "7000",
    currency: "GEL",
    merchant_id: 1549901,
    payment_id: 1024882697,
    reversal_amount: "0",
  };

  test("approved, purchase, matching the ledger: the month is granted", () => {
    assert.deepEqual(decideSettlement(RECORD, APPROVED), { kind: "apply" });
  });

  test("an order we never opened grants nothing", () => {
    assert.deepEqual(decideSettlement(null, APPROVED), { kind: "unknown_order" });
  });

  describe("🚨 a signature is not enough: the report must match the ledger", () => {
    test("a different amount", () => {
      // A real approved report for a cheaper order, replayed against ours.
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, amount: "100" }), {
        kind: "mismatch",
        field: "amount",
      });
      assert.equal(decideSettlement(RECORD, { ...APPROVED, amount: "" }).kind, "mismatch");
      assert.equal(decideSettlement(RECORD, { ...APPROVED, amount: "7000.5" }).kind, "mismatch");
    });

    test("a different currency", () => {
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, currency: "USD" }), {
        kind: "mismatch",
        field: "currency",
      });
    });

    test("a different merchant", () => {
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, merchant_id: 1700123 }), {
        kind: "mismatch",
        field: "merchant_id",
      });
    });

    test("a different Flitt payment id, when we know ours", () => {
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, payment_id: 1 }), {
        kind: "mismatch",
        field: "payment_id",
      });
    });

    test("a record whose payment id was never stored can still be paid", () => {
      const opening = { ...RECORD, state: "opening" };
      delete opening.paymentId;
      assert.deepEqual(decideSettlement(opening, APPROVED), { kind: "apply" });
    });

    test("numbers and strings of the same value are the same value", () => {
      // Replies carry merchant_id as a number and amount as a string; a
      // form-encoded callback would carry both as strings.
      const asStrings = { ...APPROVED, merchant_id: "1549901", payment_id: "1024882697" };
      assert.deepEqual(decideSettlement(RECORD, asStrings), { kind: "apply" });
    });
  });

  describe("only approved + purchase grants", () => {
    test("declined and expired end the order", () => {
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, order_status: "declined" }), {
        kind: "final",
        state: "declined",
      });
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, order_status: "expired" }), {
        kind: "final",
        state: "expired",
      });
    });

    test("created and processing wait", () => {
      assert.equal(decideSettlement(RECORD, { ...APPROVED, order_status: "created" }).kind, "pending");
      assert.equal(decideSettlement(RECORD, { ...APPROVED, order_status: "processing" }).kind, "pending");
    });

    test("an approval that is not a purchase is recorded, not granted", () => {
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, tran_type: "verification" }), {
        kind: "ignored",
        why: "tran_type verification",
      });
      assert.equal(decideSettlement(RECORD, { ...APPROVED, tran_type: undefined }).kind, "ignored");
    });

    test("an unknown status is recorded, not granted", () => {
      assert.equal(decideSettlement(RECORD, { ...APPROVED, order_status: "hold" }).kind, "ignored");
    });

    test("an approval without response_status success is not acted on", () => {
      assert.equal(decideSettlement(RECORD, { ...APPROVED, response_status: "failure" }).kind, "ignored");
    });
  });

  describe("💸 money going back never grants", () => {
    test("the order's status after a reversal (sandbox shape: still tran_type purchase)", () => {
      const after = { ...APPROVED, order_status: "reversed", reversal_amount: "7000" };
      assert.deepEqual(decideSettlement(RECORD, after), { kind: "reversed", reportedAmount: 7000, perRefund: false });
    });

    test("the reversal's own reply, which has no order_status or amount", () => {
      // As the sandbox answered /api/reverse/order_id on 2026-10-23.
      const reply = {
        reverse_status: "approved",
        order_id: ORDER,
        response_description: "",
        response_code: "",
        merchant_id: 1549901,
        response_status: "success",
        reverse_id: "",
        reversal_amount: "7000",
        transaction_id: "2292422007",
      };
      assert.deepEqual(decideSettlement(RECORD, reply), {
        kind: "reversed",
        reportedAmount: 7000,
        perRefund: true,
        key: "2292422007",
      });
    });

    test("a refund, and an approval carrying a partial reversal", () => {
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, tran_type: "refund" }), {
        kind: "reversed",
        reportedAmount: 0,
        perRefund: false,
      });
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, reversal_amount: "2000" }), {
        kind: "reversed",
        reportedAmount: 2000,
        perRefund: false,
      });
    });

    test("💸 a partial amount is read as one, whatever order_status says", () => {
      const partial = { ...APPROVED, order_status: "reversed", reversal_amount: "700" };
      assert.deepEqual(decideSettlement(RECORD, partial), { kind: "reversed", reportedAmount: 700, perRefund: false });
      // No amount reported at all counts as nothing reported.
      const bare = { ...APPROVED, order_status: "reversed", reversal_amount: undefined };
      assert.deepEqual(decideSettlement(RECORD, bare), { kind: "reversed", reportedAmount: 0, perRefund: false });
    });

    test("an EMPTY reverse_status on an ordinary approval is not a reversal", () => {
      assert.deepEqual(decideSettlement(RECORD, { ...APPROVED, reverse_status: "" }), { kind: "apply" });
    });

    test("a reversal from another merchant is still a mismatch", () => {
      const reply = { reverse_status: "approved", order_id: ORDER, merchant_id: 1, reversal_amount: "7000" };
      assert.equal(decideSettlement(RECORD, reply).kind, "mismatch");
    });
  });

  describe("once granted, always granted, never twice", () => {
    const PAID = { ...RECORD, state: "paid" };

    test("the same approval again changes nothing", () => {
      assert.deepEqual(decideSettlement(PAID, APPROVED), { kind: "already_paid" });
    });

    test("a late decline or a stray processing cannot undo it", () => {
      assert.deepEqual(decideSettlement(PAID, { ...APPROVED, order_status: "declined" }), { kind: "already_paid" });
      assert.deepEqual(decideSettlement(PAID, { ...APPROVED, order_status: "processing" }), { kind: "already_paid" });
    });

    test("a reversed order is never granted by a late approval", () => {
      assert.deepEqual(decideSettlement({ ...RECORD, state: "reversed" }, APPROVED), { kind: "already_paid" });
    });

    test("a reversal of a paid order is still recorded as one", () => {
      const reversal = { ...APPROVED, order_status: "reversed", reversal_amount: "7000" };
      assert.deepEqual(decideSettlement(PAID, reversal), { kind: "reversed", reportedAmount: 7000, perRefund: false });
    });

    test("a declined attempt followed by an approval on the same order is granted", () => {
      // The page lets the client try another card; the money was taken.
      assert.deepEqual(decideSettlement({ ...RECORD, state: "declined" }, APPROVED), { kind: "apply" });
    });
  });
});

describe("pickReusableOrder", () => {
  const NOW = new Date("2026-10-23T12:30:00.000Z");
  const WANTED = { merchantId: 1549901, amount: 7000 };
  /** A page opened ten minutes ago and still payable for another fifty. */
  const OPEN = {
    id: "cd_mh3x9k2a_1f2e3d4c5b6a",
    uid: "client-uid",
    provider: "flitt",
    amount: 7000,
    currency: "GEL",
    merchantId: 1549901,
    sandbox: true,
    state: "open",
    createdAt: "2026-10-23T12:20:00.000Z",
    expiresAt: "2026-10-23T13:20:00.000Z",
    paymentId: "1024882697",
    checkoutUrl: "https://pay.flitt.com/merchants/x/default/index.html?token=a",
  };

  test("🔁 a page still open is handed back instead of a second one", () => {
    assert.deepEqual(pickReusableOrder([OPEN], NOW, WANTED), {
      orderId: OPEN.id,
      checkoutUrl: OPEN.checkoutUrl,
    });
  });

  test("no records, no reuse: a first payment opens a page", () => {
    assert.equal(pickReusableOrder([], NOW, WANTED), null);
  });

  test("an expired page is never handed back, to the millisecond", () => {
    assert.equal(
      pickReusableOrder([{ ...OPEN, expiresAt: "2026-10-23T12:00:00.000Z" }], NOW, WANTED),
      null,
    );
    assert.equal(
      pickReusableOrder([{ ...OPEN, expiresAt: NOW.toISOString() }], NOW, WANTED),
      null,
      "expiring right now is expired",
    );
  });

  test("a record still `opening` has no page to send anyone to", () => {
    const opening = { ...OPEN, state: "opening" };
    delete opening.checkoutUrl;
    assert.equal(pickReusableOrder([opening], NOW, WANTED), null);
    // And `open` without an address (should not exist) is not trusted either.
    assert.equal(pickReusableOrder([{ ...OPEN, checkoutUrl: "" }], NOW, WANTED), null);
  });

  test("💳 paid, declined, expired and the rest never block a new payment", () => {
    // Paying early for the next month is a renewal, not a duplicate.
    for (const state of ["paid", "declined", "expired", "reversed", "failed_to_open", "opening"]) {
      assert.equal(pickReusableOrder([{ ...OPEN, state }], NOW, WANTED), null, state);
    }
  });

  test("🚀 a test-merchant page is not handed to a payment on the real merchant", () => {
    // Launch day: the keys change, a sandbox page opened an hour ago is still
    // `open`, and the first real payment must not land on it.
    assert.equal(
      pickReusableOrder([OPEN], NOW, { merchantId: 4200001, amount: 7000 }),
      null,
    );
  });

  test("a page opened at another price is not reused", () => {
    assert.equal(pickReusableOrder([OPEN], NOW, { ...WANTED, amount: 8000 }), null);
  });

  test("of several open pages, the newest is the one handed back", () => {
    const older = { ...OPEN, id: "cd_mh3x9k2a_000000000001", createdAt: "2026-10-23T12:05:00.000Z", checkoutUrl: "https://pay.flitt.com/old" };
    const newer = { ...OPEN, id: "cd_mh3x9k2a_000000000002", createdAt: "2026-10-23T12:25:00.000Z", checkoutUrl: "https://pay.flitt.com/new" };
    assert.deepEqual(pickReusableOrder([newer, older], NOW, WANTED), {
      orderId: newer.id,
      checkoutUrl: newer.checkoutUrl,
    });
    assert.deepEqual(pickReusableOrder([older, newer], NOW, WANTED), {
      orderId: newer.id,
      checkoutUrl: newer.checkoutUrl,
    });
  });

  test("an open page next to settled ones is still found", () => {
    const paid = { ...OPEN, id: "cd_mh3x9k2a_00000000000a", state: "paid", createdAt: "2026-10-23T12:28:00.000Z" };
    assert.deepEqual(pickReusableOrder([paid, OPEN], NOW, WANTED), {
      orderId: OPEN.id,
      checkoutUrl: OPEN.checkoutUrl,
    });
  });
});

describe("💸 refunds", () => {
  const PAID = {
    uid: "client-uid",
    provider: "flitt",
    amount: 7000,
    currency: "GEL",
    merchantId: 1549901,
    sandbox: true,
    state: "paid",
    createdAt: "2026-10-23T12:00:00.000Z",
    expiresAt: "2026-10-23T13:00:00.000Z",
  };
  const ASK = { days: 3, merchantId: 1549901 };

  test("a day is a thirtieth of what THIS order took, in whole tetri", () => {
    assert.equal(refundTetri(7000, 3), 700);
    assert.equal(refundTetri(7000, 1), 233); // 233.33 rounds down
    assert.equal(refundTetri(7000, 2), 467); // 466.67 rounds up
    assert.equal(refundTetri(7000, 30), 7000);
    // An order taken at another price is refunded at that price.
    assert.equal(refundTetri(6000, 15), 3000);
  });

  test("lari as a person reads them", () => {
    assert.equal(formatTetri(7000), "70");
    assert.equal(formatTetri(2333), "23.33");
    assert.equal(formatTetri(1170), "11.70");
    assert.equal(formatTetri(233), "2.33");
  });

  test("a paid order on our merchant may give days back", () => {
    assert.deepEqual(decideRefund(PAID, ASK), { ok: true, amount: 700 });
  });

  test("refused: an order we never opened, or that took nothing", () => {
    assert.deepEqual(decideRefund(null, ASK), { ok: false, reason: "no_such_order" });
    for (const state of ["open", "opening", "declined", "expired", "failed_to_open", "reversed"]) {
      assert.deepEqual(decideRefund({ ...PAID, state }, ASK), { ok: false, reason: "not_paid" }, state);
    }
    assert.deepEqual(decideRefund({ ...PAID, provider: "other" }, ASK), { ok: false, reason: "not_flitt" });
  });

  test("🚀 refused: an order opened under another merchant (sandbox vs real keys)", () => {
    assert.deepEqual(decideRefund(PAID, { ...ASK, merchantId: 4200001 }), {
      ok: false,
      reason: "other_merchant",
    });
  });

  test("👥 refused while another refund of the same order is on its way", () => {
    const busy = { ...PAID, refundInFlight: { days: 1, amount: 233, by: "a", at: "2026-10-24T10:00:00.000Z" } };
    assert.deepEqual(decideRefund(busy, ASK), { ok: false, reason: "in_flight" });
  });

  test("never more back, in total, than the order took", () => {
    // 27 days already returned (6300): 3 more is exactly the rest, 4 is not.
    const most = { ...PAID, refundedAmount: 6300 };
    assert.deepEqual(decideRefund(most, ASK), { ok: true, amount: 700 });
    assert.deepEqual(decideRefund(most, { ...ASK, days: 4 }), { ok: false, reason: "exceeds_payment" });
    // Rounding cannot sneak past it either: 29 single days of 233 is 6757,
    // and a 30th of 233 would still fit, but 30 days on top of one would not.
    assert.deepEqual(decideRefund({ ...PAID, refundedAmount: 233 }, { ...ASK, days: 30 }), {
      ok: false,
      reason: "exceeds_payment",
    });
  });
});

describe("💸 an uncertain refund is never retried blind", () => {
  test("a numeric Flitt code is a definite no (1127, measured on the sandbox 2026-10-25)", () => {
    // Refunding more than is left: "Amount exceeds available for reverse".
    assert.equal(refundFailureKind("1127"), "refused");
    assert.equal(refundFailureKind("1018"), "refused");
  });

  test("a signed reverse_status other than approved is a definite no", () => {
    assert.equal(refundFailureKind("reverse_declined"), "refused");
    assert.equal(refundFailureKind("reverse_processing"), "refused");
  });

  test("no trustworthy answer is uncertain: the money may already have moved", () => {
    for (const code of ["network", "bad_reply", "bad_signature", "http_502", "http_504", "reverse_missing"]) {
      assert.equal(refundFailureKind(code), "uncertain", code);
    }
  });
});

describe("🔎 reconciling a refund in flight against Flitt's total", () => {
  const NOW = new Date("2026-10-25T12:00:00.000Z");
  const LONG_AGO = "2026-10-25T11:50:00.000Z";
  const inFlight = (over = {}) => ({ amount: 1167, at: LONG_AGO, uncertain: true, ...over });

  test("Flitt's total includes it: record it as a refund that happened", () => {
    // Fact (b): after two refunds of 1167, status reports 2334 cumulative.
    assert.equal(decideInFlightRefund({ reported: 2334, refunded: 1167, inFlight: inFlight(), now: NOW }), "record");
    assert.equal(decideInFlightRefund({ reported: 1167, refunded: 0, inFlight: inFlight(), now: NOW }), "record");
  });

  test("Flitt's total is what we already recorded: it never happened", () => {
    assert.equal(decideInFlightRefund({ reported: 1167, refunded: 1167, inFlight: inFlight(), now: NOW }), "clear");
    assert.equal(decideInFlightRefund({ reported: 0, refunded: 0, inFlight: inFlight(), now: NOW }), "clear");
  });

  test("anything else is left for a person", () => {
    // Part of it, or less than we recorded ourselves.
    assert.equal(decideInFlightRefund({ reported: 1700, refunded: 1167, inFlight: inFlight(), now: NOW }), "unclear");
    assert.equal(decideInFlightRefund({ reported: 500, refunded: 1167, inFlight: inFlight(), now: NOW }), "unclear");
  });

  test("a call that may still be waiting on Flitt is left alone", () => {
    const fresh = inFlight({ uncertain: false, at: new Date(NOW.getTime() - 30_000).toISOString() });
    assert.equal(decideInFlightRefund({ reported: 0, refunded: 0, inFlight: fresh, now: NOW }), "wait");
    // ...until it has outlived any call that could still answer.
    const stale = { ...fresh, at: new Date(NOW.getTime() - IN_FLIGHT_GRACE_MS - 1).toISOString() };
    assert.equal(decideInFlightRefund({ reported: 0, refunded: 0, inFlight: stale, now: NOW }), "clear");
    // An uncertain one is reconciled at once, however young.
    const young = inFlight({ at: new Date(NOW.getTime() - 5_000).toISOString() });
    assert.equal(decideInFlightRefund({ reported: 1167, refunded: 0, inFlight: young, now: NOW }), "record");
  });
});

describe("💸 counting what went back, from both shapes Flitt reports it in", () => {
  // The sandbox, 2026-10-25: a 7000 order, two refunds of 1167.
  const ORDER = "cd_mh3x9k2a_1f2e3d4c5b6a";
  const RECORD = {
    uid: "client-uid",
    provider: "flitt",
    amount: 7000,
    currency: "GEL",
    merchantId: 1549901,
    sandbox: true,
    state: "paid",
    createdAt: "2026-10-25T10:00:00.000Z",
    expiresAt: "2026-10-25T11:00:00.000Z",
    paymentId: "1024882697",
  };
  /** Fact (a): each refund's reply carries that refund's amount only. */
  const reply = (transactionId) => ({
    reverse_status: "approved",
    order_id: ORDER,
    response_description: "",
    response_code: "",
    merchant_id: 1549901,
    response_status: "success",
    reverse_id: "",
    reversal_amount: "1167",
    transaction_id: transactionId,
  });
  /** Facts (b) and (c): status, and the callback after a refund, carry the running total. */
  const status = (total) => ({
    order_id: ORDER,
    order_status: "approved",
    tran_type: "purchase",
    response_status: "success",
    amount: "7000",
    currency: "GEL",
    merchant_id: 1549901,
    payment_id: 1024882697,
    reversal_amount: String(total),
  });
  /** One report folded in, the way settleFlittReport does it. */
  const fold = (record, report) => {
    const decision = decideSettlement(record, report);
    assert.equal(decision.kind, "reversed");
    const folded = foldReversal(record, decision);
    return { ...record, flittReversals: folded.flittReversals, flittReversedAmount: folded.flittReversedAmount, full: folded.full };
  };

  test("(a) two refund replies of 1167 add up to 2334, not 1167", () => {
    let r = fold(RECORD, reply("2292500001"));
    assert.equal(r.flittReversedAmount, 1167);
    r = fold(r, reply("2292500002"));
    assert.equal(r.flittReversedAmount, 2334);
    assert.deepEqual(r.flittReversals, { 2292500001: 1167, 2292500002: 1167 });
    assert.equal(r.full, false, "a third of a month is not the month");
  });

  test("the same reply arriving twice is one refund", () => {
    let r = fold(RECORD, reply("2292500001"));
    r = fold(r, reply("2292500001"));
    assert.equal(r.flittReversedAmount, 1167);
  });

  test("(b) a status report's 2334 is a running total, taken as it is", () => {
    const r = fold(RECORD, status(2334));
    assert.equal(r.flittReversedAmount, 2334);
    assert.deepEqual(r.flittReversals, {});
  });

  test("(c) the callback after the refunds agrees with the replies, and nothing doubles", () => {
    // Replies first, then the callback in the status shape: still 2334.
    let r = fold(RECORD, reply("2292500001"));
    r = fold(r, reply("2292500002"));
    r = fold(r, status(2334));
    assert.equal(r.flittReversedAmount, 2334);
    // The callback first, then the replies: also 2334, not 2334 + 2334.
    let q = fold(RECORD, status(2334));
    q = fold(q, reply("2292500001"));
    q = fold(q, reply("2292500002"));
    assert.equal(q.flittReversedAmount, 2334);
  });

  test("a stale smaller total never lowers what is known", () => {
    let r = fold(RECORD, status(2334));
    r = fold(r, status(1167));
    assert.equal(r.flittReversedAmount, 2334);
  });

  test("the order is fully back only when the total covers its amount", () => {
    assert.equal(fold(RECORD, status(6999)).full, false);
    assert.equal(fold(RECORD, status(7000)).full, true);
    // Six refunds of 1167 = 7002 ≥ 7000 (rounding of a 30-day month).
    let r = RECORD;
    for (let i = 1; i <= 6; i++) r = fold(r, reply(`22925000${i}`));
    assert.equal(r.flittReversedAmount, 7002);
    assert.equal(r.full, true);
  });

  test("a reply with no transaction id counts once, never twice", () => {
    const anonymous = { ...reply(""), reverse_id: "" };
    let r = fold(RECORD, anonymous);
    r = fold(r, anonymous);
    assert.equal(r.flittReversedAmount, 1167);
  });
});
