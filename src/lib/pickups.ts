/** Pickups — courier-facing queue and the admin generation trigger. */
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  doc,
  updateDoc,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { notify } from "@/lib/notifications";
import type { Pickup, PickupFailReason } from "@/types";

export type PickupWithId = Pickup & { id: string };

/** User-facing labels for failure reasons (shared by staff + portal). */
export const FAIL_REASON_LABEL: Record<PickupFailReason, string> = {
  no_bag: "პაკეტი არ იყო კართან",
  no_access: "შესასვლელი ვერ გაიღო",
  other: "სხვა მიზეზი",
};

/** UTC bounds of a given day — matches the generator, which keys on UTC dates. */
export function dayBoundsUTC(day: Date) {
  const start = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
  );
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { startISO: start.toISOString(), endISO: end.toISOString() };
}

/** UTC bounds of "today". */
export function todayBoundsUTC(now = new Date()) {
  return dayBoundsUTC(now);
}

/** Live list of a specific day's pickups (couriers/admins read all, per rules). */
export function subscribeDayPickups(
  day: Date,
  onChange: (pickups: PickupWithId[]) => void,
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
    (snap) =>
      onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Pickup) }))),
    (error) => onError?.(error),
  );
}

/** Live list of today's pickups. */
export function subscribeTodayPickups(
  onChange: (pickups: PickupWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return subscribeDayPickups(new Date(), onChange, onError);
}

/**
 * Live list of ONE user's pickups (their own history — allowed by rules).
 * Sorted newest-first client-side to avoid a composite index requirement.
 */
export function subscribeMyPickups(
  uid: string,
  onChange: (pickups: PickupWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const q = query(collection(db, "pickups"), where("userId", "==", uid));
  return onSnapshot(
    q,
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Pickup) }))
          .sort((a, b) => b.date.localeCompare(a.date)),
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

  const time = new Date(completedAt).toLocaleTimeString("ka-GE", {
    hour: "2-digit",
    minute: "2-digit",
  });
  void notify(
    pickup.userId,
    "pickup_done",
    `ვიზიტი შესრულებულია ${time}-ზე`,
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

  void notify(
    pickup.userId,
    "pickup_failed",
    `დღეს ვიზიტი ვერ შესრულდა: ${FAIL_REASON_LABEL[reason]}${note.trim() ? ` · „${note.trim()}"` : ""}`,
  );
}

/**
 * Admin: trigger server-side generation of today's pickups.
 *
 * The same run enforces the billing month, so it also reports how many
 * subscriptions it found lapsed (`expired`) and how many clients it warned
 * about an ending month (`reminded`).
 */
export async function generateTodayPickups(): Promise<{
  created: number;
  skipped: number;
  expired: number;
  reminded: number;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  const res = await fetch("/api/pickups/generate", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      detail?: string;
    };
    throw new Error(data.detail ?? data.error ?? "generate_failed");
  }
  return res.json() as Promise<{
    created: number;
    skipped: number;
    expired: number;
    reminded: number;
  }>;
}
