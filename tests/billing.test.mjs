/**
 * Clean Door — the money rules.
 *
 * 💳 Everything here decides whether a client is owed service or owed a bill,
 * and under Plan B those two questions are answered by hand by an admin
 * reading `/admin/money`. A wrong answer is not a cosmetic bug: chasing a
 * paid-up client damages the relationship, and granting a month that was never
 * paid for gives the service away, because money is never returned.
 *
 * Two rules in particular are worth pinning down, because both were decided
 * against an obvious-looking alternative:
 *
 *   · A subscription with no `paidUntil` is NOT paid up. The tempting reading
 *     ("no expiry date means no expiry") grants free service forever to every
 *     document written before the field existed.
 *
 *   · A client with no subscription is only chased for money when their
 *     building is already open. Everyone else in that state is a WAITLISTER,
 *     and the waitlist model exists precisely so nobody is billed before a
 *     courier starts walking to their door.
 *
 * Run with: npm run test:billing
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  CYCLE_DAYS,
  daysLeft,
  effectiveStatus,
  isPaidUp,
  nextPaidUntil,
  planLabel,
  resumedPaidUntil,
  RENEWAL_NOTICE_DAYS,
} from "@/lib/billing.ts";
import {
  billingStateOf,
  isCollectable,
  BILLING_STATE,
  BILLING_ORDER,
} from "@/lib/billingState.ts";

/** A fixed "now" so nothing here depends on the day the suite is run. */
const NOW = new Date("2026-08-11T12:00:00.000Z");

/** A subscription that is paid up for `days` more days. */
const paidFor = (days, extra = {}) => ({
  status: "active",
  tbcRecurringId: "mock",
  planId: "daily",
  paidMonths: 1,
  paidUntil: addDays(NOW.toISOString(), days),
  ...extra,
});

describe("isPaidUp", () => {
  test("a future paidUntil is paid up", () => {
    assert.equal(isPaidUp(paidFor(1), NOW), true);
  });

  test("a past paidUntil is not", () => {
    assert.equal(isPaidUp(paidFor(-1), NOW), false);
  });

  test("🚨 a MISSING paidUntil is not paid up, ever", () => {
    // The whole point: a pre-billing mock document must not read as unlimited
    // free service. If this ever flips, every legacy account gets the service
    // for nothing and nothing on any screen says so.
    const legacy = { status: "active", tbcRecurringId: "seed", planId: "daily", paidMonths: 0 };
    assert.equal(isPaidUp(legacy, NOW), false);
  });
});

describe("daysLeft", () => {
  test("rounds a partial day up, so the last day still counts", () => {
    const sub = { ...paidFor(0), paidUntil: addDays(NOW.toISOString(), 0.5) };
    assert.equal(daysLeft(sub, NOW), 1);
  });

  test("goes negative once the month has lapsed", () => {
    assert.equal(daysLeft(paidFor(-3), NOW), -3);
  });

  test("is null when there is nothing to measure against", () => {
    assert.equal(daysLeft({ status: "active", paidMonths: 0 }, NOW), null);
  });
});

describe("effectiveStatus", () => {
  test("an expired 'active' document reads as past_due without any write", () => {
    // Nothing runs at the instant a month ends, so the stored status outlives
    // the payment. Every screen has to derive this rather than trust the field.
    assert.equal(effectiveStatus(paidFor(-1), NOW), "past_due");
  });

  test("a pause outranks expiry: paused time is credited, not owed", () => {
    const sub = paidFor(-10, { status: "paused", pausedAt: NOW.toISOString() });
    assert.equal(effectiveStatus(sub, NOW), "paused");
  });

  test("canceled stays canceled", () => {
    assert.equal(effectiveStatus(paidFor(5, { status: "canceled" }), NOW), "canceled");
  });
});

describe("nextPaidUntil", () => {
  test("renewing early stacks onto the time that is left", () => {
    const sub = paidFor(10);
    const expected = addDays(sub.paidUntil, CYCLE_DAYS);
    assert.equal(nextPaidUntil(sub, NOW), expected);
  });

  test("renewing after a lapse starts from today, not from the old date", () => {
    // The service was not delivered during the gap, so it is not owed
    // retroactively. Paying on the 20th for a month that died on the 1st buys
    // 30 days from the 20th.
    assert.equal(nextPaidUntil(paidFor(-19), NOW), addDays(NOW.toISOString(), CYCLE_DAYS));
  });

  test("a first payment buys one cycle from now", () => {
    assert.equal(nextPaidUntil(null, NOW), addDays(NOW.toISOString(), CYCLE_DAYS));
  });
});

describe("resumedPaidUntil", () => {
  test("credits the paused span back, to the millisecond", () => {
    const pausedAt = new Date(NOW.getTime() - 3 * 86_400_000).toISOString();
    const sub = paidFor(5, { status: "paused", pausedAt });
    // Three days paused, so three days are added to what was left.
    assert.equal(resumedPaidUntil(sub, NOW), addDays(sub.paidUntil, 3));
  });

  test("an unstamped pause credits nothing rather than guessing", () => {
    const sub = paidFor(5, { status: "paused" });
    assert.equal(resumedPaidUntil(sub, NOW), sub.paidUntil);
  });
});

describe("billingStateOf", () => {
  test("no subscription document at all is 'none'", () => {
    assert.equal(billingStateOf(undefined, { now: NOW }), "none");
  });

  test("comfortably paid up is 'active'", () => {
    assert.equal(billingStateOf(paidFor(20), { now: NOW }), "active");
  });

  test("inside the notice window is 'expiring'", () => {
    assert.equal(billingStateOf(paidFor(RENEWAL_NOTICE_DAYS - 1), { now: NOW }), "expiring");
  });

  test("the notice boundary itself counts as expiring, not active", () => {
    // An off-by-one here silently drops a client out of the reminder window,
    // and manual renewal means the reminder is the only thing preventing a
    // lapse nobody notices.
    assert.equal(billingStateOf(paidFor(RENEWAL_NOTICE_DAYS), { now: NOW }), "expiring");
  });

  test("lapsed is 'past_due'", () => {
    assert.equal(billingStateOf(paidFor(-1), { now: NOW }), "past_due");
  });

  test("canceled is chased like past_due, since the money did stop", () => {
    assert.equal(billingStateOf(paidFor(5, { status: "canceled" }), { now: NOW }), "past_due");
  });

  test("paused is its own state and never appears overdue", () => {
    const sub = paidFor(-10, { status: "paused", pausedAt: NOW.toISOString() });
    assert.equal(billingStateOf(sub, { now: NOW }), "paused");
  });

  test("the configured notice window wins over the compiled-in one", () => {
    // The founders widen the warning from /admin/settings. A client with 8
    // days left is comfortable under the shipped 5 and needs chasing under 10.
    const sub = paidFor(8);
    assert.equal(billingStateOf(sub, { now: NOW }), "active");
    assert.equal(
      billingStateOf(sub, { now: NOW, noticeDays: 10 }),
      "expiring",
    );
  });
});

describe("isCollectable", () => {
  test("lapsed clients are chased", () => {
    assert.equal(isCollectable("past_due", true), true);
  });

  test("expiring clients are chased", () => {
    assert.equal(isCollectable("expiring", true), true);
  });

  test("🚨 a waitlister is NEVER in the money queue", () => {
    // No subscription and a building that has not opened: this is someone
    // waiting for enough neighbours to join. Billing them is the one mistake
    // the whole waitlist model exists to prevent.
    assert.equal(isCollectable("none", false), false);
  });

  test("no subscription in an OPEN building is money on the table", () => {
    assert.equal(isCollectable("none", true), true);
  });

  test("paused and active owe nothing today", () => {
    assert.equal(isCollectable("paused", true), false);
    assert.equal(isCollectable("active", true), false);
  });
});

describe("state ordering", () => {
  test("the worst state sorts first, so the queue opens on the money", () => {
    const sorted = [...BILLING_ORDER].sort(
      (a, b) => BILLING_STATE[a].priority - BILLING_STATE[b].priority,
    );
    assert.deepEqual(sorted, BILLING_ORDER);
    assert.equal(BILLING_ORDER[0], "past_due");
  });

  test("every state has a Georgian label", () => {
    for (const state of BILLING_ORDER) {
      assert.ok(BILLING_STATE[state].label.length > 0, state);
    }
  });
});

describe("planLabel", () => {
  test("both stored ids for the one plan read as the same Georgian name", () => {
    // The seed wrote `daily`, the API wrote `basic`, and the panel printed a
    // raw "basic" against everyone who subscribed through the app.
    assert.equal(planLabel("daily"), planLabel("basic"));
    assert.equal(planLabel("daily"), "ყოველდღიური სერვისი");
  });

  test("an unknown id prints as itself rather than disappearing", () => {
    assert.equal(planLabel("weekly-5"), "weekly-5");
  });
});
