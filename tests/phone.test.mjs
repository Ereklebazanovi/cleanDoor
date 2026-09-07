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
  toNationalDigits,
  PHONE_DIGITS,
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

describe("toNationalDigits: what the register field is allowed to hold", () => {
  // 📞 The guard the founders asked for on 2026-09-07. The eight-digit and the
  // ten-digit number were the two ways a paying subscriber ended up
  // unreachable, and the field now makes both impossible to type rather than
  // merely unlikely. Every case below is a keystroke or a paste somebody
  // actually performs while registering a neighbour at their door.

  test("nine digits are kept exactly as typed", () => {
    assert.equal(toNationalDigits("599123456"), "599123456");
  });

  test("a tenth digit cannot get in", () => {
    // The ten-digit slip: one doubled keystroke. The tenth never lands.
    assert.equal(toNationalDigits("5991234567"), "599123456");
    assert.equal(toNationalDigits("599123456789"), "599123456");
  });

  test("eight digits stay eight, and are NOT padded or guessed at", () => {
    // Half a number is not yet a wrong number. The counter reads 8/9 and the
    // form refuses to submit; nothing here invents the missing digit.
    assert.equal(toNationalDigits("59912345"), "59912345");
  });

  test("a number pasted from a chat loses its country code", () => {
    // The field prints +995 beside the box, so the box must never contain it.
    for (const raw of [
      "+995599123456",
      "995599123456",
      "00995599123456",
      "+995 599 12 34 56",
      "(+995) 599-12-34-56",
    ]) {
      assert.equal(toNationalDigits(raw), "599123456", raw);
    }
  });

  test("the country code typed by hand disappears instead of eating the number", () => {
    // Somebody who types 995 into a box already labelled +995 would otherwise
    // spend three of their nine places on it and be cut off at 995599123.
    assert.equal(toNationalDigits("995"), "");
    assert.equal(toNationalDigits("995599123456"), "599123456");
  });

  test("a trunk zero is dropped rather than pushing the last digit off", () => {
    assert.equal(toNationalDigits("0599123456"), "599123456");
  });

  test("spaces, dashes and letters never occupy a place", () => {
    assert.equal(toNationalDigits("599 12 34 56"), "599123456");
    assert.equal(toNationalDigits("599-12-34-56"), "599123456");
    assert.equal(toNationalDigits(" 599 abc 123456 "), "599123456");
  });

  test("a partly typed number is left alone", () => {
    assert.equal(toNationalDigits("5"), "5");
    assert.equal(toNationalDigits("59"), "59");
  });

  test("a missing value never throws", () => {
    // Same contract as parsePhone: the account form seeds this field from a
    // `users` document that may predate the field entirely.
    assert.equal(toNationalDigits(undefined), "");
    assert.equal(toNationalDigits(null), "");
    assert.equal(toNationalDigits(""), "");
  });

  test("passing its own output back through changes nothing", () => {
    assert.equal(
      toNationalDigits(toNationalDigits("+995 599 12 34 56")),
      "599123456",
    );
  });
});

describe("the field and the SMS layer agree", () => {
  // The point of the whole exercise: whatever the register form lets somebody
  // save must be a number the provider can be handed. If these two ever
  // disagree, a form that looked accepted produces a subscriber who hears
  // nothing, which is the failure this field exists to remove.

  test("a full field always yields a sendable number", () => {
    const field = toNationalDigits("+995 599 12 34 56");
    assert.equal(field.length, PHONE_DIGITS);
    assert.equal(normalisePhone(field), E164);
  });

  test("a landline passes the field and is stopped by the check", () => {
    // toNationalDigits is deliberately permissive: it rules on what may be
    // TYPED, not on what can be reached. parsePhone is what refuses, and both
    // forms ask it before they save anything.
    const field = toNationalDigits("322123456");
    assert.equal(field, "322123456");
    assert.equal(parsePhone(field).problem, "not-mobile");
    assert.equal(normalisePhone(field), null);
  });

  test("a short field is refused, never sent", () => {
    assert.equal(parsePhone(toNationalDigits("59912345")).problem, "too-short");
  });

  test("nine digits is the only length the field can produce", () => {
    // "too-long" is now unreachable from the forms. It stays in parsePhone for
    // rows written before the field existed, and as the SMS layer's own guard.
    assert.ok(toNationalDigits("5991234567890").length <= PHONE_DIGITS);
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
