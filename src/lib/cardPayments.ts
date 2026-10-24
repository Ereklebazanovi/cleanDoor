/**
 * Card payments as the screens see them: the admin's view of one client's
 * ledger, and the two things an admin can ask of an order (money back, and
 * "ask Flitt again").
 *
 * 💳 The ledger itself (`payments/{orderId}`) is written only by the server.
 * An admin's browser may READ it (see firestore.rules); every change goes
 * through a route that checks the caller's role and talks to Flitt.
 */
import { collection, onSnapshot, query, where } from "firebase/firestore";
import type { RefundReason } from "@/lib/billing";
import { auth, db } from "@/lib/firebase";
import type { MyCardPayment, Payment } from "@/types";

export type PaymentWithId = Payment & { id: string };

/**
 * Admin: every payment attempt of one client, newest first.
 *
 * One equality filter and the order applied here, not in the query: a client
 * has a dozen of these a year, and `where` + `orderBy` on two fields would be
 * a composite index that the emulator never asks for and production refuses
 * without.
 */
export function subscribeCardPayments(
  uid: string,
  onChange: (payments: PaymentWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, "payments"), where("uid", "==", uid)),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Payment) }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      ),
    (error) => onError?.(error),
  );
}

/** POST to an admin route with the caller's token; the error code on failure. */
async function adminPost(path: string, body: unknown): Promise<unknown> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${await user.getIdToken()}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    detail?: string;
  };
  if (!res.ok) throw new Error(data.detail ?? data.error ?? `http_${res.status}`);
  return data;
}

/**
 * 💸 Send `days` of this order back to the client's card. The server prices
 * it, asks Flitt, shortens the subscription and tells the client; the live
 * ledger listener shows the result.
 */
export async function refundCardPayment(
  orderId: string,
  days: number,
  reason: RefundReason,
): Promise<void> {
  await adminPost("/api/payments/refund", { orderId, days, reason });
}

/** 🔎 Ask Flitt about this order again and settle what it says. */
export async function recheckCardPayment(orderId: string): Promise<void> {
  await adminPost("/api/payments/recheck", { orderId });
}


/**
 * Client: their own card payments, newest first, from `/api/payments/mine`
 * (the ledger is not readable from a browser). `null` when the answer could
 * not be had: the portal then draws nothing rather than an empty list that
 * would read as "you never paid".
 */
export async function fetchMyCardPayments(): Promise<MyCardPayment[] | null> {
  try {
    const user = auth.currentUser;
    if (!user) return null;
    const res = await fetch("/api/payments/mine", {
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return ((await res.json()) as { payments: MyCardPayment[] }).payments;
  } catch {
    return null;
  }
}
