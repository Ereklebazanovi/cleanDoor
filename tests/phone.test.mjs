/**
 * Clean Door — phone numbers, the gate every paid message passes through.
 *
 * 📞 Once SMS is live, this file guards actual money. A number that normalises
 * wrongly is not a cosmetic bug: the provider is charged, the balance drops, and
 * the client hears nothing. Worse, we are contractually measuring delivery rate,
 * so a bad number does not merely fail - it lies, by showing up as a delivery
 * failure the operator never caused.
 *
 * The contract is narrow: whatever a human types, `parsePhone` yields either a
 * `995XXXXXXXXX` string safe to hand a provider, or a reason nobody has to guess
 * at. Never a throw, never a half-formed number, never a landline.
 *
 * Run with: npm run test:phone
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  parsePhone,
  normalisePhone,
  phoneErrorMessage,
  formatPhone,
  PHONE_PROBLEM_MESSAGE,
} from "@/lib/phone.ts";

/** The number every case below is trying to arrive at. */
const E164 = "995599123456";

describe("the shape production actually contains", () => {
  // Every one of the 13 real numbers on file (4 accounts, 9 leads) on
  // 2026-08-18 was nine bare digits. If this case ever breaks, SMS is down for
  // the whole customer base, not for an edge case.
  test("nine bare digits, the way Georgians type a number", () => {
    assert.deepEqual(parsePhone("599123456"), { ok: true, e164: E164 });
  });
});

describe("every other form of the same number", () => {
  const equivalents = [
    "+995599123456",
    "+995 599 12 34 56",
    "995599123456",
    "995 599 123 456",
    "00995599123456",
    "(+995) 599-12-34-56",
    "599 12 34 56",
    "599-123-456",
    " 599123456 ",
    "\t599123456\n",
  ];
  for (const raw of equivalents) {
    test(`${JSON.stringify(raw)} is the same person`, () => {
      assert.equal(normalisePhone(raw), E164);
    });
  }
});

describe("numbers that cannot receive a message", () => {
  test("a Tbilisi landline is valid, Georgian, and unreachable", () => {
    // The dangerous one: nine digits, correct country, looks perfect. Accepting
    // it would mean paying for messages that vanish in silence.
    assert.deepEqual(parsePhone("322123456"), {
      ok: false,
      problem: "not-mobile",
    });
    assert.deepEqual(parsePhone("+995 322 12 34 56"), {
      ok: false,
      problem: "not-mobile",
    });
  });

  test("a foreign number is refused rather than guessed at", () => {
    // 12 digits, wrong country. Never silently re-homed to 995.
    assert.deepEqual(parsePhone("491701234567"), {
      ok: false,
      problem: "not-georgian",
    });
  });

  test("too few digits", () => {
    assert.equal(parsePhone("59912345").problem, "too-short");
    assert.equal(parsePhone("+995 599").problem, "too-short");
  });

  test("too many digits", () => {
    assert.equal(parsePhone("9955991234567").problem, "too-long");
  });

  test("nothing, or nothing usable", () => {
    for (const raw of ["", "   ", "ჯერ არ ვიცი", "-", "n/a"]) {
      assert.equal(parsePhone(raw).problem, "empty", raw);
    }
  });

  test("a missing value never throws", () => {
    // The layer runs inside a cron job. A `users` document written before the
    // field existed must fail as data, not as a crash that stops the run.
    assert.equal(parsePhone(undefined).ok, false);
    assert.equal(parsePhone(null).ok, false);
    assert.equal(normalisePhone(undefined), null);
  });
});

describe("normalisePhone: the SMS layer's only question", () => {
  test("a sendable number, or nothing", () => {
    assert.equal(normalisePhone("599123456"), E164);
    assert.equal(normalisePhone("322123456"), null);
    assert.equal(normalisePhone(""), null);
  });

  test("normalising twice changes nothing", () => {
    // Idempotence matters: a number is normalised on write AND before sending,
    // and the second pass must not corrupt what the first one produced.
    assert.equal(normalisePhone(normalisePhone("599123456")), E164);
  });
});

describe("what a human is told", () => {
  test("a good number produces no complaint", () => {
    assert.equal(phoneErrorMessage("599123456"), null);
  });

  test("every problem has a Georgian message, and none is empty", () => {
    for (const [problem, message] of Object.entries(PHONE_PROBLEM_MESSAGE)) {
      assert.ok(message.length > 0, problem);
      // House rule: never an em dash in customer-facing text.
      assert.ok(!message.includes("—"), `em dash in ${problem}`);
    }
  });

  test("the landline message says why, not just no", () => {
    assert.equal(
      phoneErrorMessage("322123456"),
      PHONE_PROBLEM_MESSAGE["not-mobile"],
    );
  });
});

describe("formatPhone: what a screen shows", () => {
  test("grouped, without the country code", () => {
    assert.equal(formatPhone("599123456"), "599 12 34 56");
    assert.equal(formatPhone("+995 599 12 34 56"), "599 12 34 56");
  });

  test("an unparseable value is shown as stored, not as a blank", () => {
    // An admin looking at a broken record must see the broken record.
    assert.equal(formatPhone("ჯერ არ ვიცი"), "ჯერ არ ვიცი");
  });
});
