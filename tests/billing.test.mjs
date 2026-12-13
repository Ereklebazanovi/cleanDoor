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
  applyCredit,
  applyPayment,
  CREDIT_MAX_DAYS,
  isCreditDays,
  isCreditReason,
  restoreWithCredits,
  CYCLE_DAYS,
  daysLeft,
  effectiveStatus,
  isPaidUp,
  isVisitDue,
  nextPaidUntil,
  paidUntilFromStart,
  PAYMENT_CLEARS,
  pausedAfterRouteBuild,
  PLAN_ID,
  planLabel,
  resumedPaidUntil,
  RENEWAL_NOTICE_DAYS,
  routeBuildAt,
  serviceStartsOn,
  addServiceDays,
  countServiceDays,
  isServiceDay,
  previousServiceDay,
  serviceDayOnOrAfter,
} from "@/lib/billing.ts";
import {
  formatGeorgianDayKey,
  formatGeorgianDayKeyFrom,
  tbilisiDayKey,
} from "@/lib/date.ts";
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

describe("routeBuildAt / pausedAfterRouteBuild (the 08:00 boundary)", () => {
  // 08:00 Tbilisi on 2026-12-07 is 04:00 UTC.
  const BUILD = Date.parse("2026-12-07T04:00:00.000Z");

  test("is 08:00 Tbilisi of the Tbilisi day, at every hour of that day", () => {
    assert.equal(routeBuildAt(new Date("2026-12-07T04:00:00.000Z")), BUILD);
    assert.equal(routeBuildAt(new Date("2026-12-07T19:59:59.000Z")), BUILD);
    // 00:30 Tbilisi on the 7th: UTC still says the 6th, the route is the 7th's.
    assert.equal(routeBuildAt(new Date("2026-12-06T20:30:00.000Z")), BUILD);
  });

  test("a pause at 07:59 is before the build, at 08:01 after it", () => {
    const at = (iso) => pausedAfterRouteBuild({ status: "paused", pausedAt: iso });
    assert.equal(at("2026-12-07T03:59:00.000Z"), false);
    assert.equal(at("2026-12-07T04:00:00.000Z"), false);
    assert.equal(at("2026-12-07T04:01:00.000Z"), true);
    assert.equal(pausedAfterRouteBuild({ status: "paused" }), false);
  });
});

describe("🗓 the rest day: Monday to Saturday, Sunday off", () => {
  // 2026-08-15 is a Saturday, the 16th a Sunday, the 17th a Monday.
  const run = (day) => new Date(`${day}T04:00:00.000Z`); // 08:00 in Tbilisi

  test("Sunday is the only day without visits", () => {
    assert.equal(isServiceDay("2026-08-16"), false);
    for (const d of ["2026-08-10", "2026-08-11", "2026-08-12", "2026-08-13", "2026-08-14", "2026-08-15"]) {
      assert.equal(isServiceDay(d), true, d);
    }
  });

  test("no visit is due on a Sunday, even to a client paid far ahead", () => {
    const sub = { status: "active", paidUntil: "2026-12-31T20:00:00.000Z", startsOn: "2026-08-01" };
    assert.equal(isVisitDue(sub, "2026-08-15", run("2026-08-15")), true, "Saturday");
    assert.equal(isVisitDue(sub, "2026-08-16", run("2026-08-16")), false, "Sunday");
    assert.equal(isVisitDue(sub, "2026-08-17", run("2026-08-17")), true, "Monday");
  });

  test("paid on a Saturday, the service starts on Monday, not Sunday", () => {
    assert.equal(serviceStartsOn(new Date("2026-08-15T10:00:00.000Z")), "2026-08-17");
    // Late on a Saturday in Tbilisi (Sunday has begun at 00:30): still Monday.
    assert.equal(serviceStartsOn(new Date("2026-08-15T20:30:00.000Z")), "2026-08-17");
    // Paid on a Sunday: Monday, the very next day.
    assert.equal(serviceStartsOn(new Date("2026-08-16T10:00:00.000Z")), "2026-08-17");
    // Any other day: tomorrow, as before.
    assert.equal(serviceStartsOn(new Date("2026-08-12T10:00:00.000Z")), "2026-08-13");
  });

  test("the helpers: next and previous service day, counting", () => {
    assert.equal(serviceDayOnOrAfter("2026-08-16"), "2026-08-17");
    assert.equal(serviceDayOnOrAfter("2026-08-15"), "2026-08-15");
    assert.equal(previousServiceDay("2026-08-17"), "2026-08-15", "Monday looks back to Saturday");
    assert.equal(previousServiceDay("2026-08-13"), "2026-08-12");
    assert.equal(countServiceDays("2026-08-10", "2026-08-17"), 6, "a whole week holds six");
    assert.equal(countServiceDays("2026-08-16", "2026-08-17"), 0, "Sunday alone holds none");
    assert.equal(countServiceDays("2026-08-17", "2026-08-17"), 0);
  });

  test("addServiceDays: from midnight, from mid-afternoon, and across a Sunday", () => {
    const satMidnight = "2026-08-14T20:00:00.000Z"; // Saturday 00:00 Tbilisi
    assert.equal(addServiceDays(satMidnight, 1), "2026-08-15T20:00:00.000Z", "Saturday");
    assert.equal(addServiceDays(satMidnight, 2), "2026-08-17T20:00:00.000Z", "Saturday + Monday");
    // Sunday 16:00: Sunday is behind it already, so one day means Monday.
    assert.equal(addServiceDays("2026-08-16T12:00:00.000Z", 1), "2026-08-17T12:00:00.000Z");
    // Saturday 16:00 pays Saturday; one more day skips Sunday to Monday.
    assert.equal(addServiceDays("2026-08-15T12:00:00.000Z", 1), "2026-08-17T12:00:00.000Z");
    assert.equal(addServiceDays(satMidnight, 0), satMidnight);
  });

  test("a credited day always buys a visit: one day after a Saturday is Monday's", () => {
    // Month ends after Saturday (paidUntil Sunday 00:00), one missed visit.
    const sub = { status: "active", paidUntil: "2026-08-15T20:00:00.000Z", startsOn: "2026-07-17" };
    const now = new Date("2026-08-14T10:00:00.000Z");
    const r = applyCredit(sub, 1, now);
    assert.equal(isVisitDue(r.next, "2026-08-17", run("2026-08-17")), true, "Monday is repaid");
    assert.equal(isVisitDue(r.next, "2026-08-18", run("2026-08-18")), false, "and only Monday");
  });
});

describe("resumedPaidUntil", () => {
  test("credits whole skipped service days instead of raw milliseconds", () => {
    const pausedAt = new Date(NOW.getTime() - 3 * 86_400_000).toISOString();
    const sub = paidFor(5, { status: "paused", pausedAt });
    // Paused Saturday afternoon, back on Tuesday: Monday's and Tuesday's
    // routes were missed. Sunday had no visit to miss, so two days come back,
    // and they land on Monday and Tuesday after paidUntil (a Sunday).
    assert.equal(resumedPaidUntil(sub, NOW), addDays(sub.paidUntil, 2));
  });

  test("🗓 Sunday is never credited and never handed back", () => {
    // Paused Saturday 11:00 (after the route), back Sunday 23:00: Sunday is
    // the rest day, nothing was missed.
    const sub = paidFor(5, { status: "paused", pausedAt: "2026-08-08T07:00:00.000Z" });
    assert.equal(resumedPaidUntil(sub, new Date("2026-08-09T19:00:00.000Z")), sub.paidUntil);
    // A month ending at Saturday midnight-to-be (paidUntil Sunday 00:00), one
    // day missed: the day given back is Monday, not the Sunday in between.
    const sat = {
      status: "paused",
      paidUntil: "2026-08-15T20:00:00.000Z", // Sunday the 16th, 00:00 Tbilisi
      pausedAt: "2026-08-11T03:00:00.000Z", // Tuesday 07:00, before the route
    };
    assert.equal(resumedPaidUntil(sat, new Date("2026-08-11T19:00:00.000Z")), "2026-08-17T20:00:00.000Z");
  });

  test("pause 11:00 and resume 23:00 the same day → +0 days (no 08:00 route missed)", () => {
    // 11:00 Tbilisi is 07:00 UTC; 23:00 Tbilisi is 19:00 UTC on the same day.
    const pausedAt = "2026-08-11T07:00:00.000Z";
    const resumeAt = new Date("2026-08-11T19:00:00.000Z");
    const sub = paidFor(5, { status: "paused", pausedAt });
    assert.equal(resumedPaidUntil(sub, resumeAt), sub.paidUntil);
  });

  test("pause 07:00 and resume 23:00 the same day → +1 day (today's 08:00 route skipped)", () => {
    // 07:00 Tbilisi is 03:00 UTC, an hour before the 08:00 Tbilisi route build.
    const pausedAt = "2026-08-11T03:00:00.000Z";
    const resumeAt = new Date("2026-08-11T19:00:00.000Z");
    const sub = paidFor(5, { status: "paused", pausedAt });
    assert.equal(resumedPaidUntil(sub, resumeAt), addDays(sub.paidUntil, 1));
  });

  test("pause 11:00 and resume 10:00 three days later → +3 days", () => {
    // Paused 2026-08-11 at 11:00 Tbilisi (after 08:00); resumed 2026-08-14 at
    // 10:00 Tbilisi. Skipped service days: 12th, 13th, 14th (restarts 15th).
    const pausedAt = "2026-08-11T07:00:00.000Z";
    const resumeAt = new Date("2026-08-14T06:00:00.000Z");
    const sub = paidFor(5, { status: "paused", pausedAt });
    assert.equal(resumedPaidUntil(sub, resumeAt), addDays(sub.paidUntil, 3));
  });

  test("the result stays on Tbilisi midnight when paidUntil was on Tbilisi midnight", () => {
    const midnightPaidUntil = paidUntilFromStart("2026-08-12");
    const sub = {
      ...paidFor(0),
      status: "paused",
      paidUntil: midnightPaidUntil,
      pausedAt: "2026-08-11T07:23:45.123Z",
    };
    const resumed = resumedPaidUntil(sub, new Date("2026-08-14T06:19:02.987Z"));
    assert.ok(resumed.endsWith("T20:00:00.000Z"), resumed);
    // Three visits missed (12th to 14th) come back as Friday the 11th,
    // Saturday the 12th and Monday the 14th of September: Sunday the 13th is
    // passed over, so the date moves four calendar days.
    assert.equal(resumed, addDays(midnightPaidUntil, 4));
  });

  test("pausing again before 08:00 does not credit the same day twice", () => {
    // 07:00 pause, 07:10 resume: today is skipped (service restarts tomorrow,
    // so startsOn moves to the 12th). A second 07:20 to 07:30 round on the
    // same morning must find nothing left to credit.
    const sub = paidFor(5, { status: "paused", pausedAt: "2026-08-11T03:00:00.000Z" });
    const first = resumedPaidUntil(sub, new Date("2026-08-11T03:10:00.000Z"));
    assert.equal(first, addDays(sub.paidUntil, 1));
    const again = {
      ...sub,
      paidUntil: first,
      startsOn: "2026-08-12",
      pausedAt: "2026-08-11T03:20:00.000Z",
    };
    assert.equal(resumedPaidUntil(again, new Date("2026-08-11T03:30:00.000Z")), first);
  });

  test("a client whose service has not started yet is credited from startsOn", () => {
    // Paid at 06:00 (visits from the 12th), paused at 07:00, back at 23:00 on
    // the 13th: the 11th was never a service day, the 12th and 13th were.
    const sub = paidFor(30, {
      status: "paused",
      startsOn: "2026-08-12",
      pausedAt: "2026-08-11T03:00:00.000Z",
    });
    assert.equal(
      resumedPaidUntil(sub, new Date("2026-08-11T19:00:00.000Z")),
      sub.paidUntil,
    );
    assert.equal(
      resumedPaidUntil(sub, new Date("2026-08-13T19:00:00.000Z")),
      addDays(sub.paidUntil, 2),
    );
  });

  test("resume long after the month lapsed still credits only the skipped days", () => {
    // Lapsed 20 days before NOW, paused 3 days before NOW: only the 3 skipped
    // days are added to paidUntil, leaving it in the past rather than rebasing.
    const pausedAt = new Date(NOW.getTime() - 3 * 86_400_000).toISOString();
    const sub = paidFor(-20, { status: "paused", pausedAt });
    // Monday and Tuesday missed (Sunday is the rest day): two days.
    assert.equal(resumedPaidUntil(sub, NOW), addDays(sub.paidUntil, 2));
    assert.equal(isPaidUp({ ...sub, paidUntil: resumedPaidUntil(sub, NOW) }, NOW), false);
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

  // 🚪 Reversed on 2026-10-22 (review, F-03). This used to assert the
  // opposite - "chased like past_due, since the money did stop" - which
  // contradicted the cancellation design itself: the daily run closes a leaver
  // as `canceled` precisely so they do NOT land in the chase-for-money list,
  // and the catalogue refuses to text them about renewing. The admin screen
  // was the one place still treating them as a debt.
  test("canceled is its own state, never a debt", () => {
    assert.equal(billingStateOf(paidFor(5, { status: "canceled" }), { now: NOW }), "canceled");
    assert.equal(isCollectable("canceled", true), false);
  });

  test("a leaver whose month ran out before the 08:00 run is already 'canceled'", () => {
    const sub = paidFor(-1, { cancelAtPeriodEnd: true });
    assert.equal(billingStateOf(sub, { now: NOW }), "canceled");
  });

  test("a leaver still inside the paid month is still paid", () => {
    const sub = paidFor(20, { cancelAtPeriodEnd: true });
    assert.equal(billingStateOf(sub, { now: NOW }), "active");
  });

  test("paused is its own state and never appears overdue", () => {
    const sub = paidFor(-10, { status: "paused", pausedAt: NOW.toISOString() });
    assert.equal(billingStateOf(sub, { now: NOW }), "paused");
  });

  test("the configured notice window wins over the compiled-in one", () => {
    // An admin widens the warning from /admin/settings. A client with 8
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
    assert.equal(planLabel("daily"), "სააბონენტო სერვისი");
  });

  test("an unknown id prints as itself rather than disappearing", () => {
    assert.equal(planLabel("weekly-5"), "weekly-5");
  });
});

describe("serviceStartsOn", () => {
  // 🗓 The business rule of 2026-09-06: activate today, the client is told the
  // service begins tomorrow. Every case below is a clock that used to be able
  // to make that sentence false.

  test("an afternoon activation starts the next day", () => {
    // 12:00 UTC is 16:00 in Tbilisi: the round was walked hours ago.
    assert.equal(serviceStartsOn(NOW), "2026-08-12");
  });

  test("an activation before the 08:00 run still starts the next day", () => {
    // 03:00 UTC is 07:00 Tbilisi, an hour before the day is built. This is the
    // case the rule exists for: without it the generator would put them on
    // TODAY's route, hours after they were told we come tomorrow.
    assert.equal(serviceStartsOn(new Date("2026-08-11T03:00:00.000Z")), "2026-08-12");
  });

  test("late evening in Tbilisi is still the same Tbilisi day", () => {
    // 19:00 UTC is 23:00 Tbilisi. Same date in both clocks, so nothing subtle.
    assert.equal(serviceStartsOn(new Date("2026-08-11T19:00:00.000Z")), "2026-08-12");
  });

  test("after midnight in Tbilisi the day has already turned", () => {
    // 21:00 UTC on the 11th is 01:00 on the 12th in Tbilisi. The client's
    // clock says the 12th, so their service starts on the 13th. Reading UTC
    // here would promise the 12th and then not turn up.
    assert.equal(serviceStartsOn(new Date("2026-08-11T21:00:00.000Z")), "2026-08-13");
  });

  test("crosses a month boundary", () => {
    assert.equal(serviceStartsOn(new Date("2026-08-31T12:00:00.000Z")), "2026-09-01");
  });
});

describe("paidUntilFromStart", () => {
  // The client pays for thirty days of service, so the month is counted from
  // the day the service starts. Counting from the click instead costs them a
  // visit whenever the click lands before 08:00.

  test("thirty days from the start, at midnight Tbilisi", () => {
    // 2026-08-12 + 30 days = 2026-09-11, and midnight in Tbilisi is 20:00 UTC
    // on the day before.
    assert.equal(paidUntilFromStart("2026-08-12"), "2026-09-10T20:00:00.000Z");
  });

  test("the client gets exactly CYCLE_DAYS visits", () => {
    // The daily run asks isPaidUp at 08:00 Tbilisi (04:00 UTC). Count the days
    // it would say yes on, starting from the first day of service.
    const startsOn = "2026-08-12";
    const sub = { ...paidFor(0), paidUntil: paidUntilFromStart(startsOn) };
    let visits = 0;
    for (let i = 0; i < 40; i++) {
      const run = new Date(`2026-08-12T04:00:00.000Z`);
      run.setUTCDate(run.getUTCDate() + i);
      if (isPaidUp(sub, run)) visits++;
    }
    assert.equal(visits, CYCLE_DAYS);
  });

  test("an activation before 08:00 gets the same thirty visits", () => {
    // The regression this function exists for. Counting thirty days from a
    // 07:00 click ends the month at 07:00 on its last day, one hour before the
    // run that would have scheduled the thirtieth visit.
    const startsOn = serviceStartsOn(new Date("2026-08-11T03:00:00.000Z"));
    const sub = { ...paidFor(0), paidUntil: paidUntilFromStart(startsOn) };
    let visits = 0;
    for (let i = 0; i < 40; i++) {
      const run = new Date("2026-08-12T04:00:00.000Z");
      run.setUTCDate(run.getUTCDate() + i);
      if (isPaidUp(sub, run)) visits++;
    }
    assert.equal(visits, CYCLE_DAYS);
  });

  test("a renewal on top of it stays on midnight", () => {
    // Once the first month is anchored, nextPaidUntil extends from that value,
    // so the ledger never drifts back to the hour somebody pressed a button.
    const first = paidUntilFromStart("2026-08-12");
    const second = nextPaidUntil({ ...paidFor(0), paidUntil: first }, NOW);
    assert.ok(second.endsWith("T20:00:00.000Z"), second);
  });
});

describe("day keys", () => {
  // A day key is a calendar day and must never be read against a clock: the
  // same promise has to print as one day on a phone in Tbilisi and on a server
  // in Virginia.

  test("tbilisiDayKey reads the Tbilisi calendar, not the server's", () => {
    assert.equal(tbilisiDayKey(new Date("2026-08-11T21:00:00.000Z")), "2026-08-12");
    assert.equal(tbilisiDayKey(new Date("2026-08-11T19:59:00.000Z")), "2026-08-11");
  });

  test("the Georgian date comes from the key itself", () => {
    assert.equal(formatGeorgianDayKey("2026-09-07"), "7 სექტემბერი");
    assert.equal(formatGeorgianDayKeyFrom("2026-09-07"), "7 სექტემბრიდან");
  });

  test("every month has an ablative form", () => {
    for (let m = 1; m <= 12; m++) {
      const key = `2026-${String(m).padStart(2, "0")}-01`;
      const text = formatGeorgianDayKeyFrom(key);
      assert.ok(text.endsWith("დან"), text);
      assert.ok(!text.includes("undefined"), text);
    }
  });
});

describe("applyPayment", () => {
  // 💳 One paid month, whoever records it. The admin's button and the card
  // processor's callback both land here, so every rule below holds for both.
  // NOW is 16:00 in Tbilisi on 2026-08-11, so "tomorrow" is the 12th.
  const TOMORROW = "2026-08-12";
  const CLIENT = { by: "client-uid", via: "mock" };
  const ADMIN = { by: "admin-uid", via: "admin" };
  const CARD = { by: "client-uid", via: "card", ref: "cd_mh3x9k2a_1f2e3d4c5b6a" };
  const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

  test("a first payment starts tomorrow and runs thirty days from then", () => {
    const { next, startedOn } = applyPayment(null, NOW, CLIENT);
    assert.equal(startedOn, TOMORROW);
    assert.equal(next.startsOn, TOMORROW);
    assert.equal(next.paidUntil, paidUntilFromStart(TOMORROW));
    assert.equal(next.status, "active");
    assert.equal(next.paidMonths, 1);
    assert.equal(next.planId, PLAN_ID);
    assert.equal(next.lastPaymentAt, NOW.toISOString());
  });

  test("renewing early stacks on the days left and restarts nothing", () => {
    const current = paidFor(10, { startsOn: "2026-07-01", paidMonths: 3 });
    const { next, startedOn } = applyPayment(current, NOW, CLIENT);
    assert.equal(next.paidUntil, addDays(current.paidUntil, CYCLE_DAYS));
    // No start to announce, and the start the client already had is kept.
    assert.equal(startedOn, undefined);
    assert.equal(next.startsOn, "2026-07-01");
    assert.equal(next.paidMonths, 4);
  });

  test("a legacy renewal with no start date does not acquire one", () => {
    // Firestore rejects an explicit undefined, so the key must be ABSENT.
    const { next } = applyPayment(paidFor(10), NOW, CLIENT);
    assert.equal("startsOn" in next, false);
  });

  test("paying after a lapse starts tomorrow, not from the old date", () => {
    const { next, startedOn } = applyPayment(paidFor(-4), NOW, CLIENT);
    assert.equal(startedOn, TOMORROW);
    assert.equal(next.paidUntil, paidUntilFromStart(TOMORROW));
  });

  test("⏸ paying while paused credits the pause FIRST, then adds the month", () => {
    // Paused three days ago (Saturday afternoon): Monday's and Tuesday's
    // visits were missed, Sunday had none. Those two are credited first, and
    // the new month goes on the end of them. Review F-02: this used to drop
    // the paused days on the floor.
    const current = paidFor(5, { status: "paused", pausedAt: daysAgo(3) });
    const { next, startedOn } = applyPayment(current, NOW, CLIENT);
    assert.equal(next.paidUntil, addDays(addDays(current.paidUntil, 2), CYCLE_DAYS));
    assert.equal(next.status, "active");
    // Nobody has been visiting a paused door, so the visits restart tomorrow.
    assert.equal(startedOn, TOMORROW);
  });

  test("a pause whose credit still lands in the past buys a fresh month", () => {
    // Lapsed ten days ago, paused two days ago: credit leaves them eight days
    // short, so nothing is owed and the month counts from tomorrow.
    const current = paidFor(-10, { status: "paused", pausedAt: daysAgo(2) });
    const { next } = applyPayment(current, NOW, CLIENT);
    assert.equal(next.paidUntil, paidUntilFromStart(TOMORROW));
  });

  test("an admin's payment is stamped with who granted it, a client's is not", () => {
    assert.equal(applyPayment(paidFor(3), NOW, ADMIN).next.lastPaymentBy, "admin-uid");
    assert.equal("lastPaymentBy" in applyPayment(paidFor(3), NOW, CLIENT).next, false);
  });

  test("the stored ids carry over, and a first payment is a mock until a card exists", () => {
    const legacy = paidFor(3, { planId: "basic", tbcRecurringId: "seed_mock" });
    const { next } = applyPayment(legacy, NOW, CLIENT);
    assert.equal(next.planId, "basic");
    assert.equal(next.tbcRecurringId, "seed_mock");
    assert.equal(applyPayment(null, NOW, CLIENT).next.tbcRecurringId, "mock");
    // A card month stores no card: nothing to name, and "mock" would be false.
    assert.equal(applyPayment(null, NOW, CARD).next.tbcRecurringId, "");
  });

  test("⏪ the undo record is the old document verbatim, minus its own undo record", () => {
    const older = { existed: false, doc: null, at: daysAgo(30), by: "x" };
    const current = paidFor(3, { previousBilling: older, renewalNoticeFor: "z" });
    const { previousBilling } = applyPayment(current, NOW, ADMIN);
    assert.equal(previousBilling.existed, true);
    assert.equal(previousBilling.at, NOW.toISOString());
    assert.equal(previousBilling.by, "admin-uid");
    const rest = { ...current };
    delete rest.previousBilling;
    assert.deepEqual(previousBilling.doc, rest);
    // ...and the caller's object is untouched.
    assert.equal(current.previousBilling, older);
  });

  test("a first payment's undo record says there was nothing before it", () => {
    const { previousBilling } = applyPayment(null, NOW, CLIENT);
    assert.equal(previousBilling.existed, false);
    assert.equal(previousBilling.doc, null);
  });

  test("a payment lifts the pause, spends the notice and withdraws the cancellation", () => {
    assert.deepEqual([...PAYMENT_CLEARS].sort(), [
      "cancelAtPeriodEnd",
      "pausedAt",
      "renewalNoticeFor",
    ]);
    const current = paidFor(5, {
      status: "paused",
      pausedAt: daysAgo(1),
      renewalNoticeFor: "2026-08-16",
      cancelAtPeriodEnd: true,
    });
    const { next, remove } = applyPayment(current, NOW, CLIENT);
    for (const field of PAYMENT_CLEARS) {
      assert.equal(field in next, false, field);
      assert.ok(remove.includes(field), field);
    }
  });

  test("every payment says how it arrived", () => {
    assert.equal(applyPayment(null, NOW, ADMIN).next.lastPaymentVia, "admin");
    assert.equal(applyPayment(null, NOW, CLIENT).next.lastPaymentVia, "mock");
    assert.equal(applyPayment(null, NOW, CARD).next.lastPaymentVia, "card");
  });

  test("💳 a card payment names its order and clears the last admin's stamp", () => {
    // An admin recorded last month; the client paid this one by card. Leaving
    // `lastPaymentBy` behind credited the admin with money the bank took.
    const current = paidFor(3, { lastPaymentBy: "admin-uid", lastPaymentVia: "admin" });
    const { next, remove } = applyPayment(current, NOW, CARD);
    assert.equal(next.lastPaymentRef, CARD.ref);
    assert.equal("lastPaymentBy" in next, false);
    assert.ok(remove.includes("lastPaymentBy"));
    assert.equal(remove.includes("lastPaymentRef"), false);
  });

  test("an admin payment after a card payment drops the card's order reference", () => {
    const current = paidFor(3, { lastPaymentRef: "cd_old_000000000000", lastPaymentVia: "card" });
    const { next, remove } = applyPayment(current, NOW, ADMIN);
    assert.equal(next.lastPaymentBy, "admin-uid");
    assert.equal("lastPaymentRef" in next, false);
    assert.ok(remove.includes("lastPaymentRef"));
    assert.equal(remove.includes("lastPaymentBy"), false);
  });

  test("nothing is both written and removed", () => {
    for (const how of [CLIENT, ADMIN, CARD]) {
      const { next, remove } = applyPayment(paidFor(3), NOW, how);
      for (const field of remove) assert.equal(field in next, false, `${how.via}: ${field}`);
    }
  });
});

describe("isVisitDue", () => {
  // 🚚 One rule for "on the route", shared by the daily run and the courier's
  // look at tomorrow. NOW is 2026-08-11 12:00 UTC.
  const TODAY = "2026-08-11";
  const TOMORROW = "2026-08-12";

  test("an active, paid subscription is owed today's visit", () => {
    assert.equal(isVisitDue(paidFor(10), TODAY, NOW), true);
  });

  test("not before the start date the client was told", () => {
    const sub = paidFor(30, { startsOn: TOMORROW });
    assert.equal(isVisitDue(sub, TODAY, NOW), false);
    assert.equal(isVisitDue(sub, TOMORROW, NOW), true);
  });

  test("a legacy subscription with no start date started long ago", () => {
    assert.equal(isVisitDue(paidFor(10), TODAY, NOW), true);
  });

  test("paused, canceled and lapsed are owed nothing", () => {
    assert.equal(isVisitDue(paidFor(10, { status: "paused" }), TODAY, NOW), false);
    assert.equal(isVisitDue(paidFor(10, { status: "canceled" }), TODAY, NOW), false);
    assert.equal(isVisitDue(paidFor(-1), TODAY, NOW), false);
  });

  test("judged at the moment the day is built: a month ending tonight is not owed tomorrow", () => {
    // paidUntil runs out at 20:00 UTC today; tomorrow's round is built at
    // 04:00 UTC tomorrow, after it.
    const sub = { ...paidFor(0), paidUntil: "2026-08-11T20:00:00.000Z" };
    assert.equal(isVisitDue(sub, TODAY, NOW), true);
    assert.equal(isVisitDue(sub, TOMORROW, new Date("2026-08-12T04:00:00.000Z")), false);
  });
});

describe("applyCredit", () => {
  const DAY = 86_400_000;
  const ms = (iso) => new Date(iso).getTime();

  test("paid up: the days go on the end as service days, Sunday passed over", () => {
    // paidUntil is Friday 16:00, so Friday is paid. Three visits more:
    // Saturday, Monday, Tuesday. Sunday the 23rd is skipped: four days.
    const sub = paidFor(10);
    const r = applyCredit(sub, 3, NOW);
    assert.equal(r.ok, true);
    assert.equal(ms(r.next.paidUntil) - ms(sub.paidUntil), 4 * DAY);
    assert.equal(r.next.status, "active");
    assert.equal(r.startedOn, undefined, "nothing restarts");
  });

  test("🚨 a credit is not a payment: the payment undo and the ledger are untouched", () => {
    const previousBilling = { existed: true, doc: paidFor(-2), at: "2026-08-10T09:00:00.000Z", by: "admin-uid" };
    const sub = paidFor(10, {
      paidMonths: 4,
      lastPaymentAt: "2026-08-10T09:00:00.000Z",
      lastPaymentVia: "admin",
      lastPaymentBy: "admin-uid",
      previousBilling,
    });
    const { next } = applyCredit(sub, 5, NOW);
    assert.deepEqual(next.previousBilling, previousBilling);
    assert.equal(next.paidMonths, 4);
    assert.equal(next.lastPaymentAt, sub.lastPaymentAt);
    assert.equal(next.lastPaymentVia, "admin");
    assert.equal(next.lastPaymentBy, "admin-uid");
  });

  test("lapsed: back to active, visits from tomorrow, N days counted from that morning", () => {
    // NOW is 16:00 in Tbilisi, so tomorrow is the 12th.
    const r = applyCredit(paidFor(-4, { status: "past_due" }), 5, NOW);
    assert.equal(r.ok, true);
    assert.equal(r.next.status, "active");
    assert.equal(r.next.startsOn, "2026-08-12");
    assert.equal(r.startedOn, "2026-08-12");
    // Five visits: Wednesday the 12th to Saturday the 15th, then Monday the
    // 17th (Sunday the 16th is skipped). Ends Tbilisi midnight of the 18th.
    assert.equal(r.next.paidUntil, "2026-08-17T20:00:00.000Z");
  });

  test("lapsed and credited at 07:00: still exactly N visits, not one fewer", () => {
    // "now + 1 day" would end at 07:00 tomorrow, an hour before the 08:00 run
    // that builds tomorrow's visit, and repay nothing at all.
    const early = new Date("2026-08-11T03:00:00.000Z"); // 07:00 in Tbilisi
    const { next } = applyCredit(paidFor(-4), 1, early);
    const run = (day) => new Date(`${day}T04:00:00.000Z`); // 08:00 in Tbilisi
    assert.equal(isVisitDue(next, "2026-08-11", run("2026-08-11")), false, "not today");
    assert.equal(isVisitDue(next, "2026-08-12", run("2026-08-12")), true, "tomorrow");
    assert.equal(isVisitDue(next, "2026-08-13", run("2026-08-13")), false, "one day only");
  });

  test("a legacy document with no paidUntil restarts like a lapsed one", () => {
    const legacy = { status: "active", tbcRecurringId: "mock", planId: "daily", paidMonths: 1 };
    const r = applyCredit(legacy, 2, NOW);
    assert.equal(r.next.startsOn, "2026-08-12");
    assert.equal(r.next.paidUntil, "2026-08-13T20:00:00.000Z");
  });

  test("⏸ paused: added to the paused balance, still paused, and it arrives on resume", () => {
    const pausedAt = "2026-08-01T12:00:00.000Z";
    // Paused with 5 days owed, ten days ago: the stored date is already past.
    const sub = { ...paidFor(-5), status: "paused", pausedAt, paidUntil: "2026-08-06T12:00:00.000Z" };
    const r = applyCredit(sub, 3, NOW);
    assert.equal(r.next.status, "paused");
    assert.equal(r.next.pausedAt, pausedAt);
    assert.equal(r.startedOn, undefined);
    // Resumed now: 5 owed + 3 credited, none of the pause eaten.
    const resumed = resumedPaidUntil(r.next, NOW);
    assert.equal(ms(resumed) - NOW.getTime(), 8 * DAY);
  });

  test("⏸ paused after the month ran out: the credit is not swallowed by the lapse", () => {
    // Lapsed on the 1st, paused on the 5th: nothing owed at the pause.
    const sub = {
      ...paidFor(-10),
      status: "paused",
      paidUntil: "2026-08-01T12:00:00.000Z",
      pausedAt: "2026-08-05T12:00:00.000Z",
    };
    const { next } = applyCredit(sub, 3, NOW);
    // Adding to the stored date would land on the 4th, before the pause, and
    // resume would still find the client overdue.
    assert.equal(ms(resumedPaidUntil(next, NOW)) - NOW.getTime(), 3 * DAY);
  });

  test("refused: no subscription, a client who left, and anything but 1-30 whole days", () => {
    assert.deepEqual(applyCredit(null, 3, NOW), { ok: false, reason: "no_subscription" });
    assert.deepEqual(applyCredit(paidFor(-3, { status: "canceled" }), 3, NOW), {
      ok: false,
      reason: "canceled",
    });
    for (const days of [0, -1, 31, 1.5, "5", NaN, null, undefined]) {
      assert.deepEqual(applyCredit(paidFor(10), days, NOW), { ok: false, reason: "invalid_days" }, String(days));
    }
  });

  test("the limits and reasons the route checks", () => {
    assert.equal(CREDIT_MAX_DAYS, 30);
    assert.equal(isCreditDays(1), true);
    assert.equal(isCreditDays(30), true);
    assert.equal(isCreditDays(31), false);
    assert.equal(isCreditReason("missed_visit"), true);
    assert.equal(isCreditReason("other"), true);
    assert.equal(isCreditReason("refund"), false);
  });

  test("pure: the subscription passed in is not modified", () => {
    const sub = paidFor(10);
    const copy = structuredClone(sub);
    applyCredit(sub, 7, NOW);
    assert.deepEqual(sub, copy);
  });
});

describe("restoreWithCredits", () => {
  const DAY = 86_400_000;
  const ms = (iso) => new Date(iso).getTime();
  // The payment being reversed was recorded the day before NOW.
  const PAID_AT = "2026-08-10T12:00:00.000Z";
  const credit = (days, at) => ({ days, at, reason: "missed_visit", by: "admin-uid" });

  test("⏪ a day credited after the payment survives its reversal", () => {
    const before = paidFor(10);
    const r = restoreWithCredits(before, [credit(3, "2026-08-11T09:00:00.000Z")], PAID_AT, NOW);
    // Three visits after a Friday: Saturday, Monday, Tuesday (four days).
    assert.equal(ms(r.paidUntil) - ms(before.paidUntil), 4 * DAY);
    assert.equal(r.status, "active");
  });

  test("a credit from BEFORE the payment is already in the snapshot and is not added twice", () => {
    const before = paidFor(10);
    const r = restoreWithCredits(before, [credit(5, "2026-08-09T09:00:00.000Z")], PAID_AT, NOW);
    assert.equal(r.paidUntil, before.paidUntil);
  });

  test("several later credits add up, in any order they are listed", () => {
    const before = paidFor(10);
    const credits = [credit(2, "2026-08-11T09:00:00.000Z"), credit(1, "2026-08-10T15:00:00.000Z")];
    const r = restoreWithCredits(before, credits, PAID_AT, NOW);
    // 1 + 2 visits after a Friday: Saturday, then Monday and Tuesday.
    assert.equal(ms(r.paidUntil) - ms(before.paidUntil), 4 * DAY);
  });

  test("no credits: the snapshot exactly as it was", () => {
    const before = paidFor(10, { lastPaymentVia: "admin", paidMonths: 3 });
    assert.deepEqual(restoreWithCredits(before, [], PAID_AT, NOW), before);
  });

  test("restored to a month that had run out: the days are service from tomorrow", () => {
    // Adding three days to a date four days gone would buy nothing at all.
    const lapsed = paidFor(-4, { status: "past_due" });
    const r = restoreWithCredits(lapsed, [credit(3, "2026-08-11T09:00:00.000Z")], PAID_AT, NOW);
    assert.equal(r.status, "active");
    assert.equal(r.startsOn, "2026-08-12");
    assert.equal(r.paidUntil, "2026-08-14T20:00:00.000Z"); // the 12th, 13th and 14th
  });

  test("restored to a pause: the days join the paused balance", () => {
    const paused = { ...paidFor(5), status: "paused", pausedAt: "2026-08-09T12:00:00.000Z" };
    const r = restoreWithCredits(paused, [credit(2, "2026-08-11T09:00:00.000Z")], PAID_AT, NOW);
    assert.equal(r.status, "paused");
    assert.equal(ms(r.paidUntil) - ms(paused.paidUntil), 2 * DAY);
  });

  test("pure: neither the snapshot nor the log is modified", () => {
    const before = paidFor(10);
    const credits = [credit(3, "2026-08-11T09:00:00.000Z")];
    const copies = structuredClone({ before, credits });
    restoreWithCredits(before, credits, PAID_AT, NOW);
    assert.deepEqual({ before, credits }, copies);
  });
});
