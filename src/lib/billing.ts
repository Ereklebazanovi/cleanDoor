/**
 * Clean Door — billing arithmetic.
 *
 * Plan B, confirmed by the founders on 2026-07-19: the client prepays ONE month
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
import type { Subscription, SubscriptionStatus } from "@/types";

/**
 * One prepaid cycle. A fixed 30 days rather than a calendar month: the price is
 * quoted per month of daily visits, and a February that costs the same as a
 * March is a complaint waiting to happen.
 */
export const CYCLE_DAYS = 30;

/** How early the client is warned that the month is running out. */
export const RENEWAL_NOTICE_DAYS = 5;

const DAY_MS = 86_400_000;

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
 * The `paidUntil` a resumed subscription deserves: the paused span, to the
 * millisecond, added to whatever was left. Falls back to the stored value if
 * the pause was never stamped (a document paused before `pausedAt` existed).
 */
export function resumedPaidUntil(
  sub: Subscription,
  now: Date = new Date(),
): string | undefined {
  if (!sub.paidUntil) return undefined;
  if (!sub.pausedAt) return sub.paidUntil;
  const credit = now.getTime() - new Date(sub.pausedAt).getTime();
  return credit > 0 ? addMs(sub.paidUntil, credit) : sub.paidUntil;
}

/** Georgian date for the end of the paid month, e.g. "12 სექტემბერი". */
export function formatPaidUntil(iso: string): string {
  return new Date(iso).toLocaleDateString("ka-GE", {
    day: "numeric",
    month: "long",
  });
}
