/**
 * How an admin reads a subscription's money state.
 *
 * This was born inside `UsersManager` and moved here the moment a second screen
 * needed the same answer: the client list sorts by it, and the collection queue
 * at `/admin/money` is built entirely out of it. Two copies of "who has lapsed"
 * would have drifted the first time a threshold or a label changed, and they
 * would have drifted about money.
 *
 * Kept apart from `billing.ts` on purpose. That file is the arithmetic (dates,
 * days, what "paid up" means); this one is the vocabulary a human acts on. No
 * React and no Firebase here, so both screens and any future report share one
 * definition instead of three.
 */
import { daysLeft, effectiveStatus, RENEWAL_NOTICE_DAYS } from "@/lib/billing";
import type { Subscription } from "@/types";

/**
 * What the admin actually sorts people by.
 *
 * Deliberately not the raw `SubscriptionStatus`: "expiring" is not a stored
 * status (it is a date getting close) and "none" is the absence of a document,
 * yet both are states an admin acts on, and neither has a home in the schema.
 */
export type BillingState =
  | "past_due"
  | "expiring"
  | "paused"
  | "none"
  /** Asked to leave, and the paid month has run out. Owes nothing. */
  | "canceled"
  | "active";

export const BILLING_STATE: Record<
  BillingState,
  { label: string; badge: string; priority: number }
> = {
  // Lapsed first: an unpaid month is money already lost, every day it sits.
  past_due: {
    // 🗣 The founders' words, chosen 2026-09-06 for the filters on
    // `/admin/money` and applied here so a chip and the badge on the row it
    // returns cannot say the same thing twice in different words. That is the
    // whole reason these labels live in one file.
    //
    // ⚠️ The CLIENT still reads "ვადა ამოიწურა" in the portal, on the account
    // page and in the SMS catalogue. Those are a separate audience with their
    // own maps, and rewording a text message is measured work (70 units to an
    // SMS), so it belongs with the message-tone pass, not here.
    label: "ვადაგასული",
    badge: "bg-red-500/15 text-red-600",
    priority: 0,
  },
  expiring: {
    label: "იწურება",
    badge: "bg-amber-500/15 text-amber-700",
    priority: 1,
  },
  paused: {
    label: "პაუზა",
    badge: "bg-muted text-muted-foreground",
    priority: 2,
  },
  none: {
    label: "გამოწერის გარეშე",
    badge: "bg-muted text-muted-foreground",
    priority: 3,
  },
  // Below the people who never started: a client who left is not a lead to
  // chase today, and they are certainly not a debt.
  canceled: {
    label: "გაუქმებული",
    badge: "bg-muted text-muted-foreground",
    priority: 4,
  },
  active: {
    // Not "აქტიური": that describes a row in a database. What an admin wants
    // to know about this person is that their money is in.
    label: "გადახდილი",
    badge: "bg-emerald-500/15 text-emerald-700",
    priority: 5,
  },
};

/** Every state, worst first. Drives filter chips and list ordering. */
export const BILLING_ORDER: BillingState[] = [
  "past_due",
  "expiring",
  "paused",
  "none",
  "canceled",
  "active",
];

/**
 * Where one client stands. `undefined` means no subscription document.
 *
 * Both options are injectable for the same reason: this function draws the line
 * between "fine" and "chase them", and both things that decide where the line
 * falls come from outside. `now`, because a rule about money that can only be
 * checked against the wall clock cannot be checked at all. `noticeDays`,
 * because the founders set it at `/admin/settings` and it must not be read from
 * a constant compiled in weeks ago.
 *
 * Both default to what the app shipped with, so a caller that has neither still
 * gets the old behaviour rather than an error.
 */
export function billingStateOf(
  sub: Subscription | undefined,
  {
    now = new Date(),
    noticeDays = RENEWAL_NOTICE_DAYS,
  }: { now?: Date; noticeDays?: number } = {},
): BillingState {
  if (!sub) return "none";
  const status = effectiveStatus(sub, now);
  if (status === "paused") return "paused";
  // 🚪 Somebody who LEFT is not somebody who owes us. Both used to come out of
  // here as `past_due`, so a client who cancelled sat in the red overdue
  // count at /admin/money with "N დღეა ვადაგასული" against their name, inviting
  // an admin to chase money from a person who had said goodbye - while the
  // database said `canceled` all along. Found by the Codex review of
  // 2026-10-22 (F-03).
  //
  // `cancelAtPeriodEnd` covers the hours between the month running out and the
  // 08:00 run writing `canceled`: the same person, the same answer, whichever
  // side of that run the admin happens to look.
  if (
    status === "canceled" ||
    (status === "past_due" && sub.cancelAtPeriodEnd === true)
  ) {
    return "canceled";
  }
  if (status === "past_due") return "past_due";
  const left = daysLeft(sub, now);
  if (left !== null && left <= noticeDays) return "expiring";
  return "active";
}

/**
 * Does this client belong in the collection queue, the list an admin works
 * through with the bank statement open?
 *
 * `past_due` and `expiring` always: a paid month has run out or is about to.
 *
 * `none` only when their building is already open. A subscription-less account
 * in a `forming` building is a WAITLISTER, and putting them in a queue headed
 * "money owed" invites someone to chase a neighbour whose courier has not
 * started yet. That is precisely the mistake the waitlist model exists to
 * prevent, and it would be made by the one person with the power to charge.
 * Those accounts belong to the density screen, which is about opening
 * buildings, not billing them.
 *
 * `paused` and `active` owe nothing today, so they are never queued.
 */
export function isCollectable(
  state: BillingState,
  buildingLive: boolean,
): boolean {
  if (state === "past_due" || state === "expiring") return true;
  return state === "none" && buildingLive;
}
