/**
 * Notifications — one call, both channels. SERVER ONLY.
 *
 * 📣 The point of this file is that callers stop knowing about SMS. A route
 * says what happened; this decides whether that fact is worth a text message,
 * whether it has already been sent, and whether we can still afford it. When
 * the founders decide an event should stop costing money, the change is one
 * field in the event catalogue, not an audit of five API routes.
 *
 * Everything below exists because SMS is the first thing in this product that
 * spends money on its own. An in-app notification written twice is untidy. A
 * text message sent twice is 3 tetri and a client who trusts us slightly less.
 *
 * Three guarantees, in the order they matter:
 *
 *   1. AT MOST ONCE. `create()` on `sms/{reference}` is the lock. Firestore
 *      fails a create on an existing document, so the second cron run, the
 *      double-tapped admin button and the retried request all lose the race
 *      harmlessly. Reserve first, send second: the other order would make a
 *      crash mid-send into a duplicate.
 *
 *   2. A CEILING. Every send increments a per-day counter in the same
 *      transaction that takes the lock. A loop that goes wrong hits 200 and
 *      stops, instead of finding out at the balance.
 *
 *   3. NEVER FATAL. A failure here must not roll back the thing that caused it.
 *      A subscription really did renew even if the confirmation could not be
 *      sent, and a courier's day must not depend on a Tbilisi SMS gateway.
 */
import type { Firestore, Transaction } from "firebase-admin/firestore";
import { normalisePhone } from "@/lib/phone";
import { smsReference } from "@/lib/server/reference";
import { sendSms, smsConfig, isConfigError, type SmsMode } from "@/lib/server/sms";
import type { AppNotification, NotificationType, User } from "@/types";

/** `sms/{reference}` — one row per message we tried to send. */
export const SMS_COLLECTION = "sms";
/** `smsDaily/{YYYY-MM-DD}` — the spending ceiling, one document per day. */
export const SMS_DAILY_COLLECTION = "smsDaily";

// ─────────────────────────────────────────────────────────────────────────────
// Time
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The day the cap counts in, in Tbilisi terms (founders' decision, 2026-08-18).
 *
 * ⚠️ Deliberately NOT the same day key the daily generator uses. That one is
 * UTC because a pickup id must be stable and timezone-free forever; this one is
 * local because a human asking "how many messages went out today" means their
 * own today, and a ceiling that resets at 4am would be a ceiling nobody could
 * reason about.
 *
 * Georgia has no daylight saving, so +4 is a constant rather than a lookup.
 */
export function tbilisiDayKey(now: Date): string {
  return new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
}

// ─────────────────────────────────────────────────────────────────────────────
// The event
// ─────────────────────────────────────────────────────────────────────────────

/**
 * One thing that happened, already rendered into words.
 *
 * The catalogue that turns `"renewal_due"` plus a date into this object lives
 * in its own file, so text changes never touch logic. What arrives here is
 * final: this layer does no formatting and makes no editorial decision.
 */
export interface NotifyEvent {
  /** Three characters, for reading the provider's own campaign list. */
  code: string;
  /** In-app category, unchanged from the existing notification model. */
  type: NotificationType;
  /** The in-app body. Always written; this channel is free and always on. */
  inApp: string;
  /**
   * The SMS text, or `null` for in-app only.
   *
   * 🚨 `null` is how "the daily visit is done" stays free. At a hundred
   * subscribers that event alone would be about 3000 messages a month to say
   * something the client already knows, and the founders killed it on those
   * grounds. Encoding the decision here means it cannot be re-enabled by
   * accident somewhere else.
   */
  sms: string | null;
  /**
   * What makes this message unique, forever.
   *
   * ⚠️ Must contain everything that distinguishes it and NOTHING that changes
   * between two runs of the same event. A timestamp in here silently disables
   * idempotency, and the symptom is a client getting the same text twice.
   */
  key: string;
  /** Deliver even through a subscriber's marketing block. Per event, never global. */
  urgent?: boolean;
  /** Hand over now, deliver later. Unix seconds. */
  scheduledAt?: number;
}

/** What one call did, for the caller's logs and the admin screen. */
export interface NotifyResult {
  inApp: "written" | "failed";
  sms:
    | "sent"
    | "duplicate"
    | "capped"
    | "no-phone"
    | "disabled"
    | "failed"
    | "not-applicable";
  reference?: string;
  detail?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// The reservation
// ─────────────────────────────────────────────────────────────────────────────

type Reservation =
  | { ok: true }
  | { ok: false; why: "duplicate" | "capped"; detail?: string };

/**
 * Claim the right to send exactly one message, or explain why not.
 *
 * The lock and the counter move together or not at all, which is the only
 * arrangement where a crash cannot leave a reserved message that no longer
 * counts against the cap, or a cap consumed by a message never reserved.
 */
async function reserve(
  db: Firestore,
  reference: string,
  dayKey: string,
  cap: number,
  row: Record<string, unknown>,
  mode: SmsMode,
): Promise<Reservation> {
  const smsRef = db.collection(SMS_COLLECTION).doc(reference);
  const dayRef = db.collection(SMS_DAILY_COLLECTION).doc(dayKey);

  try {
    return await db.runTransaction(async (tx: Transaction) => {
      // Firestore requires every read before any write.
      const [existing, day] = await Promise.all([tx.get(smsRef), tx.get(dayRef)]);

      if (existing.exists) {
        // 🎭 A rehearsal must not consume the one right to send the real thing.
        //
        // `dry` runs the entire path including this reservation, which is the
        // point: it proves the lock and the ceiling work before any money is at
        // stake. But the row it leaves behind looks exactly like a message
        // already sent, so switching the mode to `live` the next day would find
        // every event "already done" and quietly send nothing. A client's
        // renewal reminder for that month would be lost with no error anywhere.
        //
        // So a dry row yields to a live send, once. Two live sends still
        // collide, which is the guarantee that actually matters.
        const wasDry = existing.data()?.status === "dry";
        if (!(wasDry && mode === "live")) {
          return { ok: false as const, why: "duplicate" as const };
        }
      }

      const used = (day.exists ? (day.data()?.reserved as number) : 0) ?? 0;
      if (used >= cap) {
        return {
          ok: false as const,
          why: "capped" as const,
          detail: `დღიური ჭერი ${cap} ამოიწურა`,
        };
      }

      tx.set(smsRef, row);
      tx.set(dayRef, { reserved: used + 1, updatedAt: new Date().toISOString() });
      return { ok: true as const };
    });
  } catch (e) {
    // A contended transaction that exhausts its retries, or a rules/permission
    // problem. Treated as "already taken" rather than "go ahead": the cost of a
    // wrongly skipped message is a client who checks the app; the cost of a
    // wrongly sent one is money and trust.
    return {
      ok: false,
      why: "duplicate",
      detail: `ჯავშანი ვერ მოხერხდა: ${(e as Error).message}`,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// The entry point
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tell one user that something happened.
 *
 * Writes the in-app notification, then sends the SMS if the event has one and
 * all three guarantees allow it. Never throws: every failure path returns a
 * described result instead, because every caller is in the middle of something
 * more important than a notification.
 */
export async function notifyUser(
  db: Firestore,
  userId: string,
  event: NotifyEvent,
  now: Date = new Date(),
): Promise<NotifyResult> {
  const nowISO = now.toISOString();
  const result: NotifyResult = { inApp: "written", sms: "not-applicable" };

  // ── The free channel, always ────────────────────────────────────────────────
  try {
    const notification: AppNotification = {
      userId,
      type: event.type,
      body: event.inApp,
      createdAt: nowISO,
      read: false,
    };
    await db.collection("notifications").add(notification);
  } catch (e) {
    result.inApp = "failed";
    result.detail = (e as Error).message;
  }

  if (event.sms === null) return result;

  const cfg = smsConfig();
  if (cfg.mode === "off") {
    // Not an error and not worth a row: the switch is off on purpose, and
    // recording a "message" nobody chose to send would only pollute the log
    // this product measures its delivery rate from.
    return { ...result, sms: "disabled" };
  }

  // ── Who to send it to ──────────────────────────────────────────────────────
  let to: string | null = null;
  try {
    const snap = await db.collection("users").doc(userId).get();
    to = snap.exists ? normalisePhone((snap.data() as User).phone ?? "") : null;
  } catch (e) {
    return { ...result, sms: "failed", detail: (e as Error).message };
  }
  if (!to) {
    // Worth surfacing rather than swallowing: a subscriber with an unusable
    // number is silently unreachable for every notice we will ever send, and
    // only an admin looking at a list can fix it.
    return { ...result, sms: "no-phone" };
  }

  // ── Claim it ───────────────────────────────────────────────────────────────
  const reference = smsReference(event.code, event.key);
  const dayKey = tbilisiDayKey(now);

  const claim = await reserve(
    db,
    reference,
    dayKey,
    cfg.dailyCap,
    {
      userId,
      to,
      code: event.code,
      key: event.key,
      text: event.sms,
      status: "reserved",
      mode: cfg.mode,
      createdAt: nowISO,
      ...(event.scheduledAt ? { scheduledAt: event.scheduledAt } : {}),
    },
    cfg.mode,
  );

  if (!claim.ok) {
    return { ...result, sms: claim.why, reference, detail: claim.detail };
  }

  // ── Send it ────────────────────────────────────────────────────────────────
  const sent = await sendSms({
    to,
    text: event.sms,
    reference,
    urgent: event.urgent,
    scheduledAt: event.scheduledAt,
  });

  // The row is updated with the outcome whatever it was. A failed message stays
  // in the collection on purpose: it is the difference between "we never tried"
  // and "we tried and the gateway refused", which is exactly what the delivery
  // rate in the contract is measured against.
  // 🎭 Two ways of not really trying, and both must be recorded as a rehearsal.
  //
  // `dry` is the obvious one. `not-allowlisted` is the one that nearly cost us
  // real clients: during the allow-listed test phase the daily run reserves a
  // message for every subscriber, discovers they are not on the test list, and
  // would otherwise write that down as a failed attempt - spending the key. The
  // moment the allow-list came off, every client whose reminder had been
  // "attempted" that way would silently never receive it.
  //
  // Recording both as `dry` reuses the rule already in `reserve`: a rehearsal
  // yields to a live send exactly once. So a full test week costs nothing and
  // burns nothing.
  const rehearsed =
    sent.skipped === "dry" || sent.skipped === "not-allowlisted";

  try {
    await db
      .collection(SMS_COLLECTION)
      .doc(reference)
      .update({
        status: rehearsed ? "dry" : sent.ok ? "sent" : "failed",
        providerCode: sent.code,
        providerMessage: sent.message,
        ...(sent.skipped ? { skipped: sent.skipped } : {}),
        // A configuration error means every message is failing, not this one.
        // Flagged on the row so the admin screen can say so out loud instead of
        // showing a hundred identical individual failures.
        ...(sent.code !== null && isConfigError(sent.code)
          ? { configError: true }
          : {}),
        sentAt: new Date().toISOString(),
      });
  } catch {
    // The message may well have gone out. Losing the record of it is bad, but
    // throwing here would undo nothing and break the caller.
  }

  return {
    ...result,
    // A rehearsal reports as `disabled`, never as `sent`. The admin screen
    // counts sends, and a dry run that claimed to have texted a hundred people
    // would be the most convincing wrong number in the product.
    sms: rehearsed ? "disabled" : sent.ok ? "sent" : "failed",
    reference,
    detail: rehearsed || sent.ok ? undefined : sent.message,
  };
}
