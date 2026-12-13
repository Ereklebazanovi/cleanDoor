/**
 * Clean Door — billing arithmetic.
 *
 * Plan B, confirmed on 2026-07-19: the client prepays ONE month
 * at a time and renews by hand. There is no recurring mandate yet, so every
 * money question reduces to a single field on `subscriptions/{uid}`:
 *
 *   `paidUntil` — the instant the paid month runs out.
 *
 * Three rules follow from it, and they are the whole model:
 *   1. Money is never returned. A renewal only ever moves `paidUntil` forward.
 *   2. A pause costs the client nothing: the paused days are added back to
 *      `paidUntil` on resume, so time is credited instead of money.
 *   3. Service is owed only while `paidUntil` is in the future. Whoever plans a
 *      visit asks this file, not the stored `status`, which can be stale.
 *
 * Pure functions with no Firebase import, so the API routes and the client
 * screens share one definition of "paid up" instead of two that drift.
 */
import {
  formatGeorgianDayKey,
  tbilisiDayKey,
  tbilisiMidnightISO,
  type MonthCase,
} from "@/lib/date";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type {
  PaymentRefund,
  Subscription,
  SubscriptionCredit,
  SubscriptionStatus,
} from "@/types";

/**
 * One prepaid cycle. A fixed 30 days rather than a calendar month: the price is
 * quoted per month of daily visits, and a February that costs the same as a
 * March is a complaint waiting to happen.
 */
export const CYCLE_DAYS = 30;

/**
 * How early the client is warned that the month is running out, when nothing
 * has been stored.
 *
 * ⚠️ The FALLBACK only. The live value is configured at `/admin/settings` and
 * reached through `useSettings().renewalNoticeDays` on the screens, or read
 * from Firestore by the daily generator. This constant keeps the app behaving
 * as it shipped when the config document is absent.
 */
export const RENEWAL_NOTICE_DAYS = DEFAULT_SETTINGS.renewalNoticeDays;

/**
 * The monthly price, in GEL. 💳 THIS is what a card payment charges.
 *
 * The one place the amount is written: the card checkout derives its tetri
 * from it (`MONTHLY_PRICE_TETRI`), and the admin screens total money with it.
 * Since card payments it is no longer a mirror of the price but the price
 * itself, so changing it changes what the next client is charged.
 *
 * ⚠️ The customer-facing copy states it too (`/terms`, the landing FAQ). Change
 * them in the same breath, or the bank takes one amount while the page
 * promised another.
 *
 * 💰 60, decided on 2026-10-26: the amount given to Flitt
 * when applying, where the code had carried a provisional 70. The landing
 * still promises the first 100 subscribers a discount, and its size is the
 * business's call. One launch price for everyone is a change of this number;
 * a different price per client is not in scope.
 *
 * ⚠️ Totals on the admin screens are amounts AT THIS RATE, not what landed in
 * the bank: what each card payment actually took is on its `payments/{orderId}`
 * record. Screens that show money must say which of the two they mean.
 */
export const MONTHLY_PRICE_GEL = 60;

/**
 * The same price in tetri, which is the unit Flitt charges in: 7000 is shown
 * to the client as "70.00 GEL" (checked on the sandbox's payment page).
 * Rounded so a price like 59.9 cannot become 5989.999… tetri.
 */
export const MONTHLY_PRICE_TETRI = Math.round(MONTHLY_PRICE_GEL * 100);

/**
 * The only plan on sale: daily evening visits, one prepaid month at a time.
 *
 * Two ids exist in the database for it. The seed has always written `daily`,
 * while `/api/subscription` opened new subscriptions as `basic`, so the admin
 * panel (which translated only `daily`) printed a raw "basic" against every
 * client who had ever subscribed through the app. Both mean the same single
 * plan; new writes use `PLAN_ID` and the label understands the old value.
 */
export const PLAN_ID = "daily";

/** Georgian name of a stored `planId`. Unknown ids print as themselves. */
export function planLabel(planId: string): string {
  return planId === "daily" || planId === "basic"
    ? "სააბონენტო სერვისი"
    : planId;
}

const DAY_MS = 86_400_000;
const ROUTE_BUILD_HOUR_MS = 8 * 3600_000;

/**
 * 🚚 The moment the route of `now`'s Tbilisi day is built: 08:00 Tbilisi, in
 * milliseconds.
 *
 * One boundary, three readers that must agree on it: the pause credit below
 * (a pause from this moment on does not credit the day), the daily run (a
 * visit for a client who paused after this moment stays on the route, because
 * the day was not credited), and the run itself (nobody but the schedule may
 * build a day before this moment, see `/api/pickups/generate`).
 */
export function routeBuildAt(now: Date | string = new Date()): number {
  return (
    new Date(tbilisiMidnightISO(tbilisiDayKey(now))).getTime() +
    ROUTE_BUILD_HOUR_MS
  );
}

/**
 * Did this pause start after its day's route was built?
 *
 * Such a pause does not credit that day (see `resumedPaidUntil`), so the
 * visit already on the route for that day stays there: withdrawing it would
 * take away a day the client was charged for.
 */
export function pausedAfterRouteBuild(sub: Subscription): boolean {
  if (!sub.pausedAt) return false;
  return new Date(sub.pausedAt).getTime() > routeBuildAt(sub.pausedAt);
}

/**
 * 🗓 Sunday is the rest day: no visits. The service runs Monday to Saturday
 * (business decision, 2026-12-13).
 *
 * A month is still thirty CALENDAR days (`CYCLE_DAYS`), Sundays inside it;
 * what changes is which of those days carry a visit. Everything that hands
 * days BACK (a pause, an admin's credit) hands back visits, so it counts
 * service days and skips Sundays: a day of credit that landed on a Sunday
 * would repay nothing.
 */
export const REST_WEEKDAY = 0;

/** Is `dayKey` (`YYYY-MM-DD`) a day with visits? */
export function isServiceDay(dayKey: string): boolean {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== REST_WEEKDAY;
}

/** `dayKey` shifted by whole calendar days. */
function shiftDayKey(dayKey: string, days: number): string {
  return tbilisiDayKey(tbilisiMidnightISO(dayKey, days));
}

/** `dayKey` itself when it is a service day, else the next one. */
export function serviceDayOnOrAfter(dayKey: string): string {
  let key = dayKey;
  while (!isServiceDay(key)) key = shiftDayKey(key, 1);
  return key;
}

/** The last service day before `dayKey`: Saturday, seen from a Monday. */
export function previousServiceDay(dayKey: string): string {
  let key = shiftDayKey(dayKey, -1);
  while (!isServiceDay(key)) key = shiftDayKey(key, -1);
  return key;
}

/** Service days from `fromKey` up to, not including, `toKey`. 0 if none. */
export function countServiceDays(fromKey: string, toKey: string): number {
  let n = 0;
  for (let key = fromKey; key < toKey; key = shiftDayKey(key, 1)) {
    if (isServiceDay(key)) n++;
  }
  return n;
}

/**
 * An end date (`paidUntil`, exclusive) moved on by `n` SERVICE days: the
 * calendar runs on until `n` more days with visits fit inside, Sundays passed
 * over. Keeps the time of day, so a midnight stays a midnight.
 *
 * Counted from the first day whose 08:00 route `iso` does NOT already pay for
 * (a day is paid when `paidUntil` is later than its route build, see
 * `isVisitDue`). Midnight: that day itself. Sunday 16:00: Monday, since
 * Sunday is already behind it.
 */
export function addServiceDays(iso: string, n: number): string {
  if (n <= 0) return iso;
  const day = tbilisiDayKey(iso);
  const routeOfDay = new Date(tbilisiMidnightISO(day)).getTime() + ROUTE_BUILD_HOUR_MS;
  let key = new Date(iso).getTime() > routeOfDay ? shiftDayKey(day, 1) : day;
  let steps = 0;
  let added = 0;
  while (added < n) {
    if (isServiceDay(key)) added++;
    key = shiftDayKey(key, 1);
    steps++;
  }
  return addDays(iso, steps);
}

/** Shift an ISO instant by whole days (UTC-safe: pure millisecond math). */
export function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * DAY_MS).toISOString();
}

/** Shift an ISO instant by milliseconds (used to credit paused time). */
export function addMs(iso: string, ms: number): string {
  return new Date(new Date(iso).getTime() + ms).toISOString();
}

/**
 * Is the month still paid for?
 *
 * ⚠️ A subscription with no `paidUntil` at all is NOT paid up. Documents
 * created before this field existed were pre-TBC mocks that would otherwise
 * grant free service forever, which is the one failure mode billing may not
 * have. An admin sets a real date, or the client renews.
 */
export function isPaidUp(sub: Subscription, now: Date = new Date()): boolean {
  return !!sub.paidUntil && new Date(sub.paidUntil).getTime() > now.getTime();
}

/**
 * Whole days left in the paid month, rounded up so the last partial day still
 * counts as one. Negative once the month has lapsed; `null` when there is no
 * `paidUntil` to measure against.
 */
export function daysLeft(
  sub: Subscription,
  now: Date = new Date(),
): number | null {
  if (!sub.paidUntil) return null;
  return Math.ceil((new Date(sub.paidUntil).getTime() - now.getTime()) / DAY_MS);
}

/**
 * The status to show and act on.
 *
 * The stored `status` cannot express expiry on its own: nothing runs at the
 * moment a month ends, so an `active` document quietly outlives its payment.
 * The generator repairs those lazily on its next run; every screen derives the
 * truth here instead of waiting for that write.
 *
 * A pause outranks expiry: paused time is credited, so a paused client is never
 * shown as overdue.
 */
export function effectiveStatus(
  sub: Subscription,
  now: Date = new Date(),
): SubscriptionStatus {
  if (sub.status === "paused" || sub.status === "canceled") return sub.status;
  return isPaidUp(sub, now) ? "active" : "past_due";
}

/**
 * Where `paidUntil` lands after one more month is paid for.
 *
 * Renewing early stacks onto the remaining time (nothing is lost by paying
 * ahead); renewing after a lapse starts from today, because the service was not
 * delivered during the gap and is not owed retroactively.
 */
export function nextPaidUntil(
  sub: Subscription | null,
  now: Date = new Date(),
): string {
  const nowISO = now.toISOString();
  const base =
    sub?.paidUntil && new Date(sub.paidUntil).getTime() > now.getTime()
      ? sub.paidUntil
      : nowISO;
  return addDays(base, CYCLE_DAYS);
}

/**
 * The day the service starts for a subscription activated now: the next
 * SERVICE day in Tbilisi. Tomorrow, unless tomorrow is a Sunday.
 *
 * 🗓 The business rule, 2026-09-06: "activate today and the client is told the
 * service starts on the 7th". Not a softening of the promise but the earliest
 * one that can be kept. The courier's day is built at 08:00 and walked between
 * 10:00 and 12:00, so a payment recorded at two in the afternoon cannot
 * produce a visit that has already happened. Naming tomorrow is naming the
 * first day we can actually be there.
 *
 * It is also what makes the message survive TBC. When the bank's webhook
 * activates somebody at half past midnight, the same line gives them the
 * coming day rather than "tomorrow", which at 00:30 means almost nothing.
 */
export function serviceStartsOn(now: Date = new Date()): string {
  // The first SERVICE day after today: paid on a Saturday, it is Monday.
  return serviceDayOnOrAfter(tbilisiDayKey(now, 1));
}

/**
 * The `paidUntil` for a month that begins on `startsOn`.
 *
 * 💰 Thirty days counted from the START of the service, not from the moment
 * somebody pressed a button, and this is the line that keeps the promise
 * honest. Counting from the click costs the client a visit whenever the click
 * lands before 08:00: the paid month would end at 07:00 on its last day, an
 * hour before the run that would have scheduled the thirtieth visit.
 *
 * Anchored at midnight for the same reason. `paidUntil` used to carry the
 * hour of the click, so a month bought at 07:00 and a month bought at 23:00
 * expired on different days despite both being thirty days. Renewals extend
 * from this value, so the whole ledger stays on midnight after the first one.
 */
export function paidUntilFromStart(startsOn: string): string {
  return tbilisiMidnightISO(startsOn, CYCLE_DAYS);
}

/**
 * The `paidUntil` a resumed subscription deserves: one service day added back
 * for every service day skipped while paused (Sundays neither count as
 * skipped nor are handed back), preserving Tbilisi midnight.
 *
 * A service day D is skipped when its 08:00 Tbilisi route was built at or after
 * `pausedAt`, and service restarts on `serviceStartsOn(now)` (tomorrow), so the
 * skipped range runs from `firstSkipped` through `tbilisiDayKey(now)` inclusive.
 * Counting milliseconds instead shifted `paidUntil` off midnight and credited
 * hours on days whose morning visit had already happened.
 *
 * No day before `startsOn` is a service day, so none is skipped. Without this
 * floor, pausing and resuming before 08:00 over and over credited the same
 * day again on every round (each resume moves `startsOn` to tomorrow), and a
 * client who paid at 07:00 could pause at once and be credited for a day that
 * was never theirs to begin with.
 *
 * Falls back to `undefined` when there is no `paidUntil`, and to the stored
 * value if the pause was never stamped (a document paused before `pausedAt`
 * existed).
 */
export function resumedPaidUntil(
  sub: Subscription,
  now: Date = new Date(),
): string | undefined {
  if (!sub.paidUntil) return undefined;
  if (!sub.pausedAt) return sub.paidUntil;
  const pauseDay = tbilisiDayKey(sub.pausedAt);
  const firstAfterPause = pausedAfterRouteBuild(sub)
    ? tbilisiDayKey(sub.pausedAt, 1)
    : pauseDay;
  const firstSkipped =
    sub.startsOn && sub.startsOn > firstAfterPause ? sub.startsOn : firstAfterPause;
  // 🗓 Visits missed, not calendar days: from the first skipped day through
  // today. A Sunday inside the pause had no visit to miss, and the days are
  // given back as service days for the same reason.
  const skippedDays = countServiceDays(firstSkipped, tbilisiDayKey(now, 1));
  return skippedDays > 0 ? addServiceDays(sub.paidUntil, skippedDays) : sub.paidUntil;
}

/**
 * Is a visit owed to this subscription on `dayKey` (`YYYY-MM-DD`), judged at
 * `at`, the moment that day's route is built?
 *
 * 🚚 The one definition of "on the route": the daily generator builds the day
 * with it, and the courier's look at tomorrow counts with it, so the forecast
 * and the morning cannot disagree. Active, paid at the moment the day is
 * built, and not before the start date the client was told. Whether their
 * building is open is the caller's question: it needs a read this file must
 * not make.
 */
export function isVisitDue(
  sub: Subscription,
  dayKey: string,
  at: Date,
): boolean {
  return (
    isServiceDay(dayKey) &&
    sub.status === "active" &&
    isPaidUp(sub, at) &&
    !(sub.startsOn && sub.startsOn > dayKey)
  );
}

/**
 * Stored fields a payment takes away. Named rather than deleted here: this
 * file imports no Firebase, so the writer turns them into deletes.
 *
 * A fresh month means the previous "your month is ending" notice is spent, a
 * payment while paused lifts the pause, and paying again is the plainest
 * possible statement that the client is not leaving.
 */
export const PAYMENT_CLEARS = [
  "pausedAt",
  "renewalNoticeFor",
  "cancelAtPeriodEnd",
] as const;

/**
 * How a payment reached us. Stamped on the subscription as `lastPaymentVia`,
 * so "who granted this month" is answerable for every month.
 */
export type PaymentVia = "admin" | "card" | "mock";

/** Everything one paid month does to a subscription. */
export interface PaymentOutcome {
  /** The subscription afterwards, without its undo record. */
  next: Subscription;
  /** What the payment overwrote, verbatim, so it can be put back. */
  previousBilling: NonNullable<Subscription["previousBilling"]>;
  /**
   * Stored fields to delete: `PAYMENT_CLEARS`, plus whatever described the
   * PREVIOUS payment and does not describe this one. Without that, a card
   * payment after an admin-recorded month kept the admin's `lastPaymentBy`,
   * and the panel credited a person with a month the bank had taken.
   */
  remove: readonly (keyof Subscription)[];
  /**
   * The day THIS payment starts the visits on, when it starts them at all.
   *
   * Deliberately not `next.startsOn`: that field carries the date even for a
   * renewal that changed nothing, and the message must only mention a start
   * when there is one.
   */
  startedOn?: string;
}

/**
 * One paid month, applied to whatever the subscription is now.
 *
 * 💳 The single definition of what a payment buys, whoever records it: an
 * admin confirming a transfer in `/api/subscription` today, the card
 * processor's callback tomorrow. Both call this rather than each other, so
 * the pause credit and the start date cannot be right in one and wrong in the
 * other.
 *
 * Pure: no clock, no database. The caller reads the document, passes it in
 * with the moment of payment, and writes `next` and `previousBilling` back,
 * deleting `remove`.
 */
export function applyPayment(
  current: Subscription | null,
  now: Date,
  {
    by,
    via,
    ref,
  }: {
    /** uid of whoever recorded the payment; kept on the undo record. */
    by: string;
    /** `admin` also stamps `by` as `lastPaymentBy`: a person granted it. */
    via: PaymentVia;
    /** The card order this payment came from. */
    ref?: string;
  },
): PaymentOutcome {
  const nowISO = now.toISOString();

  // 🗓 Does this payment START the visits, or continue them?
  //
  // Both arrive here as the same act, and everything the client is told
  // afterwards depends on the answer. Nobody is walking to their door today if
  // there was no paid month a second ago: a first subscriber has never been
  // visited, and a lapsed one stopped being visited when the month ran out.
  // Either way the service begins tomorrow, and the date is recorded rather
  // than described, so the generator and the message cannot disagree about it.
  //
  // A renewal made while the month is still running restarts nothing, so it
  // keeps whatever start date it already had and says nothing about one. See
  // the business decision of 2026-09-06.
  //
  // ⏸ A PAUSED client is a restart too: nobody has been walking to their door
  // either. And their payment is a resume and a payment in one act, in that
  // order. The pause is credited FIRST, exactly as `resume` would credit it,
  // and the new month is stacked on top of that.
  //
  // This used to read the stored `paidUntil` as if the pause had never
  // happened, add thirty days to it, and then delete `pausedAt` - the one
  // field the credit could have been computed from. A client six days into a
  // holiday paid for a month and silently lost six days they had already paid
  // for, against the business rule that a pause costs nothing. Found by the
  // review of 2026-10-22 (F-02).
  const paused = current?.status === "paused";
  const balance: Subscription | null =
    current && paused
      ? { ...current, paidUntil: resumedPaidUntil(current, now) }
      : current;
  const restarting = !current || paused || !isPaidUp(current, now);
  // What THIS payment starts, if anything...
  const starting = restarting ? serviceStartsOn(now) : undefined;
  // ...and the start date the subscription carries afterwards, which for a
  // plain renewal is the one it already had.
  const startsOn = starting ?? current?.startsOn;
  // Days still owed to the client, pause credit included. When there are any,
  // the new month goes on the end of them; when there are none, it is thirty
  // days from the first visit.
  const stillOwed = !!balance && isPaidUp(balance, now);

  const next: Subscription = {
    status: "active",
    // A card month stores no card, so it has no token to name; "mock" on it
    // would describe a payment that did not happen that way.
    tbcRecurringId: current?.tbcRecurringId ?? (via === "card" ? "" : "mock"),
    planId: current?.planId ?? PLAN_ID,
    paidMonths: (current?.paidMonths ?? 0) + 1,
    paidUntil: stillOwed
      ? nextPaidUntil(balance, now)
      : paidUntilFromStart(starting ?? serviceStartsOn(now)),
    lastPaymentAt: nowISO,
    lastPaymentVia: via,
    // Firestore rejects an explicit `undefined`, and a legacy renewal that
    // never had a start date must not acquire an empty one.
    ...(startsOn ? { startsOn } : {}),
    ...(via === "admin" ? { lastPaymentBy: by } : {}),
    ...(ref ? { lastPaymentRef: ref } : {}),
  };
  const remove: (keyof Subscription)[] = [
    ...PAYMENT_CLEARS,
    ...(via === "admin" ? [] : (["lastPaymentBy"] as const)),
    ...(ref ? [] : (["lastPaymentRef"] as const)),
  ];

  // ⏪ What this payment is about to overwrite, kept verbatim so it can be put
  // back. NOT recomputed on the way out: `nextPaidUntil` counts thirty days
  // from TODAY when the month had already lapsed, so subtracting thirty
  // afterwards lands on a date that never existed.
  //
  // Its presence is also the permission to undo, and reversing spends it. One
  // payment, one undo, however many times the button is hit.
  //
  // The stored copy drops its OWN undo record. Keeping it would nest a payment
  // inside a payment inside a payment, and a client renewing for two years
  // would eventually hit Firestore's depth limit. One level is all an undo
  // needs: the mistake being corrected is always the one just made.
  const priorDoc = { ...(current ?? {}) } as Partial<Subscription>;
  delete priorDoc.previousBilling;
  const previousBilling = {
    existed: !!current,
    doc: current ? (priorDoc as Subscription) : null,
    at: nowISO,
    by,
  };

  return { next, previousBilling, remove, startedOn: starting };
}

/**
 * The most days one credit may add. A month of visits is the most a single
 * correction should ever need; anything bigger is a payment, and goes through
 * the payment path with its receipt and its undo.
 */
export const CREDIT_MAX_DAYS = 30;

/** Why days were given back. `missed_visit` is the courier not getting there. */
export const CREDIT_REASONS = [
  "missed_visit",
  "other",
] as const satisfies readonly SubscriptionCredit["reason"][];
export type CreditReason = (typeof CREDIT_REASONS)[number];

/** A whole number of days, 1 to `CREDIT_MAX_DAYS`. Not "5", not 1.5. */
export function isCreditDays(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= CREDIT_MAX_DAYS
  );
}

export function isCreditReason(value: unknown): value is CreditReason {
  return (CREDIT_REASONS as readonly unknown[]).includes(value);
}

export type CreditResult =
  | {
      ok: true;
      /** The subscription afterwards. Only status, paidUntil and startsOn differ. */
      next: Subscription;
      /** The day the visits start again, when the credit restarted them. */
      startedOn?: string;
    }
  | { ok: false; reason: "no_subscription" | "canceled" | "invalid_days" };

/**
 * 🎁 Days given back by an admin, applied to whatever the subscription is now.
 *
 * Time is the currency here for the same reason as a pause: money is never
 * returned, so a visit we owed and did not deliver is repaid in days.
 *
 * NOT a payment, and kept apart from `applyPayment` on purpose. It leaves
 * `paidMonths`, `lastPayment*` and above all `previousBilling` alone: the undo
 * record belongs to the last payment, and a credit that replaced it would
 * quietly turn "ბოლო გადახდის გაუქმება" into an undo of the credit instead.
 *
 * Three cases, by what the days are added TO:
 *
 *   · Paid up: onto `paidUntil`, as `days` service days (Sundays skipped).
 *   · Paused: onto the balance as it stood when the pause began. A paused
 *     client's clock is stopped at `pausedAt`, so a stored `paidUntil` in the
 *     past does not mean they are owed nothing: resume adds the paused span
 *     on top. Rebasing to "now" here would be the F-02 mistake again, eating
 *     days the client had already paid for. The status stays `paused`; the
 *     credit simply travels with the balance and arrives on resume.
 *   · Lapsed: the visits restart tomorrow (`serviceStartsOn`) and run for
 *     `days` days from that morning. Counted from Tbilisi midnight of the
 *     start, like `paidUntilFromStart`, and not from the click: "now + N
 *     days" given at 07:00 would end an hour before the 08:00 run of its last
 *     day and repay one visit fewer than it says.
 *
 * Refused for a subscription that does not exist or that the client ended
 * (`canceled`): days added to either would start a service nobody asked for.
 */
export function applyCredit(
  current: Subscription | null,
  days: number,
  now: Date,
): CreditResult {
  if (!current) return { ok: false, reason: "no_subscription" };
  if (!isCreditDays(days)) return { ok: false, reason: "invalid_days" };
  if (current.status === "canceled") return { ok: false, reason: "canceled" };

  if (current.status === "paused") {
    const stoppedAt = current.pausedAt ?? now.toISOString();
    const base =
      current.paidUntil &&
      new Date(current.paidUntil).getTime() > new Date(stoppedAt).getTime()
        ? current.paidUntil
        : stoppedAt;
    return { ok: true, next: { ...current, paidUntil: addServiceDays(base, days) } };
  }

  // 🗓 Service days in every branch: a credited day repays a visit, and one
  // that landed on a Sunday would repay nothing.
  if (isPaidUp(current, now)) {
    return {
      ok: true,
      next: {
        ...current,
        status: "active",
        paidUntil: addServiceDays(current.paidUntil!, days),
      },
    };
  }

  const startsOn = serviceStartsOn(now);
  return {
    ok: true,
    next: {
      ...current,
      status: "active",
      paidUntil: addServiceDays(tbilisiMidnightISO(startsOn), days),
      startsOn,
    },
    startedOn: startsOn,
  };
}

/**
 * ⏪ The subscription a reversed payment restores, with the days credited
 * AFTER that payment given back on top.
 *
 * `previousBilling.doc` is the document as it stood the moment the payment
 * was recorded, so restoring it verbatim also took back every credit an
 * admin gave since: a missed visit repaid on Tuesday, a payment reversed on
 * Wednesday, and the repaid day silently gone. The credit log
 * (`subscriptions/{uid}/credits`) says exactly which days those were.
 *
 * Re-applied with `applyCredit`, oldest first, as if each were given again
 * now, so they land the way any credit would: onto the end of a running
 * month, onto a paused balance, or, when the restored month had already run
 * out, as days of service from tomorrow rather than days added to a date in
 * the past, where they would buy nothing. Credits given before the payment
 * are already inside the restored document and are skipped.
 */
export function restoreWithCredits(
  restored: Subscription,
  credits: readonly Pick<SubscriptionCredit, "days" | "at">[],
  paymentAt: string,
  now: Date,
): Subscription {
  const since = new Date(paymentAt).getTime();
  return credits
    .filter((c) => new Date(c.at).getTime() > since)
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
    .reduce((sub, c) => {
      const credited = applyCredit(sub, c.days, now);
      return credited.ok ? credited.next : sub;
    }, restored);
}

/** Why money went back to a card. `company_fault`: we did not deliver. */
export const REFUND_REASONS = [
  "company_fault",
  "other",
] as const satisfies readonly PaymentRefund["reason"][];
export type RefundReason = (typeof REFUND_REASONS)[number];

export function isRefundReason(value: unknown): value is RefundReason {
  return (REFUND_REASONS as readonly unknown[]).includes(value);
}

/**
 * 💸 What `days` of a card month are worth, in tetri: the price actually paid
 * on that order, pro rata over the 30-day cycle, rounded to a whole tetri
 * because Flitt takes nothing smaller. 7000 for 3 days is 700; for 1 day,
 * 233.
 *
 * From the ORDER's amount, not today's price: what goes back is a share of
 * what this client was charged, whatever `MONTHLY_PRICE_GEL` says now.
 */
export function refundTetri(paidTetri: number, days: number): number {
  return Math.round((paidTetri * days) / CYCLE_DAYS);
}

/**
 * Tetri as the lari a person reads: "70" for a whole amount, "23.33" or
 * "11.70" otherwise. No currency sign; the sentence around it carries "₾".
 */
export function formatTetri(tetri: number): string {
  return tetri % 100 === 0 ? String(tetri / 100) : (tetri / 100).toFixed(2);
}

/**
 * Georgian date for the last day of the paid month, e.g. "12 სექტემბერი".
 *
 * 🚨 Read in TBILISI, and that is the whole of this function. `formatGeorgianDate`
 * reads the caller's own clock, and this one field is printed by both halves of
 * the app: a Vercel function on UTC writes the SMS receipt, a browser on UTC+4
 * draws the portal. `paidUntil` is anchored at Tbilisi midnight, which is
 * 20:00 UTC the day before, so the two printed DIFFERENT DATES for the same
 * subscription - "ვადა: 20 ოქტომბერი" in the text message, "21 ოქტომბერი" on
 * the screen the client opened to check it.
 *
 * ⏱ And one millisecond back, because `paidUntil` is EXCLUSIVE: it is the
 * instant the month runs out, so the last day actually served is the one
 * before it. Subtracting the instant rather than a whole day is what keeps
 * this right for the legacy documents too, whose `paidUntil` carries the hour
 * of a click instead of a midnight.
 */
export function formatPaidUntil(
  iso: string,
  /** "on" → "24 ოქტომბერს", "until" → "24 ოქტომბრამდე". Never glue a suffix. */
  form: MonthCase = "nominative",
): string {
  const lastInstant = new Date(new Date(iso).getTime() - 1);
  return formatGeorgianDayKey(tbilisiDayKey(lastInstant), form);
}
