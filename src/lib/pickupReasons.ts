/**
 * Why a visit did not happen, in words.
 *
 * PURE, and living alone for exactly one reason: `pickups.ts` imports the
 * CLIENT Firebase SDK, and the SMS layer needs these labels on the SERVER.
 * Pulling `pickups.ts` into a route would drag the browser SDK with it, which
 * is the same mistake that once took the whole server half of this app down.
 *
 * `pickups.ts` re-exports it, so every screen keeps importing from where it
 * always did.
 */
import type { PickupFailReason } from "@/types";

/** User-facing labels for failure reasons (staff, portal, admin and SMS). */
export const FAIL_REASON_LABEL: Record<PickupFailReason, string> = {
  no_bag: "პაკეტი არ იყო კართან",
  no_access: "შესასვლელი ვერ გაიღო",
  other: "სხვა მიზეზი",
};

/**
 * 🌙 The note the 08:00 run leaves on a visit nobody closed the day before.
 * One string, written by the run and recognised by the client's screens.
 */
export const UNCLOSED_NOTE = "დღის ბოლოს დაუხურავი";

/**
 * Why a failed visit failed, as the CLIENT reads it.
 *
 * A visit the courier never closed was shown as "სხვა მიზეზი" with the note
 * "დღის ბოლოს დაუხურავი" under it: our own bookkeeping, read by the client
 * as a fault at their door (audit 5.9). It says what is known instead.
 */
export function clientFailLabel(visit: {
  failReason?: PickupFailReason;
  note?: string;
}): string {
  if (visit.note === UNCLOSED_NOTE) return "ვიზიტი ვერ დაფიქსირდა";
  return visit.failReason ? FAIL_REASON_LABEL[visit.failReason] : "ვერ შესრულდა";
}

/** The courier's note, unless it is the run's own bookkeeping. */
export function clientNote(visit: { note?: string }): string | undefined {
  return visit.note && visit.note !== UNCLOSED_NOTE ? visit.note : undefined;
}
