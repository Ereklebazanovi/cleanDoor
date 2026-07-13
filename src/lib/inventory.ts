/** Inventory — branded bag balances (courier/admin-writable only). */
import {
  collection,
  doc,
  onSnapshot,
  runTransaction,
  setDoc,
  increment,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Inventory } from "@/types";

export type InventoryWithId = Inventory & { uid: string };

/** Live bag balance for one user (portal + admin detail). */
export function subscribeInventory(
  uid: string,
  onChange: (inventory: Inventory | null) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, "inventory", uid),
    (snap) => onChange(snap.exists() ? (snap.data() as Inventory) : null),
    (error) => onError?.(error),
  );
}

/** Live list of ALL balances (admin dashboard low-stock alerts). */
export function subscribeAllInventory(
  onChange: (items: InventoryWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    collection(db, "inventory"),
    (snap) =>
      onChange(
        snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Inventory) })),
      ),
    (error) => onError?.(error),
  );
}

/** Admin: add (or subtract) bags — e.g. +30 when delivering a fresh pack. */
export async function adjustBags(uid: string, delta: number): Promise<void> {
  await setDoc(
    doc(db, "inventory", uid),
    { bags: increment(delta), updatedAt: new Date().toISOString() },
    { merge: true },
  );
}

/**
 * Courier: consume one bag on pickup completion. Clamped at 0 via a
 * transaction; silently does nothing if the user has no inventory doc yet
 * (inventory not tracked for them).
 */
export async function decrementBag(uid: string): Promise<void> {
  const ref = doc(db, "inventory", uid);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const current = (snap.data() as Inventory).bags ?? 0;
    tx.update(ref, {
      bags: Math.max(0, current - 1),
      updatedAt: new Date().toISOString(),
    });
  });
}
