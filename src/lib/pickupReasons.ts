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
