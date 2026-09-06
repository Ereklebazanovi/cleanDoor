/**
 * When a message is allowed to arrive.
 *
 * PURE: no clock of its own, no Firebase, no provider. `now` is always passed
 * in, which is what makes every rule below testable at any hour of any day
 * without waiting for one.
 *
 * ⏰ Two rules, and that is the whole policy.
 *
 *   1. QUIET HOURS. Nothing is delivered between 21:00 and 09:00. A service
 *      whose entire brand is calm cannot be the thing that wakes someone at
 *      half past six. Anything generated inside that window is handed to the
 *      provider immediately and asked to arrive at 09:00.
 *
 *   2. MIDDAY for anything the daily run produces. The cron fires at 08:00 to
 *      build the courier's route, but a reminder about money at eight in the
 *      morning is nobody's idea of premium. 12:00 is chosen precisely: the
 *      visit window is 10:00-12:00, so the message lands in the minute right
 *      after the client has seen the tidied space outside their door. It is the
 *      one moment in the day when the service has just proved its worth.
 *
 * Both are expressed through the provider's `scheduledAt`, so neither costs us
 * a second cron job or a queue.
 */

// Tbilisi is UTC+4 all year. One definition, in `@/lib/date`, because billing
// now makes promises in the same clock and two constants would drift.
import { TBILISI_OFFSET_MS } from "@/lib/date";

/** Nothing arrives at or after this hour. */
export const QUIET_FROM = 21;
/** ...nor before this one. */
export const QUIET_UNTIL = 9;
/** Where the daily run's messages land. */
export const MIDDAY = 12;

/**
 * When the message should go out.
 *
 *   immediate  as soon as the provider will take it, quiet hours permitting.
 *   midday     the daily run's slot, quiet hours permitting.
 */
export type DeliveryPolicy = "immediate" | "midday";

/** Local wall-clock parts in Tbilisi, which is the only clock a client reads. */
function tbilisi(now: Date) {
  const local = new Date(now.getTime() + TBILISI_OFFSET_MS);
  return {
    hour: local.getUTCHours(),
    /** Midnight Tbilisi of the current local day, as a real UTC instant. */
    startOfDay: Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate(),
    ) - TBILISI_OFFSET_MS,
  };
}

/** Unix SECONDS, which is the unit SMSOffice's `scheduledAt` expects. */
const unix = (ms: number) => Math.floor(ms / 1000);

/**
 * The `scheduledAt` value for this message, or `undefined` to send at once.
 *
 * `undefined` rather than "now" on purpose: a scheduled message is a promise
 * the provider has to keep, and asking them to hold something for zero seconds
 * is a needless dependency on their scheduler being correct.
 */
export function deliverAt(
  now: Date,
  policy: DeliveryPolicy,
): number | undefined {
  const { hour, startOfDay } = tbilisi(now);

  if (policy === "midday" && hour < MIDDAY) {
    return unix(startOfDay + MIDDAY * 3600_000);
  }

  // Quiet hours. Checked after the midday rule because a run before noon is
  // already being held, and checked for both policies because a manual admin
  // action at midnight deserves the same courtesy as a scheduled one.
  //
  // Note the asymmetry: late evening waits for TOMORROW morning, the small
  // hours wait for THIS morning. Same 09:00, different day.
  if (hour >= QUIET_FROM) {
    return unix(startOfDay + (24 + QUIET_UNTIL) * 3600_000);
  }
  if (hour < QUIET_UNTIL) {
    return unix(startOfDay + QUIET_UNTIL * 3600_000);
  }

  // Inside working hours, and either immediate or a midday run that is already
  // past noon (an admin repairing the day by hand). Send it now: holding a
  // reminder until tomorrow because the schedule slipped would be worse than
  // sending it slightly late.
  return undefined;
}

/** True when a message created now would be held rather than sent. */
export function isQuietHour(now: Date): boolean {
  const { hour } = tbilisi(now);
  return hour >= QUIET_FROM || hour < QUIET_UNTIL;
}
