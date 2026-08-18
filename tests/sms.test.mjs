/**
 * Clean Door — the SMS transport's two safety rails.
 *
 * 💸 Everything here guards spending. The reference is what makes a repeated
 * event cost nothing instead of twice; the sender check is what stops a
 * misconfiguration from failing all hundred messages instead of one.
 *
 * Deliberately no network. This file never calls SMSOffice: a test that spends
 * real balance is a test nobody runs. What the provider does with a valid
 * request is their contract to keep, and we will learn it from the delivery
 * reports. What we owe is a well-formed request every time.
 *
 * Run with: npm run test:sms
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  smsReference,
  parseReference,
  REFERENCE_MAX,
} from "@/lib/server/reference.ts";
import { senderProblem, SMS_ERROR, isConfigError, isRetryable } from "@/lib/server/sms.ts";

const UID = "aB7xK9mQ2pLr4sT6vW8yZ0cD1eF3"; // a real-shaped Firebase uid: 28 chars

describe("smsReference: 20 characters, and never one more", () => {
  test("the provider's hard limit is respected", () => {
    // The reason this file exists. A uid alone is 28 characters, so the natural
    // key cannot travel; if this assertion ever fails, delivery reports stop
    // arriving and the contract's 50-70% becomes unmeasurable.
    const ref = smsReference("rnw", `renewal_${UID}_2026-09-18`);
    assert.equal(ref.length, REFERENCE_MAX);
    assert.ok(ref.length <= 20);
  });

  test("the same event always names itself the same way", () => {
    // This IS the idempotency. Two cron runs on the same day must produce the
    // same reference, so the second `create()` fails and no money is spent.
    const key = `renewal_${UID}_2026-09-18`;
    assert.equal(smsReference("rnw", key), smsReference("rnw", key));
  });

  test("a different month is a different message", () => {
    assert.notEqual(
      smsReference("rnw", `renewal_${UID}_2026-09-18`),
      smsReference("rnw", `renewal_${UID}_2026-10-18`),
    );
  });

  test("a different person is a different message", () => {
    assert.notEqual(
      smsReference("rnw", `renewal_${UID}_2026-09-18`),
      smsReference("rnw", `renewal_zZ9yX8wV7uT6sR5qP4oN3mL2kJ1i_2026-09-18`),
    );
  });

  test("the same key under two events does not collide", () => {
    // "your month is ending" and "your month ended" share everything except
    // which one they are. Without the code in the string they would be one.
    const key = `${UID}_2026-09-18`;
    assert.notEqual(smsReference("rnw", key), smsReference("exp", key));
  });

  test("the tag is readable on the provider's own campaign page", () => {
    assert.ok(smsReference("rnw", "x").startsWith("rnw-"));
  });

  test("a bad event code fails loudly rather than silently shortening", () => {
    // Codes are constants in the catalogue, so this is a programming error. A
    // truncated tag would quietly merge two events into one reference space.
    assert.throws(() => smsReference("r", "x"), /3 alphanumeric/);
    assert.throws(() => smsReference("", "x"), /3 alphanumeric/);
    assert.throws(() => smsReference("--", "x"), /3 alphanumeric/);
  });
});

describe("parseReference: untrusted input from another company", () => {
  test("a reference we made is accepted", () => {
    const ref = smsReference("rnw", `renewal_${UID}_2026-09-18`);
    assert.equal(parseReference(ref), ref);
  });

  test("transport damage is absorbed, not rejected", () => {
    const ref = smsReference("exp", "k");
    assert.equal(parseReference(` ${ref.toUpperCase()} `), ref);
  });

  test("anything else can never become a database path", () => {
    // The delivery report is an unauthenticated GET. Whatever arrives here is a
    // stranger's string, and it is about to be used as a document id.
    for (const bad of [
      "",
      "rnw-",
      "rnw-zzzzzzzzzzzzzzzz", // right shape, not hex
      "rnw-3f9c2b1d4e5f607", // one short
      "rnw-3f9c2b1d4e5f60712", // one long
      "../../../users/admin",
      "rnw/3f9c2b1d4e5f6071",
      null,
      undefined,
      42,
      {},
    ]) {
      assert.equal(parseReference(bad), null, JSON.stringify(bad));
    }
  });
});

describe("senderProblem: caught before the request, not after", () => {
  test("a plain latin name is fine", () => {
    assert.equal(senderProblem("CleanDoor"), null);
    assert.equal(senderProblem("Clean-Door"), null);
    assert.equal(senderProblem("cleandoor.g"), null);
  });

  test("empty is refused with an explanation", () => {
    assert.ok(senderProblem(""));
  });

  test("eleven characters is the edge, twelve is over it", () => {
    // The provider's documented cap. Error 110 arrives only after the request,
    // by which time every message in the run has already failed.
    //
    // 📌 Worth knowing before choosing a sender: `cleandoor.ge` is TWELVE
    // characters and cannot be one. The domain does not fit in this field.
    assert.equal(senderProblem("CleanDoorGE"), null); // exactly 11
    assert.ok(senderProblem("CleanDoorGEO")); // 12
    assert.ok(senderProblem("cleandoor.ge")); // 12
  });

  test("Georgian in the sender is refused", () => {
    // Latin only. This is the mistake most likely to be made by hand, since
    // every other string in this product is Georgian.
    assert.ok(senderProblem("ქლინდორი"));
  });

  test("spaces and punctuation outside the allowed set are refused", () => {
    assert.ok(senderProblem("Clean Door"));
    assert.ok(senderProblem("Clean_Door"));
  });
});

describe("error codes are sorted by who can fix them", () => {
  test("a configuration failure means every message is failing", () => {
    // 120 is "API not enabled in the profile". One person opening one panel
    // fixes all of it, and they need to know now.
    for (const code of [20, 80, 110, 120, 150, 500, 700]) {
      assert.ok(isConfigError(code), String(code));
    }
  });

  test("one subscriber's bad number is not an outage", () => {
    for (const code of [10, 75, 76, 77]) {
      assert.ok(!isConfigError(code), String(code));
    }
  });

  test("only a temporary provider fault is worth retrying", () => {
    assert.ok(isRetryable(-100));
    for (const code of [0, 20, 76, 120]) {
      assert.ok(!isRetryable(code), String(code));
    }
  });

  test("every code has Georgian text, and none of it uses an em dash", () => {
    for (const [code, text] of Object.entries(SMS_ERROR)) {
      assert.ok(text.length > 0, code);
      assert.ok(!text.includes("—"), `em dash in ${code}`);
    }
  });
});
