/**
 * Bag requests — "პაკეტების მოთხოვნა".
 *
 * Replaces exact bag counting, which the founders cancelled on 2026-07-19: the
 * balance drifted from reality the moment a bag tore or two got used at once,
 * and a number that is wrong is worse than no number. A client now gets 10
 * bags at registration and presses a button when they are running out.
 *
 * Deliberately its own collection rather than a `leads` row: the `leads` rule
 * pins `source == 'early-access'` and an exact six-key shape, so anything else
 * written there is rejected outright.
 *
 * ⚠️ Re-ordering is PAID (founders' decision). This records the intent only;
 * charging for it belongs with the billing work, not here.
 */
import {
  addDoc,
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";

export type BagRequestStatus = "open" | "fulfilled";

export interface BagRequest {
  userId: string;
  /** Denormalised so the admin list needs no extra reads to plan a drop-off. */
  buildingId: string;
  addressSnapshot: string;
  status: BagRequestStatus;
  /** ISO timestamp. */
  createdAt: string;
  fulfilledAt?: string;
}

export type BagRequestWithId = BagRequest & { id: string };

/** Client: ask for a new roll of bags. */
export async function createBagRequest(input: {
  userId: string;
  buildingId: string;
  addressSnapshot: string;
}): Promise<void> {
  const request: BagRequest = {
    userId: input.userId,
    buildingId: input.buildingId,
    addressSnapshot: input.addressSnapshot,
    status: "open",
    createdAt: new Date().toISOString(),
  };
  await addDoc(collection(db, "bagRequests"), request);
}

/** Client: their own open requests, so the portal can show "already asked". */
export function subscribeMyBagRequests(
  uid: string,
  onChange: (items: BagRequestWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const q = query(collection(db, "bagRequests"), where("userId", "==", uid));
  return onSnapshot(
    q,
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as BagRequest) }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      ),
    (error) => onError?.(error),
  );
}

/**
 * Admin: every open request, oldest first (that is the order to serve them).
 *
 * ⚠️ Filtering on `status` while ordering by `createdAt` needs a COMPOSITE
 * index, declared in `firestore.indexes.json`. Nothing local will tell you if
 * it is missing: the emulator answers any query, indexed or not, so this works
 * on a laptop and returns FAILED_PRECONDITION in production. `subscribeMyBag
 * Requests` above dodges the problem by sorting client-side; this one cannot,
 * because the admin queue may outgrow a single page.
 */
export function subscribeOpenBagRequests(
  onChange: (items: BagRequestWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const q = query(
    collection(db, "bagRequests"),
    where("status", "==", "open"),
    orderBy("createdAt"),
  );
  return onSnapshot(
    q,
    (snap) =>
      onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as BagRequest) }))),
    (error) => onError?.(error),
  );
}

/**
 * Admin/courier: mark a request as delivered, and tell the client.
 *
 * Goes through `/api/bags/fulfil` rather than writing directly: closing the
 * request now sends the one message the client is actually waiting for, and an
 * action that spends the SMS balance does not belong in a browser.
 */
export async function fulfilBagRequest(id: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  const res = await fetch("/api/bags/fulfil", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ requestId: id }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      detail?: string;
    };
    throw new Error(data.detail ?? data.error ?? "fulfil_failed");
  }
}
