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
  | "waitlist";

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
  geo: Geo;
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
  /** ISO instant of the last payment recorded (self-serve or admin). */
  lastPaymentAt?: string;
  /**
   * The `paidUntil` value the "your month is ending" notice was last sent for.
   * Keeps the daily generator from re-sending the same warning every morning.
   */
  renewalNoticeFor?: string;
}

/**
 * `inventory/{uid}` — branded bag balance per subscriber.
 * Separate from `users/{uid}` so a user cannot inflate their own balance
 * (profile self-updates are allowed; inventory writes are courier/admin only).
 */
export interface Inventory {
  /** Bags currently at the customer's disposal. */
  bags: number;
  /** ISO timestamp of the last change. */
  updatedAt: string;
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
  /**
   * ⚠️ Photo proof was killed by the founders on 2026-07-30: making couriers
   * photograph every door was needless friction. Nothing writes this any more
   * and no screen reads it. It stays here, optional, only so documents created
   * before that date still typecheck; drop it once the collection is clean.
   */
  photoUrl?: string;
  /** ISO timestamp of resolution (done OR failed): "შესრულებულია 09:14-ზე". */
  completedAt?: string;
  /** Set when status is "failed". */
  failReason?: PickupFailReason;
  /** Courier's free-text note (visible to the user for transparency). */
  note?: string;
}
