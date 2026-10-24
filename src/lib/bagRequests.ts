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
  deleteDoc,
  doc,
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
  /**
   * uid of whoever closed it through `/api/bags/fulfil`, normally the courier
   * at the door. Absent on requests closed before the field existed.
   */
  fulfilledBy?: string;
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
 * Every open request, oldest first (that is the order to serve them).
 *
 * Read by BOTH panels since 2026-09-06, for two different questions. The
 * courier asks "which door do I hand a roll to today" and matches these
 * against the day's route. The admin asks "is anything stuck", which is the
 * same list read for how long it has been sitting.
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
 * Admin: requests handed over since `sinceISO`, newest first. Feeds the
 * "გაცემული პაკეტები" list on `/admin`: who got a roll, and from whom.
 *
 * Filtered and ordered on `fulfilledAt` alone, deliberately. A range and an
 * order on the SAME field are served by Firestore's automatic single-field
 * index, so unlike `subscribeOpenBagRequests` this needs nothing declared in
 * `firestore.indexes.json` and cannot pass on the emulator and fail in
 * production. Open requests have no `fulfilledAt` and drop out by themselves.
 */
export function subscribeFulfilledBagRequests(
  sinceISO: string,
  onChange: (items: BagRequestWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const q = query(
    collection(db, "bagRequests"),
    where("fulfilledAt", ">=", sinceISO),
    orderBy("fulfilledAt", "desc"),
  );
  return onSnapshot(
    q,
    (snap) =>
      onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as BagRequest) }))),
    (error) => onError?.(error),
  );
}

/**
 * Courier: hand the roll over at the door, and tell the client.
 *
 * ⚠️ THE COURIER'S, since 2026-09-06, and that is the point of the whole
 * change. An admin used to press this from a desk, which sent "the set is on
 * its way, the courier will bring it" at a moment when nobody was carrying
 * anything. The button now lives on `/staff`, on the row of the flat, and is
 * pressed by the person standing at that flat.
 *
 * Goes through `/api/bags/fulfil` rather than writing directly: closing the
 * request sends the one message the client is actually waiting for, and an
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

/**
 * Admin: void a request that nobody can deliver.
 *
 * 🗑 The escape hatch for the queue, and deliberately a DELETE rather than a
 * second way to close one. A client who pauses their subscription stops
 * getting visits, so the courier never reaches their door and their request
 * would sit open for as long as the pause lasts. An admin's card would then
 * show a number that never clears, which is how the low-stock list before it
 * taught everybody to ignore alerts.
 *
 * Straight to Firestore, unlike `fulfilBagRequest`: nothing was delivered, so
 * there is nothing to tell the client and no SMS to spend. The rule already
 * allowed it (`allow delete: if isAdmin()`), which is why this needs no route.
 */
export async function cancelBagRequest(id: string): Promise<void> {
  await deleteDoc(doc(db, "bagRequests", id));
}
