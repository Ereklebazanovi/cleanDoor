/** Inventory — branded bag balances (courier/admin-writable only). */
import {
  collection,
  doc,
  onSnapshot,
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
 * ⚠️ `decrementBag` was removed on 2026-08-01. It ran on every completed
 * pickup, which is exactly the exact-counting model the founders cancelled on
 * 2026-07-19: the balance drifted from reality the moment a bag tore or two
 * were used at once, and a wrong number is worse than no number.
 *
 * The balance that remains here is admin-maintained only (`adjustBags`, used
 * when a roll is actually delivered). Clients no longer see a countdown; they
 * press "პაკეტების მოთხოვნა" instead - see `lib/bagRequests.ts`.
 */
