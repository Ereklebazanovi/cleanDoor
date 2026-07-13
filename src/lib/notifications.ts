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

/** Mark the given notifications as read (single batch). */
export async function markAllRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const batch = writeBatch(db);
  for (const id of ids) {
    batch.update(doc(db, "notifications", id), { read: true });
  }
  await batch.commit();
}
