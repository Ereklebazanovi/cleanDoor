/**
 * Clean Door — entrance access: what a form may save, what the courier is
 * sent, and who may be sent it (src/lib/access.ts).
 *
 * Run with: npm run test:access
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  ACCESS_CODE_MAX,
  ACCESS_COPY,
  ACCESS_NOTE_MAX,
  accessFromDraft,
  accessProblem,
  courierView,
  describeAccess,
  draftFromAccess,
  EMPTY_ACCESS_DRAFT,
  mayReadDayAccess,
} from "@/lib/access.ts";

const NOW = new Date("2026-10-26T08:00:00.000Z"); // 12:00 in Tbilisi
const draft = (over) => ({ ...EMPTY_ACCESS_DRAFT, ...over });

describe("what a form may save", () => {
  test("nothing chosen is refused with the reason", () => {
    assert.equal(accessProblem(EMPTY_ACCESS_DRAFT), ACCESS_COPY.errors.method);
    assert.equal(accessFromDraft(EMPTY_ACCESS_DRAFT, NOW), null);
  });

  test("a code entrance needs the code", () => {
    assert.equal(accessProblem(draft({ method: "code", code: "   " })), ACCESS_COPY.errors.code);
    assert.equal(accessFromDraft(draft({ method: "code" }), NOW), null);
  });

  test("lengths are capped where the rules cap them", () => {
    const long = "1".repeat(ACCESS_CODE_MAX + 1);
    assert.equal(accessProblem(draft({ method: "code", code: long })), ACCESS_COPY.errors.codeTooLong);
    const note = "ა".repeat(ACCESS_NOTE_MAX + 1);
    assert.equal(accessProblem(draft({ method: "open", note })), ACCESS_COPY.errors.noteTooLong);
    assert.equal(accessProblem(draft({ method: "code", code: "1".repeat(ACCESS_CODE_MAX) })), null);
  });

  test("a code is trimmed and stamped", () => {
    assert.deepEqual(accessFromDraft(draft({ method: "code", code: " 2580 ", note: " ჭიშკარი 147# " }), NOW), {
      method: "code",
      code: "2580",
      note: "ჭიშკარი 147#",
      updatedAt: NOW.toISOString(),
    });
  });

  test("a code typed before switching to chip is not kept out of sight", () => {
    assert.deepEqual(accessFromDraft(draft({ method: "chip", code: "2580" }), NOW), {
      method: "chip",
      updatedAt: NOW.toISOString(),
    });
  });

  test("an empty note is left out, not stored as an empty string", () => {
    const saved = accessFromDraft(draft({ method: "guard", note: "  " }), NOW);
    assert.equal("note" in saved, false);
  });

  test("a saved value opens back into the same draft", () => {
    const saved = accessFromDraft(draft({ method: "code", code: "2580", note: "x" }), NOW);
    assert.deepEqual(draftFromAccess(saved), { method: "code", code: "2580", note: "x" });
    assert.deepEqual(draftFromAccess(undefined), EMPTY_ACCESS_DRAFT);
  });
});

describe("what people are shown", () => {
  test("one line for the profile and the admin", () => {
    assert.equal(describeAccess(undefined), null);
    assert.equal(
      describeAccess({ method: "code", code: "2580", note: "ჭიშკარი 147#", updatedAt: "x" }),
      "კოდით: 2580 · ჭიშკარი 147#",
    );
    assert.equal(describeAccess({ method: "chip", updatedAt: "x" }), "ჩიპით");
  });

  test("the courier gets the way in and nothing else", () => {
    assert.deepEqual(
      courierView({ method: "code", code: "2580", note: "n", updatedAt: "2026-10-26" }),
      { method: "code", code: "2580", note: "n" },
    );
    assert.deepEqual(courierView({ method: "open", updatedAt: "x" }), { method: "open" });
    assert.equal(courierView(undefined), null);
    assert.equal(courierView({ method: "ladder", updatedAt: "x" }), null);
  });

  test("no long dashes and no forbidden words in any of it", () => {
    const text = JSON.stringify(ACCESS_COPY);
    assert.equal(text.includes("—"), false);
    for (const word of ["ნაგავ", "ნაგვ", "მენაგვე", "დასუფთავება", "უკონტაქტო", "გატანა"]) {
      assert.equal(text.includes(word), false, word);
    }
  });
});

describe("who may be sent a day's codes", () => {
  test("an admin, any day", () => {
    assert.equal(mayReadDayAccess("admin", "2026-01-01", NOW), true);
  });

  test("a courier, today only", () => {
    assert.equal(mayReadDayAccess("courier", "2026-10-26", NOW), true);
    assert.equal(mayReadDayAccess("courier", "2026-10-25", NOW), false);
    assert.equal(mayReadDayAccess("courier", "2026-10-27", NOW), false);
  });

  test("between 00:00 and 04:00 Tbilisi, both clocks' today", () => {
    const night = new Date("2026-10-26T21:30:00.000Z"); // 01:30 on the 27th in Tbilisi
    assert.equal(mayReadDayAccess("courier", "2026-10-26", night), true);
    assert.equal(mayReadDayAccess("courier", "2026-10-27", night), true);
    assert.equal(mayReadDayAccess("courier", "2026-10-25", night), false);
  });

  test("a client, or nobody, never", () => {
    assert.equal(mayReadDayAccess("user", "2026-10-26", NOW), false);
    assert.equal(mayReadDayAccess(null, "2026-10-26", NOW), false);
    assert.equal(mayReadDayAccess(undefined, "2026-10-26", NOW), false);
  });
});
