/** In-app notifications — live feed, creation, and read-marking. */
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { AppNotification, NotificationType } from "@/types";

export type NotificationWithId = AppNotification & { id: string };

/**
 * Live feed of one user's notifications, newest first (client-side sort keeps
 * us free of composite indexes). Capped to the latest 30.
 */
export function subscribeNotifications(
  uid: string,
  onChange: (notifications: NotificationWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const q = query(collection(db, "notifications"), where("userId", "==", uid));
  return onSnapshot(
    q,
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as AppNotification) }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 30),
      ),
    (error) => onError?.(error),
  );
}

/**
 * Create a notification for a user. Fire-and-forget by design: notification
 * failure must never break the primary action (e.g. completing a pickup).
 */
export function notify(
  userId: string,
  type: NotificationType,
  body: string,
): Promise<void> {
  const notification: AppNotification = {
    userId,
    type,
    body,
    createdAt: new Date().toISOString(),
    read: false,
  };
  return addDoc(collection(db, "notifications"), notification).then(
    () => undefined,
    () => undefined, // swallow — see docstring
  );
}

/**
 * Send the same notification to many users in one batch (admin broadcast, e.g.
 * nudging a building's waitlist). Unlike `notify`, this rejects on failure so
 * the caller can surface it. Firestore batches cap at 500 writes, which is far
 * beyond any single building's waitlist.
 */
export async function notifyMany(
  userIds: string[],
  type: NotificationType,
  body: string,
): Promise<void> {
  if (userIds.length === 0) return;
  const batch = writeBatch(db);
  const createdAt = new Date().toISOString();
  for (const userId of userIds) {
    const ref = doc(collection(db, "notifications"));
    const notification: AppNotification = {
      userId,
      type,
      body,
      createdAt,
      read: false,
    };
    batch.set(ref, notification);
  }
  await batch.commit();
}

/** Mark the given notifications as read (single batch). */
export async function markAllRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const batch = writeBatch(db);
  for (const id of ids) {
    batch.update(doc(db, "notifications", id), { read: true });
  }
  await batch.commit();
}
