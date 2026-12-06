/** Pickups — the courier-facing queue and the two ways a visit is closed. */
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  doc,
  updateDoc,
  deleteField,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { tbilisiDayKey } from "@/lib/date";
import { FAIL_REASON_LABEL } from "@/lib/pickupReasons";
import type { CourierAccess } from "@/lib/access";
import type { DayOutlook, Pickup, PickupFailReason } from "@/types";

export type PickupWithId = Pickup & { id: string };

/**
 * User-facing labels for failure reasons (shared by staff + portal).
 *
 * Re-exported, not defined here: the SMS layer needs the same words on the
 * server, and this module imports the client Firebase SDK. See
 * `@/lib/pickupReasons`.
 */
export { FAIL_REASON_LABEL };

/** UTC bounds of a given day — matches the generator, which keys on UTC dates. */
export function dayBoundsUTC(day: Date) {
  const start = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
  );
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { startISO: start.toISOString(), endISO: end.toISOString() };
}

/**
 * 📅 The instant that stands for a Tbilisi calendar day: its noon (08:00 UTC).
 *
 * Visits are keyed on UTC dates, which name the same day as Tbilisi from
 * 04:00 to midnight. Between midnight and 04:00 Tbilisi, UTC is still on
 * yesterday, and "today" read off a bare `new Date()` showed the courier
 * yesterday's route under today's date (Gemini audit F-01). At noon both
 * clocks agree, so every UTC-keyed helper here reads the right day.
 */
export function tbilisiDayAnchor(now = new Date(), addDays = 0): Date {
  return new Date(`${tbilisiDayKey(now, addDays)}T08:00:00.000Z`);
}

/** UTC bounds of "today", where today is the Tbilisi calendar day. */
export function todayBoundsUTC(now = new Date()) {
  return dayBoundsUTC(tbilisiDayAnchor(now));
}

/**
 * Live list of a specific day's pickups (couriers/admins read all, per rules).
 *
 * 📴 `fromCache` is true while the data came off disk and the server has not
 * confirmed it — see the note on `db` in `@/lib/firebase`. A courier looking
 * at a route needs to know the difference between "this is the day" and "this
 * is the day as it stood when I last had signal".
 *
 * ⚠️ `includeMetadataChanges` is required for that flag to ever clear. Firestore
 * re-runs a listener on DATA changes only, and the server confirming what the
 * cache already held changes none. Without it the warning is permanent, and a
 * permanent warning is one a courier learns to ignore.
 */
export function subscribeDayPickups(
  day: Date,
  onChange: (pickups: PickupWithId[], fromCache: boolean) => void,
  onError?: (error: Error) => void,
): () => void {
  const { startISO, endISO } = dayBoundsUTC(day);
  const q = query(
    collection(db, "pickups"),
    where("date", ">=", startISO),
    where("date", "<", endISO),
    orderBy("date"),
  );
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) =>
      onChange(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Pickup) })),
        snap.metadata.fromCache,
      ),
    (error) => onError?.(error),
  );
}

/** Live list of today's pickups. */
export function subscribeTodayPickups(
  onChange: (pickups: PickupWithId[], fromCache: boolean) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribeDayPickups(tbilisiDayAnchor(), onChange, onError);
}

/**
 * Live list of ONE user's pickups (their own history — allowed by rules).
 * Sorted newest-first client-side to avoid a composite index requirement.
 *
 * 📴 `fromCache` marks an answer that has not been confirmed by the server.
 * The portal's whole job is to answer "did they come today?", so showing a
 * cached "შესრულებულია" as settled fact is the one thing this screen may not
 * do. See the note on `db` in `@/lib/firebase`.
 */
export function subscribeMyPickups(
  uid: string,
  onChange: (pickups: PickupWithId[], fromCache: boolean) => void,
  onError?: (error: Error) => void,
  max?: number,
): () => void {
  const q =
    max !== undefined
      ? query(
          collection(db, "pickups"),
          where("userId", "==", uid),
          orderBy("date", "desc"),
          limit(max),
        )
      : query(collection(db, "pickups"), where("userId", "==", uid));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Pickup) }))
          .sort((a, b) => b.date.localeCompare(a.date)),
        snap.metadata.fromCache,
      ),
    (error) => onError?.(error),
  );
}

/**
 * Complete a visit: flip the pickup to `done` with its `completedAt`, and
 * notify the user.
 *
 * ⚠️ This used to require a photo. The founders killed photo proof on
 * 2026-07-30 - photographing every door was friction the courier did not need
 * and the customer had not asked for - so a visit is now closed by its status
 * and its time alone, which is what the brand sells anyway.
 *
 * ⚠️ It also used to decrement a bag balance. Exact bag counting was cancelled
 * in the same round: a number that drifts from reality is worse than no
 * number. Clients get 10 bags at registration and ask for more with a button.
 */
export async function markPickupDone(pickup: PickupWithId): Promise<void> {
  const completedAt = new Date().toISOString();
  await updateDoc(doc(db, "pickups", pickup.id), {
    status: "done",
    completedAt,
  });

  void notifyPickup(pickup.id);
}

/**
 * ↩️ Take back a visit closed by mistake: `done` or `failed` back to
 * `pending`, as if the courier had not tapped yet.
 *
 * A wrong flat tapped in a stairwell used to stand for good. Everything the
 * closing wrote goes with it, not only the status, so the document reads
 * exactly like a visit nobody has touched: a `completedAt` left behind would
 * still show the client a time, and a `failReason` and `note` would describe
 * a failure that was withdrawn.
 *
 * TODAY'S visits only. A past day is the record the client was shown and a
 * refund claim would be read against, so changing it later is not a
 * correction any more. The screen offers the button on today only; this
 * refuses anything else because a tab left open past midnight still thinks
 * it is showing today.
 *
 * Nobody is told. The client may already have a message saying the visit
 * happened, and a second one taking it back is noise on top of a mistake.
 * What they see next is the courier closing it again, correctly.
 */
export async function reopenPickup(pickup: PickupWithId): Promise<void> {
  const { startISO, endISO } = todayBoundsUTC();
  if (pickup.date < startISO || pickup.date >= endISO) {
    throw new Error("not_today");
  }
  await updateDoc(doc(db, "pickups", pickup.id), {
    status: "pending",
    completedAt: deleteField(),
    failReason: deleteField(),
    note: deleteField(),
  });
}

/**
 * Ask the server to tell the client about a finished visit.
 *
 * ⚠️ Fire and forget, and deliberately so. The courier is standing in a
 * stairwell on whatever signal Vake has today; the visit is already recorded,
 * and making them wait on a notification - which may now involve an SMS gateway
 * - would put a third party between them and the next door.
 *
 * Nothing about the visit is sent: the route reads the pickup itself, so a
 * message can only ever describe what is actually in the database. Whether it
 * costs a text message is decided there too, in the event catalogue.
 */
function notifyPickup(pickupId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) return Promise.resolve();
  return user
    .getIdToken()
    .then((token) =>
      fetch("/api/pickups/notify", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ pickupId }),
      }),
    )
    .then(
      () => undefined,
      () => undefined, // never surfaced: see the docstring
    );
}

/**
 * Exception handling: mark a pickup as failed with a reason (+ optional note)
 * and notify the user. A failed pickup can still be completed later via
 * markPickupDone (e.g. the courier returns).
 */
export async function markPickupFailed(
  pickup: PickupWithId,
  reason: PickupFailReason,
  note: string,
): Promise<void> {
  await updateDoc(doc(db, "pickups", pickup.id), {
    status: "failed",
    failReason: reason,
    note: note.trim(),
    completedAt: new Date().toISOString(),
  });

  void notifyPickup(pickup.id);
}

/* ⏰ `generateTodayPickups()` and its `DailyRunResult` lived here and were
   deleted on 2026-09-06 with the admin button that was their only caller.
   Three things built the day - the 08:00 schedule, that button, and the
   safety net below - and only two of them were ever needed. The route itself
   (`POST /api/pickups/generate`) is unchanged and still answers to the cron
   and to curl, which is all a repair actually requires. */

/**
 * The safety net, called when a courier opens today's queue.
 *
 * If the 08:00 schedule ran, this finds everything already in place and costs
 * one no-op request. If it did NOT run, the act of starting the shift builds
 * the day instead, so an empty screen at seven in the evening stops being a
 * thing that can happen.
 *
 * Deliberately silent. The courier did not ask for this and must never be
 * shown a failure from it: the live query is already on screen, so a failed
 * repair simply leaves them with whatever the day actually contains.
 */
/**
 * 🚚 Tomorrow's route as it stands now: how many doors, in which buildings.
 * A forecast for the courier's empty day; see `/api/staff/outlook`.
 *
 * `null` on any failure. The forecast is a courtesy on a quiet screen, and a
 * courier must never be shown an error about something they did not ask for.
 */
export async function fetchTomorrowOutlook(): Promise<DayOutlook | null> {
  try {
    const user = auth.currentUser;
    if (!user) return null;
    const res = await fetch("/api/staff/outlook", {
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      cache: "no-store",
    });
    return res.ok ? ((await res.json()) as DayOutlook) : null;
  } catch {
    return null;
  }
}

/** Entrance info for one day's route, keyed by visit id; see `/api/staff/access`. */
export type DayAccess = Record<string, CourierAccess | null>;

const ACCESS_CACHE = "cd.access.";

/**
 * 🔑 The day's entrance codes, for the courier's screen.
 *
 * 📶 Kept on the phone for that day only. A courier asks for them at 10:00 in
 * the street and needs them in a stairwell with no signal, so a failed fetch
 * falls back to the last good answer for the SAME day. Any other day's copy
 * is deleted on the way, so the phone never holds yesterday's codes.
 *
 * `null` when there is neither: the screen then shows no access line at all
 * rather than a wrong "no information".
 */
export async function fetchDayAccess(dayKey: string): Promise<DayAccess | null> {
  try {
    const user = auth.currentUser;
    if (!user) return readCachedAccess(dayKey);
    const res = await fetch(`/api/staff/access?day=${dayKey}`, {
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      cache: "no-store",
    });
    if (!res.ok) return readCachedAccess(dayKey);
    const { access } = (await res.json()) as { access: DayAccess };
    writeCachedAccess(dayKey, access);
    return access;
  } catch {
    return readCachedAccess(dayKey);
  }
}

function readCachedAccess(dayKey: string): DayAccess | null {
  try {
    const raw = localStorage.getItem(ACCESS_CACHE + dayKey);
    return raw ? (JSON.parse(raw) as DayAccess) : null;
  } catch {
    return null;
  }
}

function writeCachedAccess(dayKey: string, access: DayAccess): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(ACCESS_CACHE) && key !== ACCESS_CACHE + dayKey) {
        localStorage.removeItem(key);
      }
    }
    localStorage.setItem(ACCESS_CACHE + dayKey, JSON.stringify(access));
  } catch {
    // Private mode or a full disk: the live answer is already on screen.
  }
}

export async function ensureTodayPickups(): Promise<void> {
  try {
    const user = auth.currentUser;
    if (!user) return;
    const token = await user.getIdToken();
    await fetch("/api/pickups/generate", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // swallow — see docstring
  }
}
