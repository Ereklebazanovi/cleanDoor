/** In-app notifications — live feed, creation, and read-marking. */
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { AppNotification } from "@/types";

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

/** Mark the given notifications as read (single batch). */
export async function markAllRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const batch = writeBatch(db);
  for (const id of ids) {
    batch.update(doc(db, "notifications", id), { read: true });
  }
  await batch.commit();
}
