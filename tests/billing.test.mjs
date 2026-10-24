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
  applyPayment,
  CYCLE_DAYS,
  daysLeft,
  effectiveStatus,
  isPaidUp,
  isVisitDue,
  nextPaidUntil,
  paidUntilFromStart,
  PAYMENT_CLEARS,
  PLAN_ID,
  planLabel,
  resumedPaidUntil,
  RENEWAL_NOTICE_DAYS,
  serviceStartsOn,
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

  // 🚪 Reversed on 2026-10-22 (Codex review, F-03). This used to assert the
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

describe("serviceStartsOn", () => {
  // 🗓 The founders' rule of 2026-09-06: activate today, the client is told the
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
    // Five days left when they paused three days ago: eight are owed, and
    // the new month goes on the end of those eight. Codex review F-02: this
    // used to drop the three paused days on the floor.
    const current = paidFor(5, { status: "paused", pausedAt: daysAgo(3) });
    const { next, startedOn } = applyPayment(current, NOW, CLIENT);
    assert.equal(next.paidUntil, addDays(addDays(current.paidUntil, 3), CYCLE_DAYS));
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
