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
import { MONTHLY_PRICE_GEL, MONTHLY_PRICE_TETRI } from "@/lib/billing.ts";
import {
  isOrderId,
  newOrderId,
  paymentUrls,
  pickReusableOrder,
} from "@/lib/server/paymentLedger.ts";
import { decideSettlement } from "@/lib/server/settlePayment.ts";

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
      assert.deepEqual(decideSettlement(RECORD, after), { kind: "reversed" });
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
      assert.deepEqual(decideSettlement(RECORD, reply), { kind: "reversed" });
    });

    test("a refund, and an approval carrying a partial reversal", () => {
      assert.equal(decideSettlement(RECORD, { ...APPROVED, tran_type: "refund" }).kind, "reversed");
      assert.equal(decideSettlement(RECORD, { ...APPROVED, reversal_amount: "2000" }).kind, "reversed");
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
      assert.deepEqual(decideSettlement(PAID, reversal), { kind: "reversed" });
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
