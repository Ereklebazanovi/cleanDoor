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
import { newOrderId, paymentUrls } from "@/lib/server/paymentLedger.ts";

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
