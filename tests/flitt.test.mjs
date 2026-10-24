/**
 * Clean Door — talking to Flitt.
 *
 * 💳 The signature is the only thing that separates a payment from a stranger
 * posting "approved" at our callback URL, and Flitt's own documentation gets
 * its example wrong. So the vectors below are not made up: two are requests
 * Flitt's public sandbox ACCEPTED on 2026-10-23, signed exactly this way. If a
 * refactor changes one of these hashes, the integration is broken, whatever
 * the other tests say.
 *
 * Offline by default. `FLITT_LIVE=1 npm run test:flitt` also runs one round
 * trip against the public sandbox (merchant 1549901), which moves no money.
 *
 * Run with: npm run test:flitt
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createFlittCheckout,
  fetchFlittOrderStatus,
  flittConfig,
  flittSignature,
  reverseFlittOrder,
  SANDBOX_MERCHANT_ID,
  SANDBOX_SECRET_KEY,
  verifyFlittSignature,
} from "@/lib/server/flitt.ts";

const SANDBOX = {
  merchantId: SANDBOX_MERCHANT_ID,
  secretKey: SANDBOX_SECRET_KEY,
  sandbox: true,
};

/**
 * A status reply in the exact shape the sandbox returned on 2026-10-23, with
 * the caller's IP replaced by a documentation address (the real one was ours,
 * and does not belong in the repository). Its signature was computed with
 * `sha1sum` over the hand-built string, not with the code under test.
 */
const STATUS_REPLY = {
  rrn: "",
  masked_card: "",
  sender_cell_phone: "",
  sender_account: "",
  currency: "GEL",
  fee: "",
  reversal_amount: "0",
  settlement_amount: "0",
  actual_amount: "",
  response_description: "",
  sender_email: "",
  order_status: "created",
  response_status: "success",
  order_time: "23.10.2026 01:04:36",
  actual_currency: "",
  order_id: "cd-fixture-0001",
  tran_type: "purchase",
  eci: "",
  settlement_date: "",
  payment_system: "",
  approval_code: "",
  merchant_id: 1549901,
  settlement_currency: "",
  payment_id: 1024882697,
  card_bin: "",
  response_code: "",
  card_type: "",
  amount: "7000",
  signature: "6ebe20e64f827ba55b91ef35afacc25b42cbb927",
  product_id: "",
  merchant_data: "",
  rectoken: "",
  rectoken_lifetime: "",
  verification_status: "",
  parent_order_id: "",
  additional_info:
    '{"capture_status": null, "capture_amount": null, "reservation_data": "{}", "transaction_id": null, "bank_response_code": null, "bank_response_description": null, "client_fee": null, "settlement_fee": 0.0, "bank_name": null, "bank_country": null, "card_type": null, "card_product": null, "card_category": null, "timeend": null, "ipaddress_v4": "203.0.113.7", "payment_method": null}',
  fee_oplata: "0",
  response_signature_string:
    "**********|<additional_info>|7000|GEL|0|1549901|cd-fixture-0001|created|23.10.2026 01:04:36|1024882697|success|0|0|purchase",
};

/** A fetch stand-in that records what it was sent and answers `reply`. */
function fakeFlitt(t, reply, { status = 200 } = {}) {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ response: reply }), { status });
  });
  return sent;
}

describe("flittSignature", () => {
  test("the docs' own example string hashes to cd0edb…, not the 91ea7d… they print", () => {
    // Pinned so nobody "fixes" the algorithm to match the documentation.
    const docs = {
      server_callback_url: "http://myshop/callback/",
      order_id: "TestOrder2",
      currency: "GEL",
      merchant_id: 1549901,
      order_desc: "Test payment",
      amount: 1000,
      signature: "91ea7da493a8367410fe3d7f877fb5e0ed666490",
    };
    assert.equal(
      flittSignature(SANDBOX_SECRET_KEY, docs),
      "cd0edb710cbbdb6c2a4d965cdb91fdfabc343215",
    );
  });

  test("🧾 a request the sandbox ACCEPTED", () => {
    const accepted = {
      order_id: "cd-sigcheck-1792699478527",
      merchant_id: 1549901,
      order_desc: "Clean Door signature probe",
      amount: 7000,
      currency: "GEL",
      server_callback_url: "https://example.com/flitt-callback-probe",
      response_url: "https://example.com/flitt-return-probe",
    };
    assert.equal(
      flittSignature(SANDBOX_SECRET_KEY, accepted),
      "b5147bf553fe439dfc4b7d41df7596c29e16adcd",
    );
  });

  test("🧾 Georgian text is signed as UTF-8 (also accepted by the sandbox)", () => {
    const accepted = {
      order_id: "cd-probe-1792704106243-b1d760",
      merchant_id: 1549901,
      order_desc: "Clean Door: ყოველდღიური სერვისი, 1 თვე",
      amount: 7000,
      currency: "GEL",
    };
    assert.equal(
      flittSignature(SANDBOX_SECRET_KEY, accepted),
      "edc4f32ad091f1d2173f60459091fc7815cb68fa",
    );
  });

  test("field order in the object does not matter, only field names do", () => {
    const a = { amount: 7000, currency: "GEL", order_id: "x" };
    const b = { order_id: "x", currency: "GEL", amount: 7000 };
    assert.equal(flittSignature("k", a), flittSignature("k", b));
  });

  test("empty values leave no slot; a zero is a value and stays", () => {
    const base = { amount: 7000, order_id: "x" };
    const sig = flittSignature("k", base);
    assert.equal(flittSignature("k", { ...base, fee: "", rrn: null, eci: undefined }), sig);
    assert.notEqual(flittSignature("k", { ...base, fee_oplata: "0" }), sig);
    assert.notEqual(flittSignature("k", { ...base, fee_oplata: 0 }), sig);
  });

  test("the signature fields never sign themselves", () => {
    const base = { amount: 7000, order_id: "x" };
    assert.equal(
      flittSignature("k", { ...base, signature: "abc", response_signature_string: "def" }),
      flittSignature("k", base),
    );
  });
});

describe("verifyFlittSignature", () => {
  test("a reply signed with our key verifies", () => {
    assert.equal(verifyFlittSignature(SANDBOX_SECRET_KEY, STATUS_REPLY), true);
  });

  test("🚨 changing the amount breaks it", () => {
    // The attack this exists for: a real approved reply for a 1 ₾ order,
    // replayed with the amount edited up to a month's price.
    assert.equal(verifyFlittSignature(SANDBOX_SECRET_KEY, { ...STATUS_REPLY, amount: "100" }), false);
    assert.equal(verifyFlittSignature(SANDBOX_SECRET_KEY, { ...STATUS_REPLY, order_status: "approved" }), false);
  });

  test("🚨 another merchant's key does not verify our reply", () => {
    assert.equal(verifyFlittSignature("someone-else", STATUS_REPLY), false);
  });

  test("a missing, short or non-hex signature is a no, not an exception", () => {
    const { signature: _omit, ...unsigned } = STATUS_REPLY;
    void _omit;
    assert.equal(verifyFlittSignature(SANDBOX_SECRET_KEY, unsigned), false);
    assert.equal(verifyFlittSignature(SANDBOX_SECRET_KEY, { ...STATUS_REPLY, signature: "6ebe20" }), false);
    assert.equal(verifyFlittSignature(SANDBOX_SECRET_KEY, { ...STATUS_REPLY, signature: "z".repeat(40) }), false);
    assert.equal(verifyFlittSignature(SANDBOX_SECRET_KEY, { ...STATUS_REPLY, signature: 42 }), false);
  });

  test("upper-case hex is the same signature", () => {
    const upper = { ...STATUS_REPLY, signature: STATUS_REPLY.signature.toUpperCase() };
    assert.equal(verifyFlittSignature(SANDBOX_SECRET_KEY, upper), true);
  });
});

describe("flittConfig", () => {
  const SANDBOX_ENV = { FLITT_MERCHANT_ID: "1549901", FLITT_SECRET_KEY: "test" };
  const REAL_ENV = { FLITT_MERCHANT_ID: "1700123", FLITT_SECRET_KEY: "s3cr3t-from-flitt" };

  test("nothing set means payments are off, not broken", () => {
    assert.deepEqual(flittConfig({}), { ok: false, reason: "unset" });
    assert.deepEqual(flittConfig({ FLITT_MERCHANT_ID: "1700123" }), { ok: false, reason: "unset" });
    assert.deepEqual(flittConfig({ FLITT_SECRET_KEY: "x", FLITT_MERCHANT_ID: "  " }), { ok: false, reason: "unset" });
  });

  test("a merchant id that is not a number is refused", () => {
    assert.deepEqual(
      flittConfig({ ...REAL_ENV, FLITT_MERCHANT_ID: "1700123x" }),
      { ok: false, reason: "invalid_merchant_id" },
    );
  });

  test("the sandbox works everywhere except production, and says it is the sandbox", () => {
    const local = flittConfig(SANDBOX_ENV);
    assert.equal(local.ok, true);
    assert.equal(local.config.sandbox, true);
    assert.equal(local.config.merchantId, 1549901);
    assert.equal(flittConfig({ ...SANDBOX_ENV, VERCEL_ENV: "preview" }).ok, true);
  });

  test("🚨 the PUBLIC sandbox key is refused on production, either way it is detected", () => {
    // Anyone can sign an "approved" callback with it. On production that is a
    // free month for whoever bothers.
    const refused = { ok: false, reason: "sandbox_in_production" };
    assert.deepEqual(flittConfig({ ...SANDBOX_ENV, VERCEL_ENV: "production" }), refused);
    assert.deepEqual(flittConfig({ ...SANDBOX_ENV, NEXT_PUBLIC_VERCEL_ENV: "production" }), refused);
    // Half a sandbox is still the sandbox.
    assert.deepEqual(flittConfig({ ...REAL_ENV, FLITT_SECRET_KEY: "test", VERCEL_ENV: "production" }), refused);
    assert.deepEqual(flittConfig({ ...REAL_ENV, FLITT_MERCHANT_ID: "1549901", VERCEL_ENV: "production" }), refused);
  });

  test("🧪 the pre-launch rehearsal switch lets the sandbox onto production, and only with `yes`", () => {
    const rehearsal = flittConfig({
      ...SANDBOX_ENV,
      VERCEL_ENV: "production",
      FLITT_ALLOW_SANDBOX_ON_PRODUCTION: "yes",
    });
    assert.equal(rehearsal.ok, true);
    assert.equal(rehearsal.config.sandbox, true, "and it still says it is the sandbox");
    for (const loose of ["true", "1", "YES", "on", ""]) {
      assert.equal(
        flittConfig({ ...SANDBOX_ENV, VERCEL_ENV: "production", FLITT_ALLOW_SANDBOX_ON_PRODUCTION: loose }).ok,
        false,
        loose,
      );
    }
  });

  test("the switch changes nothing once the real keys are in", () => {
    const live = flittConfig({ ...REAL_ENV, VERCEL_ENV: "production", FLITT_ALLOW_SANDBOX_ON_PRODUCTION: "yes" });
    assert.deepEqual(live, {
      ok: true,
      config: { merchantId: 1700123, secretKey: "s3cr3t-from-flitt", sandbox: false },
    });
  });

  test("real keys on production: the go-live state", () => {
    const live = flittConfig({ ...REAL_ENV, VERCEL_ENV: "production" });
    assert.deepEqual(live, {
      ok: true,
      config: { merchantId: 1700123, secretKey: "s3cr3t-from-flitt", sandbox: false },
    });
  });

  test("stray whitespace from a pasted value does not change the key", () => {
    const pasted = flittConfig({ FLITT_MERCHANT_ID: " 1700123\n", FLITT_SECRET_KEY: " s3cr3t \n" });
    assert.equal(pasted.config.merchantId, 1700123);
    assert.equal(pasted.config.secretKey, "s3cr3t");
  });
});

describe("createFlittCheckout", () => {
  const ORDER = {
    orderId: "cd-test-1",
    amountTetri: 7000,
    description: "Clean Door: ყოველდღიური სერვისი, 1 თვე",
    responseUrl: "https://cleandoor.ge/api/payments/return",
    callbackUrl: "https://cleandoor.ge/api/payments/callback",
    lifetimeSeconds: 3600,
    lang: "ka",
  };

  test("sends one signed request in Flitt's envelope, amount in tetri", async (t) => {
    const sent = fakeFlitt(t, {
      checkout_url: "https://pay.flitt.com/merchants/x/default/index.html?token=t",
      payment_id: "1024882697",
      response_status: "success",
    });
    const result = await createFlittCheckout(SANDBOX, ORDER);

    assert.deepEqual(result, {
      ok: true,
      value: {
        checkoutUrl: "https://pay.flitt.com/merchants/x/default/index.html?token=t",
        paymentId: "1024882697",
      },
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, "https://pay.flitt.com/api/checkout/url");
    const { request } = sent[0].body;
    assert.deepEqual(request, {
      order_id: "cd-test-1",
      merchant_id: 1549901,
      order_desc: ORDER.description,
      amount: 7000,
      currency: "GEL",
      response_url: ORDER.responseUrl,
      server_callback_url: ORDER.callbackUrl,
      lifetime: 3600,
      lang: "ka",
      signature: flittSignature("test", request),
    });
  });

  test("⚠️ HTTP 200 carrying a failure is a failure", async (t) => {
    fakeFlitt(t, {
      error_code: 1014,
      error_message: "Invalid signature",
      request_id: "GtNWy36qh9BjX",
      response_status: "failure",
    });
    assert.deepEqual(await createFlittCheckout(SANDBOX, ORDER), {
      ok: false,
      error: { code: "1014", message: "Invalid signature" },
    });
  });

  test("a duplicate order id comes back as Flitt's 1013", async (t) => {
    fakeFlitt(t, { error_code: 1013, error_message: "Duplicate order", response_status: "failure" });
    const result = await createFlittCheckout(SANDBOX, ORDER);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "1013");
  });

  test("a network failure is reported, never thrown", async (t) => {
    t.mock.method(globalThis, "fetch", async () => {
      throw new TypeError("fetch failed");
    });
    const result = await createFlittCheckout(SANDBOX, ORDER);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "network");
  });

  test("a non-200 answer is reported with its status", async (t) => {
    fakeFlitt(t, {}, { status: 502 });
    const result = await createFlittCheckout(SANDBOX, ORDER);
    assert.equal(result.error.code, "http_502");
  });

  test("success without a checkout URL is not success", async (t) => {
    fakeFlitt(t, { response_status: "success" });
    const result = await createFlittCheckout(SANDBOX, ORDER);
    assert.equal(result.error.code, "bad_reply");
  });

  test("an amount that is not whole tetri is a programming error", async () => {
    // 70 would charge 0.70 ₾; 70.5 is not a valid amount at all. Both are
    // bugs in the caller, so they throw instead of reaching the bank.
    await assert.rejects(createFlittCheckout(SANDBOX, { ...ORDER, amountTetri: 70.5 }));
    await assert.rejects(createFlittCheckout(SANDBOX, { ...ORDER, amountTetri: 0 }));
    await assert.rejects(createFlittCheckout(SANDBOX, { ...ORDER, amountTetri: -7000 }));
  });
});

describe("fetchFlittOrderStatus", () => {
  test("asks with a signed request and returns the verified order", async (t) => {
    const sent = fakeFlitt(t, STATUS_REPLY);
    const result = await fetchFlittOrderStatus(SANDBOX, "cd-fixture-0001");
    assert.equal(result.ok, true);
    assert.equal(result.value.order_status, "created");
    assert.equal(sent[0].url, "https://pay.flitt.com/api/status/order_id");
    const { request } = sent[0].body;
    assert.equal(request.signature, flittSignature("test", request));
  });

  test("🚨 a reply that does not verify is refused, not trusted", async (t) => {
    fakeFlitt(t, { ...STATUS_REPLY, order_status: "approved" });
    const result = await fetchFlittOrderStatus(SANDBOX, "cd-fixture-0001");
    assert.deepEqual(result, {
      ok: false,
      error: { code: "bad_signature", message: "status reply" },
    });
  });

  test("an unknown order is Flitt's error, passed through", async (t) => {
    fakeFlitt(t, { error_code: 1018, error_message: "Order not found", response_status: "failure" });
    const result = await fetchFlittOrderStatus(SANDBOX, "nope");
    assert.equal(result.error.code, "1018");
  });
});

describe("reverseFlittOrder", () => {
  const ORDER = "cd_mh3x9k2a_1f2e3d4c5b6a";
  /**
   * The reversal reply in the shape the sandbox returned on 2026-10-23
   * (`reverse_id` really was empty). Signed by hand, outside the code under
   * test: the values that are not empty, ordered by field name, behind the
   * key, joined with bars.
   */
  const REVERSED = {
    reverse_status: "approved",
    order_id: ORDER,
    response_description: "",
    response_code: "",
    merchant_id: 1549901,
    response_status: "success",
    reverse_id: "",
    reversal_amount: "2333",
    transaction_id: "2292422007",
  };
  REVERSED.signature = createHash("sha1")
    .update(`test|1549901|${ORDER}|success|2333|approved|2292422007`, "utf8")
    .digest("hex");

  test("sends one signed request, amount in tetri, and reads the verified reply", async (t) => {
    const sent = fakeFlitt(t, REVERSED);
    const result = await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 2333 });

    assert.equal(result.ok, true, JSON.stringify(result));
    // The sandbox left reverse_id empty, so the transaction id names it.
    assert.equal(result.value.reverseId, "2292422007");
    assert.equal(result.value.reversalAmount, 2333);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, "https://pay.flitt.com/api/reverse/order_id");
    const { request } = sent[0].body;
    assert.deepEqual(request, {
      order_id: ORDER,
      merchant_id: 1549901,
      amount: 2333,
      currency: "GEL",
      signature: flittSignature("test", request),
    });
  });

  test("a reverse_id, when Flitt gives one, is the one kept", async (t) => {
    const reply = { ...REVERSED, reverse_id: "rv-77" };
    reply.signature = flittSignature("test", reply);
    fakeFlitt(t, reply);
    const result = await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 2333 });
    assert.equal(result.value.reverseId, "rv-77");
  });

  test("🚨 a forged \"approved\" is refused: the money did not move", async (t) => {
    // Signed with somebody else's key, or altered after signing: both fail.
    const otherKey = { ...REVERSED, signature: flittSignature("not-our-key", REVERSED) };
    fakeFlitt(t, otherKey);
    assert.deepEqual(await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 2333 }), {
      ok: false,
      error: { code: "bad_signature", message: "reverse reply" },
    });
  });

  test("🚨 a reply altered after signing is refused too", async (t) => {
    fakeFlitt(t, { ...REVERSED, reversal_amount: "7000" });
    const result = await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 2333 });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "bad_signature");
  });

  test("an unsigned reply is not an answer", async (t) => {
    const { signature: _drop, ...unsigned } = REVERSED;
    void _drop;
    fakeFlitt(t, unsigned);
    const result = await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 2333 });
    assert.equal(result.error.code, "bad_signature");
  });

  test("a call that worked but a reversal that was refused is a failure", async (t) => {
    const declined = {
      ...REVERSED,
      reverse_status: "declined",
      response_code: "1043",
      response_description: "Reversal amount exceeds order amount",
    };
    declined.signature = flittSignature("test", declined);
    fakeFlitt(t, declined);
    assert.deepEqual(await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 9999 }), {
      ok: false,
      error: { code: "reverse_declined", message: "Reversal amount exceeds order amount" },
    });
  });

  test("refunding more than is left is Flitt's 1127 (measured on the sandbox 2026-10-25)", async (t) => {
    fakeFlitt(t, {
      error_code: 1127,
      error_message: "Amount exceeds available for reverse",
      response_status: "failure",
    });
    assert.deepEqual(await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 7000 }), {
      ok: false,
      error: { code: "1127", message: "Amount exceeds available for reverse" },
    });
  });

  test("Flitt's failure envelope is passed through with its code", async (t) => {
    fakeFlitt(t, { error_code: 1018, error_message: "Order not found", response_status: "failure" });
    const result = await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 2333 });
    assert.deepEqual(result, { ok: false, error: { code: "1018", message: "Order not found" } });
  });

  test("a network failure is reported, never thrown", async (t) => {
    t.mock.method(globalThis, "fetch", async () => {
      throw new TypeError("fetch failed");
    });
    const result = await reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 2333 });
    assert.equal(result.error.code, "network");
  });

  test("an amount that is not whole tetri is a programming error", async () => {
    await assert.rejects(reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 23.33 }));
    await assert.rejects(reverseFlittOrder(SANDBOX, { orderId: ORDER, amountTetri: 0 }));
  });
});

describe("live sandbox", { skip: !process.env.FLITT_LIVE && "set FLITT_LIVE=1 to call Flitt's public sandbox" }, () => {
  test("a Georgian order opens, and its status comes back signed", async () => {
    const orderId = `cd-livetest-${Date.now()}`;
    const opened = await createFlittCheckout(SANDBOX, {
      orderId,
      amountTetri: 7000,
      description: "Clean Door: ყოველდღიური სერვისი, 1 თვე",
      responseUrl: "https://example.com/return",
      callbackUrl: "https://example.com/callback",
      lifetimeSeconds: 600,
    });
    assert.equal(opened.ok, true, JSON.stringify(opened));

    // fetchFlittOrderStatus refuses a reply it cannot verify, so `ok` here is
    // the live proof that Flitt signs replies the way we check them.
    const status = await fetchFlittOrderStatus(SANDBOX, orderId);
    assert.equal(status.ok, true, JSON.stringify(status));
    assert.equal(status.value.order_status, "created");
    assert.equal(String(status.value.amount), "7000");
    assert.equal(status.value.currency, "GEL");
    assert.equal(String(status.value.payment_id), opened.value.paymentId);

    const again = await createFlittCheckout(SANDBOX, {
      orderId,
      amountTetri: 7000,
      description: "Clean Door",
      responseUrl: "https://example.com/return",
      callbackUrl: "https://example.com/callback",
    });
    assert.equal(again.ok, false);
    assert.equal(again.error.code, "1013", "an order id is accepted once");
  });
});
