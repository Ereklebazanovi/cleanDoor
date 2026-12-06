/**
 * Clean Door — the event catalogue, and the guard on what it costs.
 *
 * 💸 The whole point of this file is the length check. A Georgian message is one
 * SMS up to 70 UTF-16 units and two from 71, so a single word added to a
 * sentence can double what that event costs forever. Nobody can be expected to
 * count characters by eye in a language where they also cannot see that an emoji
 * takes two slots. The test counts them.
 *
 * Every text is measured at its LONGEST possible substitution: the longest
 * Georgian month name, a two-digit day, a two-digit notice window. A message
 * that only fits in January is not a message that fits.
 *
 * The second job here is to pin the events that must stay silent. `sms: null`
 * on "visit completed" is roughly 90 GEL a month, and it is exactly the kind of
 * decision that gets undone by accident during a later refactor.
 *
 * Run with: npm run test:events
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildEvent, EVENT_NAMES } from "@/lib/sms/events.ts";

const UID = "aB7xK9mQ2pLr4sT6vW8yZ0cD1eF3";

/** UTF-16 units, which is what the provider bills on. Emoji count as 2. */
const units = (t) =>
  [...t].reduce((n, ch) => n + (ch.codePointAt(0) > 0xffff ? 2 : 1), 0);
const segments = (n) => (n <= 70 ? 1 : Math.ceil(n / 67));

/**
 * The most expensive possible version of every event.
 *
 * `28 სექტემბერი` is the worst date this product can render: September is the
 * longest month name at ten characters, and a two-digit day adds one more.
 */
const WORST_DATE = "2026-09-28T00:00:00.000Z";

/**
 * ...and its day-key twin, for the messages that name a START date.
 *
 * `28 სექტემბრიდან` is worse still: the ablative is two characters longer than
 * the nominative, so the activation message is the longest thing this product
 * ever texts anybody.
 */
const WORST_DAY_KEY = "2026-09-28";
const WORST = {
  renewal_due: { name: "renewal_due", uid: UID, paidUntil: WORST_DATE, days: 10 },
  expired: { name: "expired", uid: UID, paidUntil: WORST_DATE },
  closed: { name: "closed", uid: UID, paidUntil: WORST_DATE },
  activated: {
    name: "activated",
    uid: UID,
    paidUntil: WORST_DATE,
    startsOn: WORST_DAY_KEY,
  },
  // The restart wording, which is the longer of this event's two forms: it
  // carries a date the plain renewal does not.
  payment: {
    name: "payment",
    uid: UID,
    paidUntil: WORST_DATE,
    startsOn: WORST_DAY_KEY,
  },
  payment_reversed: { name: "payment_reversed", uid: UID, at: WORST_DATE },
  // 69.77 ₾ is the longest amount a 70 ₾ month can return: five characters.
  refunded: { name: "refunded", uid: UID, amountTetri: 6977, paidUntil: WORST_DATE, refundId: "Xy7Qm2LpR4tVw9ZbN1cD" },
  credited: { name: "credited", uid: UID, days: 30, paidUntil: WORST_DATE, creditId: "Xy7Qm2LpR4tVw9ZbN1cD" },
  paused: { name: "paused", uid: UID, at: WORST_DATE },
  resumed: { name: "resumed", uid: UID, paidUntil: WORST_DATE },
  canceling: { name: "canceling", uid: UID, paidUntil: WORST_DATE },
  uncanceling: { name: "uncanceling", uid: UID, paidUntil: WORST_DATE },
  building_open: { name: "building_open", uid: UID, buildingId: "b_chavchavadze_37" },
  pickup_done: { name: "pickup_done", uid: UID, pickupId: `${UID}_2026-09-28`, time: "11:42" },
  pickup_failed: {
    name: "pickup_failed",
    uid: UID,
    pickupId: `${UID}_2026-09-28`,
    reason: "no_access",
    note: "დომოფონი არ მუშაობდა",
    streak: 1,
  },
  bags_dispatched: { name: "bags_dispatched", uid: UID, requestId: "r_abc123" },
  /**
   * The only event carrying text from outside the catalogue, so its worst case
   * is not a long date but an unbounded person. A name and an address that
   * could each fill a message on their own prove the clipping, and prove it
   * against the same 70-unit assertion as everything else.
   */
  registered: {
    name: "registered",
    uid: UID,
    newUserId: "9zYxWvUtSrQpOnMlKjIhGfEdCbA1",
    who: "ალექსანდრე მაისურაძე-ჯავახიშვილი",
    where: "ახალი: ვაჟა-ფშაველას გამზირი 71ბ, კორპუსი 3 · სადარბაზო 2, ბინა 145",
  },
};

describe("every SMS fits in one message, at its longest", () => {
  for (const name of EVENT_NAMES) {
    test(name, () => {
      const built = buildEvent(WORST[name]);
      if (built.sms === null) return; // in-app only, nothing to bill
      const n = units(built.sms);
      assert.ok(
        n <= 70,
        `"${built.sms}" is ${n} units = ${segments(n)} SMS. The limit is 70.`,
      );
    });
  }
});

describe("the catalogue covers itself", () => {
  test("every declared name actually builds", () => {
    // EVENT_NAMES is what the length guard iterates. A new event missing from
    // it would ship completely unmeasured.
    for (const name of EVENT_NAMES) {
      assert.ok(WORST[name], `${name} has no worst-case fixture`);
      assert.equal(buildEvent(WORST[name]).code.length, 3, name);
    }
  });

  test("no two events share a code", () => {
    // Codes prefix the provider-facing reference. Two events sharing one would
    // put them in the same reference space and make one silently suppress the
    // other as a duplicate.
    const codes = EVENT_NAMES.map((n) => buildEvent(WORST[n]).code);
    assert.equal(new Set(codes).size, codes.length);
  });

  test("no text uses an em dash", () => {
    // House rule, and it applies to what a client reads above all.
    for (const name of EVENT_NAMES) {
      const b = buildEvent(WORST[name]);
      assert.ok(!b.inApp.includes("—"), `${name} in-app`);
      assert.ok(!(b.sms ?? "").includes("—"), `${name} sms`);
    }
  });

  test("no SMS carries an emoji", () => {
    // In-app text may. An emoji in an SMS costs two of the seventy units, which
    // is a decoration billed at roughly three percent of the message.
    for (const name of EVENT_NAMES) {
      const sms = buildEvent(WORST[name]).sms;
      if (!sms) continue;
      assert.equal(units(sms), [...sms].length, `${name} contains an emoji`);
    }
  });

  test("every key is stable across two identical builds", () => {
    // The key IS the idempotency. A clock or a random value inside one would
    // mean the same event bills twice.
    for (const name of EVENT_NAMES) {
      assert.equal(buildEvent(WORST[name]).key, buildEvent(WORST[name]).key, name);
    }
  });
});

describe("the events that must never cost money", () => {
  test("a completed visit is never texted", () => {
    // 🚨 ~3000 messages a month at a hundred subscribers, to say something the
    // client can see from their own doorway. This assertion is worth ~90 GEL.
    assert.equal(buildEvent(WORST.pickup_done).sms, null);
  });

  test("what the client just did themselves is never texted", () => {
    for (const name of ["paused", "resumed", "canceling", "uncanceling"]) {
      assert.equal(buildEvent(WORST[name]).sms, null, name);
    }
  });

  test("somebody who chose to leave is not argued with", () => {
    assert.equal(buildEvent(WORST.closed).sms, null);
  });

  test("a correction is not announced by text", () => {
    // A reversal almost always means an admin clicked the wrong row, so the
    // person being corrected is somebody who never paid and has just been
    // texted that they had. A second message about the first is noise
    // stacked on a mistake, and the in-app note is still written.
    const built = buildEvent(WORST.payment_reversed);
    assert.equal(built.sms, null);
    assert.ok(built.inApp.length > 0);
  });

  test("💸 money back on a card is told in the app and by text, in the approved words", () => {
    const built = buildEvent({ ...WORST.refunded, amountTetri: 2333 });
    const text = "თქვენს ბარათზე დაბრუნდა 23.33 ₾. გამოწერის ვადა: 28 სექტემბერი.";
    assert.equal(built.inApp, text);
    assert.equal(built.sms, text);
    assert.equal(buildEvent({ ...WORST.refunded, amountTetri: 7000 }).sms.includes("70 ₾"), true);
  });

  test("💸 a refund that ends an unstarted month says it ended, not a date", () => {
    const built = buildEvent({ ...WORST.refunded, amountTetri: 6000, ended: true });
    const text = "თქვენს ბარათზე დაბრუნდა 60 ₾. გამოწერა შეწყდა.";
    assert.equal(built.inApp, text);
    assert.equal(built.sms, text);
    assert.ok(built.sms.length <= 70);
  });

  test("days given back are told in the app, not by text", () => {
    const built = buildEvent(WORST.credited);
    assert.equal(built.sms, null);
    assert.equal(built.inApp, "გამოწერას დაემატა 30 დღე. ახალი ვადა: 28 სექტემბერი.");
  });

  test("only the first failure in a run is texted", () => {
    const first = buildEvent({ ...WORST.pickup_failed, streak: 1 });
    assert.ok(first.sms, "the first failure should be sent");
    for (const streak of [2, 3, 7, 30]) {
      assert.equal(
        buildEvent({ ...WORST.pickup_failed, streak }).sms,
        null,
        `streak ${streak}`,
      );
    }
  });

  test("the in-app message is still written when the SMS is not", () => {
    // Silence on SMS must never mean silence altogether: the free channel
    // carries every one of these.
    for (const name of ["pickup_done", "paused", "closed"]) {
      assert.ok(buildEvent(WORST[name]).inApp.length > 0, name);
    }
  });
});

describe("urgent is spent on exactly two events", () => {
  test("a stopped service and a receipt, and nothing else", () => {
    // `urgent` pushes through a block the subscriber set themselves. It is
    // defensible for a fact about their own account, not for a nudge.
    const urgent = EVENT_NAMES.filter((n) => buildEvent(WORST[n]).urgent === true);
    assert.deepEqual(urgent.sort(), ["expired", "payment"]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Delivery time
// ─────────────────────────────────────────────────────────────────────────────

describe("no message is ever held back", () => {
  test("no event carries a delivery policy", () => {
    // ⏰ `policy` ("immediate" | "midday") and `@/lib/sms/schedule` behind it
    // were deleted on 2026-09-07: quiet hours held everything between 21:00
    // and 09:00, and the daily run waited for noon. The rule caught test runs
    // and payment receipts, which are the two things nobody wants delayed.
    //
    // This test is what stops it coming back by accident. A `policy` field
    // reappearing on the catalogue means somewhere a message is being held.
    for (const name of EVENT_NAMES) {
      assert.ok(
        !("policy" in buildEvent(WORST[name])),
        `${name} carries a delivery policy`,
      );
    }
  });
});
