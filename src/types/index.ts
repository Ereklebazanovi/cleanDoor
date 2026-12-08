/**
 * Clean Door — Core domain types.
 *
 * These interfaces mirror the Firestore schema defined in PROJECT_ROADMAP.md.
 * Keep them strict and in sync with the database. Document IDs (`uid`, `autoId`)
 * are the Firestore keys and are therefore not part of the stored document body.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Shared unions
// ─────────────────────────────────────────────────────────────────────────────

import type { District } from "@/lib/districts";

/** Access level, drives role-based UI and Firestore Security Rules. */
export type UserRole = "user" | "courier" | "admin";

/** Lifecycle of a paid subscription. Mutated only by Admin SDK / webhooks. */
export type SubscriptionStatus = "active" | "past_due" | "paused" | "canceled";

/**
 * Whether a building is open for service (`live`) or still gathering a
 * waitlist of neighbours (`forming`). Admins flip a building to `live` once its
 * density makes a daily route profitable. See PROJECT_ROADMAP / waitlist model.
 */
export type BuildingStatus = "forming" | "live";

/** Execution state of a single pickup. */
export type PickupStatus = "pending" | "done" | "failed";

/** Why a pickup could not be completed (courier exception handling). */
export type PickupFailReason = "no_bag" | "no_access" | "other";

/** Geographic coordinates, used for courier clustering and admin heatmaps. */
export interface Geo {
  lat: number;
  lng: number;
}

/** What triggered an in-app notification. */
export type NotificationType =
  | "pickup_done"
  | "pickup_failed"
  | "subscription"
  | "waitlist"
  /** A fresh roll of packages is on its way (see `bagRequests`). */
  | "bags"
  /**
   * 🧑‍💼 For STAFF, not for a client: something happened that an admin has to
   * act on. The only one so far is a new registration.
   *
   * The one notification type whose recipient is not the person it is about.
   * Keep it that way: a client must never receive one, because every message
   * here is written for somebody who can open the admin panel.
   */
  | "staff";

/**
 * `notifications/{autoId}` — in-app notifications.
 * Created by couriers (pickup events) and the server (subscription events);
 * each user reads only their own and may only flip `read`.
 */
export interface AppNotification {
  userId: string;
  type: NotificationType;
  body: string;
  /** ISO timestamp. */
  createdAt: string;
  read: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Firestore documents
// ─────────────────────────────────────────────────────────────────────────────

/**
 * `buildings/{id}`
 *
 * A physical building/entrance ("კორპუსი"). Users link to one at registration;
 * this is the unit couriers cluster their routes around. Managed by admins.
 */
export interface Building {
  /** Display name, e.g. "ჭავჭავაძის 37, კორპუსი B". */
  name: string;
  address: string;
  /**
   * Vake or Saburtalo. Together with the address this is the whole of what
   * the courier's route is ordered by, since 2026-09-05.
   *
   * Optional because five buildings predate the field. A missing district
   * sorts to the END of the day rather than the start: an incomplete record
   * should not send somebody walking the wrong way first thing.
   */
  district?: District;
  /**
   * ⚠️ LEGACY. Coordinates were placed on a Leaflet map until 2026-09-05,
   * when the map was removed: its tile provider began demanding an API key,
   * and an admin dropping a pin could not verify what they had dropped.
   *
   * Nothing reads this any more. Kept on the type so the five documents that
   * still carry it are described honestly rather than silently ignored.
   */
  geo?: Geo;
  /**
   * Which courier walks this building, chosen by an admin at /admin/buildings.
   *
   * 🚚 Added 2026-09-07. Until now every courier saw every visit in the city,
   * so with more than one on the road nothing said who had which door: two
   * could climb the same stairwell, or neither could.
   *
   * Deliberately per BUILDING and never per district. A district is not how
   * the work divides - a Vake address can be a shorter walk from Saburtalo
   * than from the rest of Vake - and there are only two of them, which would
   * cap the whole service at two couriers. A building is the unit somebody
   * actually walks to, so an admin can split ten of them across one courier
   * or five without the model changing.
   *
   * Absent means UNASSIGNED, which is a visible state on the courier's screen
   * ("გაუნაწილებელი"), never a hidden one. Every building starts this way, so
   * a filter that quietly dropped them would have emptied the whole route on
   * the day this shipped.
   */
  courierId?: string;
  /**
   * Waitlist gate. New buildings start `forming`; an admin opens them to `live`.
   * Optional for backward compatibility: legacy docs without it are treated as
   * `live` (see `isBuildingLive`).
   */
  status?: BuildingStatus;
}

/** `users/{uid}` */
export interface User {
  role: UserRole;
  name: string;
  phone: string;
  /** Copied from Auth at registration for CRM visibility (older docs lack it). */
  email?: string;
  /** Link to `buildings/{id}` — the clustering anchor for pickups. */
  buildingId: string;
  /** Unit-level detail within the building (flat, entrance, floor). */
  address: string;
  /**
   * 🔑 How the assistant gets into the entrance. Required at registration
   * since 2026-10-26; older profiles lack it and the portal asks for it.
   * Read by the client, admins, and `/api/staff/access` for the day's route,
   * never by a courier directly. See `@/lib/access`.
   */
  access?: EntryAccess;
}

/** How an entrance opens: a keypad code, a chip only, a guard, or not locked. */
export type EntryMethod = "code" | "chip" | "guard" | "open";

export interface EntryAccess {
  method: EntryMethod;
  /** As the client typed it. Only when `method` is "code". */
  code?: string;
  /** Anything else on the way in: a gate code, a lift that needs a chip. */
  note?: string;
  /** ISO. When the client (or an admin) last saved it. */
  updatedAt: string;
}

/**
 * `subscriptions/{uid}`
 *
 * ⚠️ Source of truth for billing. Writable **only** by Admin SDK / Cloud
 * Function webhooks — clients have read-only access (enforced by Security Rules).
 */
export interface Subscription {
  status: SubscriptionStatus;
  /** TBC Bank recurring/token identifier used for automatic charges. */
  tbcRecurringId: string;
  planId: string;
  /** How many months have been paid for in total. Ledger, not a countdown. */
  paidMonths: number;
  /**
   * ISO instant the paid month runs out. The single field the whole billing
   * model rests on (see `src/lib/billing.ts`): renewals push it forward, paused
   * days are credited onto it, and no visit is scheduled once it is in the past.
   *
   * Optional only because documents predate it. Missing means NOT paid: an
   * absent date must never read as unlimited service.
   */
  paidUntil?: string;
  /**
   * ISO instant the current pause started. Set while `status` is `paused` and
   * cleared on resume; it exists so the paused span can be credited back to
   * `paidUntil` exactly rather than in rounded days.
   */
  pausedAt?: string;
  /**
   * The day the visits start, as `YYYY-MM-DD` in Tbilisi. Not an instant: it
   * is a calendar day the client was told about, and giving it an hour would
   * let two readers on two clocks disagree about a promise.
   *
   * 🗓 Set whenever a subscription goes from "no visits" to "visits", which is
   * a first activation or a payment after the month had lapsed. A renewal made
   * while the service is still running does not touch it: nothing restarts.
   *
   * The daily generator refuses to schedule before it, so the date in the
   * client's message is a rule the system follows rather than a sentence
   * somebody wrote. Absent on documents from before 2026-09-06, which means
   * "started already" and is exactly right for them.
   */
  startsOn?: string;
  /** ISO instant of the last payment recorded (self-serve or admin). */
  lastPaymentAt?: string;
  /**
   * Who recorded the last payment, when an admin did it on the client's behalf.
   * Absent when the client paid for themselves. Under Plan B a human types the
   * month in, so "who granted this" has to be answerable.
   */
  lastPaymentBy?: string;
  /**
   * How the last payment arrived: an admin recording money paid outside the
   * app, a card payment through Flitt, or the test-only mock. Absent on
   * documents from before card payments, which were all admin or mock.
   */
  lastPaymentVia?: "admin" | "card" | "mock";
  /** The card order the last payment came from, `payments/{orderId}`. */
  lastPaymentRef?: string;
  /**
   * The client has asked to stop, and the service runs out at `paidUntil`.
   *
   * NOT an immediate switch-off. They already paid for this month and money is
   * never returned, so cutting the visits the moment they click would be taking
   * the money and withdrawing the service. Visits continue exactly as before;
   * what stops is the renewal. The daily generator turns this into `canceled`
   * when the paid month finally runs out.
   */
  cancelAtPeriodEnd?: boolean;
  /**
   * The `paidUntil` value the "your month is ending" notice was last sent for.
   * Keeps the daily generator from re-sending the same warning every morning.
   */
  renewalNoticeFor?: string;
  /**
   * Everything this subscription was immediately before the last payment, so
   * that payment can be taken back exactly.
   *
   * ⏪ Recording a payment is the most repeated act in the product, about a
   * hundred a month, and until 2026-09-05 it had no undo: a wrong row clicked
   * meant editing the database by hand. The obvious fix, subtracting thirty
   * days, is WRONG. `nextPaidUntil` does not add thirty days to the stored date
   * when the month had already lapsed; it counts thirty from today, and no
   * arithmetic recovers the date it replaced. So the old values are kept rather
   * than recomputed.
   *
   * Its presence is also the permission: one payment, one undo. Reversing
   * consumes it, which is what stops a double-click erasing two months.
   */
  previousBilling?: {
    /** False when there was no subscription at all; reversing deletes the doc. */
    existed: boolean;
    /** The whole previous document, verbatim. `null` when it did not exist. */
    doc: Subscription | null;
    /** ISO instant the payment being undone was recorded. */
    at: string;
    /** uid of whoever recorded it. */
    by: string;
  };
}

/**
 * `subscriptions/{uid}/credits/{autoId}`: days an admin gave back, one entry
 * per credit. Written only by `/api/subscription` (Admin SDK), next to the
 * change to `paidUntil` it explains, so a date that moved without a payment
 * always has a reason beside it. See `applyCredit` in `src/lib/billing.ts`.
 */
export interface SubscriptionCredit {
  /** Whole days, 1 to 30. */
  days: number;
  /** `missed_visit`: the courier did not get there. */
  reason: "missed_visit" | "other";
  /** uid of the admin who gave them. */
  by: string;
  /** ISO instant. */
  at: string;
}

/**
 * Where a card payment stands, from our side.
 *
 * `opening` → `open` is the checkout: the record is written BEFORE Flitt is
 * asked for a payment page, so no order can exist at Flitt that we have no
 * record of. `failed_to_open` means Flitt refused the page and no money can
 * have moved. The rest are set when Flitt reports back.
 */
export type PaymentState =
  | "opening"
  | "open"
  | "failed_to_open"
  /** Approved and the month granted. Terminal; a second report changes nothing. */
  | "paid"
  | "declined"
  | "expired"
  /** Money returned after it was taken. Recorded, never turned into a month. */
  | "reversed";

/**
 * `payments/{orderId}`: one card payment attempt, keyed by OUR order id.
 *
 * 💳 The ledger the callback is checked against. A valid signature proves
 * Flitt sent a message, not that it is about this order at this price, so
 * the amount, currency and merchant Flitt reports must match what was written
 * here when the client was sent to pay.
 *
 * Server-only, like `subscriptions`: clients can neither read nor write it.
 */
export interface Payment {
  /** Whose month this buys. */
  uid: string;
  provider: "flitt";
  /** In TETRI: exactly what the client was asked to pay. */
  amount: number;
  currency: string;
  /** The merchant the order was opened under. */
  merchantId: number;
  /** Opened on Flitt's public test merchant: no money moved. */
  sandbox: boolean;
  state: PaymentState;
  /** ISO instant the record was written, before Flitt was asked. */
  createdAt: string;
  /** ISO instant the payment page stops accepting payment. */
  expiresAt: string;
  /** Flitt's id for the order, from the checkout reply. */
  paymentId?: string;
  /** The payment page the client was sent to. */
  checkoutUrl?: string;
  /** Why Flitt would not open the page (`state: "failed_to_open"`). */
  error?: { code: string; message: string };
  /** Flitt's `order_status` in the last report that moved the state. */
  flittStatus?: string;
  /** ISO instant the month was granted. */
  paidAt?: string;
  /**
   * Which road brought the report that granted it. `admin` is the
   * "Flitt-ში გადამოწმება" button on the client's admin page, which asks
   * Flitt the same question the return page does.
   */
  settledVia?: "callback" | "return" | "admin";
  /** ISO instant the whole amount was reported back (or refunded by us). */
  reversedAt?: string;
  /**
   * 💸 Tetri sent back through `/api/payments/refund`, in total. Never more
   * than `amount`; the record turns `reversed` only once it reaches it.
   */
  refundedAmount?: number;
  /**
   * A refund asked of Flitt and not yet answered. Written BEFORE the call, in
   * a transaction, so a second admin (or a double click) is refused instead
   * of sending the money back twice. `at` doubles as the reservation's token
   * (see `@/lib/server/refunds`).
   *
   * Cleared by a definite answer either way. When the answer never came
   * (a timeout, an unreadable or unsigned reply) it stays, `uncertain`, until
   * "Flitt-ში გადამოწმება" reconciles it against Flitt's own total.
   */
  refundInFlight?: {
    days: number;
    amount: number;
    by: string;
    at: string;
    /** Kept so a reconciled refund is recorded with its reason. */
    reason?: "company_fault" | "other";
    /** Flitt was asked and gave no trustworthy answer. */
    uncertain?: boolean;
  };
  /** Why the last refund Flitt was asked for did not happen. */
  refundError?: { code: string; message: string; at: string };
  /**
   * How much Flitt has REPORTED going back on this order, in tetri: the larger
   * of its running total (status reports, callbacks) and the sum of the
   * single refunds it confirmed (`flittReversals`). A partial amount is
   * recorded here and nowhere else: the order stays `paid` until it covers
   * the whole amount. See `foldReversal`.
   */
  flittReversedAmount?: number;
  /**
   * Each refund Flitt confirmed in a refund reply, by its transaction id:
   * that reply carries the one refund's amount, not the total.
   */
  flittReversals?: Record<string, number>;
  /**
   * The field a signed report disagreed with this record on. Nothing is
   * granted while it is set: a person has to look.
   */
  mismatch?: string;
}

/**
 * `payments/{orderId}/refunds/{autoId}`: one money-back through Flitt, written
 * by `/api/payments/refund` in the same transaction as the record's new total
 * and the shorter subscription.
 */
export interface PaymentRefund {
  /** Tetri. */
  amount: number;
  /** Days taken off the subscription for it. */
  days: number;
  reason: "company_fault" | "other";
  /** uid of the admin. */
  by: string;
  at: string;
  /** Flitt's reversal id (its transaction id when that came back empty). */
  reverseId: string;
}

/**
 * `inventory/{uid}` existed here until 2026-08-19: an exact bag balance per
 * subscriber. Exact counting was cancelled on 2026-07-19 (a number that drifts
 * from reality is worse than no number) and nothing decremented it afterwards,
 * so it survived for a month as a figure only an admin could move and nobody
 * had a reason to. `bagRequests` replaced it: the client says "I am running
 * out" and somebody brings more, which is the whole feature.
 */

/**
 * One card payment as the CLIENT sees it (`GET /api/payments/mine`), and
 * nothing more: the ledger itself is not theirs to read.
 */
export interface MyCardPayment {
  /** When it was paid (ISO). */
  at: string;
  /** Tetri. */
  amount: number;
  /** Tetri sent back to the card so far; 0 when none. */
  refundedAmount: number;
}

/**
 * `problemReports/{autoId}`: a client telling us about a visit that failed.
 *
 * Written from the client's browser in exactly this shape (the rules pin the
 * keys, the owner and `status: "open"`), read and closed only by admins on
 * `/admin`. The client is not shown their reports back: the answer to one is
 * a person getting in touch, not a status in the app.
 */
export interface ProblemReport {
  userId: string;
  /** The failed visit, `pickups/{id}`; the id carries its day (`{uid}_{YYYY-MM-DD}`). */
  pickupId: string;
  /** 5 to 1000 characters, as the client wrote it. */
  text: string;
  createdAt: string;
  status: "open" | "closed";
  /** Set when an admin closes it. */
  closedBy?: string;
  closedAt?: string;
}

/** `pickups/{autoId}` */
export interface Pickup {
  userId: string;
  /** Link to `buildings/{id}` — lets couriers cluster the day's route. */
  buildingId: string;
  /** Address captured at execution time so history survives later edits. */
  addressSnapshot: string;
  /** ISO 8601 date string (e.g. "2026-07-09T08:00:00.000Z"). */
  date: string;
  status: PickupStatus;
  /* ⚠️ `photoUrl` was removed on 2026-08-02. Photo proof was killed by the
     business on 2026-07-30; nothing has written it since, the seed stopped
     emitting it, and no screen ever read it. Documents saved before that date
     may still carry the field, which is harmless: Firestore does not validate
     against this interface, and an extra key nobody reads costs nothing.
     Do not reintroduce it without reopening that decision. */
  /** ISO timestamp of resolution (done OR failed): "შესრულებულია 09:14-ზე". */
  completedAt?: string;
  /** Set when status is "failed". */
  failReason?: PickupFailReason;
  /** Courier's free-text note (visible to the user for transparency). */
  note?: string;
  /**
   * 🆕 The first visit of a client's first paid month, stamped by the 08:00
   * run. The business gives every new client 10 bags, and the courier is the
   * one who brings them; nothing told the courier which door was new.
   */
  firstVisit?: boolean;
}

/** One building on tomorrow's route. */
export interface OutlookBuilding {
  id: string;
  name: string;
  /** Visits owed there tomorrow. */
  count: number;
  /** The courier it is assigned to, `null` while unassigned. */
  courierId: string | null;
}

/** Tomorrow's route, as it stands right now. */
export interface DayOutlook {
  /** `YYYY-MM-DD`, Tbilisi. */
  date: string;
  visits: number;
  buildings: OutlookBuilding[];
}
