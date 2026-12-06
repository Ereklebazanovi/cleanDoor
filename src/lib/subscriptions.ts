/** Subscriptions — client-side READ + server-action calls. */
import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, orderBy, query } from "firebase/firestore";
import type { CreditReason } from "@/lib/billing";
import { auth, db } from "@/lib/firebase";
import { PAY_COPY } from "@/lib/paymentCopy";
import type { Subscription, SubscriptionCredit } from "@/types";

export type SubscriptionWithId = Subscription & { uid: string };

/** Live subscription for the given user (read-only per Security Rules). */
export function subscribeSubscription(
  uid: string,
  onChange: (subscription: Subscription | null) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, "subscriptions", uid),
    (snap) => onChange(snap.exists() ? (snap.data() as Subscription) : null),
    (error) => onError?.(error),
  );
}

/**
 * Live list of ALL subscriptions (admin-only read, per Security Rules).
 *
 * 📴 `fromCache` is true while the answer came off the local disk and the
 * server has not confirmed it. Firestore's persistent cache means that is the
 * FIRST thing every listener receives, so it is not an error state, it is the
 * first frame. It matters here because `/admin/money` turns this data into
 * irreversible writes: a stale "ვადაგასული" against someone who renewed an
 * hour ago is a month given away, and money is never returned.
 *
 * ⚠️ `includeMetadataChanges` is what makes that first frame end. By default
 * Firestore only re-runs this callback when DOCUMENT DATA changes, and the
 * server confirming what the cache already held changes no data at all - only
 * metadata. Without the flag the warning banner appeared on the first frame and
 * then stayed there forever, telling an admin their perfectly live screen could
 * not be trusted. It made the safety feature indistinguishable from an outage.
 */
export function subscribeAllSubscriptions(
  onChange: (items: SubscriptionWithId[], fromCache: boolean) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    collection(db, "subscriptions"),
    { includeMetadataChanges: true },
    (snap) =>
      onChange(
        snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Subscription) })),
        snap.metadata.fromCache,
      ),
    (error) => onError?.(error),
  );
}

export type SubscriptionAction =
  | "subscribe"
  | "renew"
  | "pause"
  | "resume"
  /** Stop renewing. Visits continue until `paidUntil`; see the API route. */
  | "cancel"
  | "uncancel";

/**
 * Invoke a server-authoritative subscription action. Sends the user's ID token
 * to `/api/subscription`, which mutates Firestore via the Admin SDK. The live
 * `subscribeSubscription` listener reflects the change automatically.
 *
 * `uid` acts on somebody else's subscription and is admin-only, verified on the
 * server against `users/{uid}.role`. That is how a paid-by-transfer month gets
 * recorded until the bank calls the webhook itself.
 */
export async function runSubscriptionAction(
  action: SubscriptionAction,
  uid?: string,
  {
    expectLastPaymentAt,
  }: {
    /**
     * 💳 For a payment: the `lastPaymentAt` the admin was LOOKING AT when they
     * decided to record it (`null` if there was none). Capture it when the
     * confirmation opens, not when it is clicked, so that a payment somebody
     * else records in between is refused instead of doubled. See the `stale`
     * check in `/api/subscription`.
     */
    expectLastPaymentAt?: string | null;
  } = {},
): Promise<Subscription> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  const res = await fetch("/api/subscription", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action,
      ...(uid ? { uid } : {}),
      ...(expectLastPaymentAt !== undefined ? { expectLastPaymentAt } : {}),
    }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      detail?: string;
    };
    // The two answers a second admin, a double submit or a retried request
    // gets. Translated because they are not faults: the system refused to
    // give a month away twice, and the admin needs to know to look, not to
    // try again blindly.
    if (data.error === "stale" || data.error === "conflict") {
      throw new Error(
        "ამ აბონენტის გამოწერა ახლახან შეიცვალა, შესაძლოა გადახდა უკვე ჩაიწერა. გადაამოწმეთ და საჭიროების შემთხვევაში თავიდან სცადეთ.",
      );
    }
    throw new Error(data.detail ?? data.error ?? "action_failed");
  }

  const data = (await res.json()) as { subscription: Subscription };
  return data.subscription;
}

/**
 * 💳 Why a card-paid month has no undo, said where the button would be and as
 * the error if it is pressed anyway. One string, so the two cannot drift.
 */
export const CARD_MONTH_NOT_REVERSIBLE =
  // ⚠️ It used to send the admin to Flitt's own dashboard, right above the
  // refund button built for exactly this. A refund made in Flitt's dashboard
  // gives the money back and leaves every paid day in place (audit A-03).
  "ბარათით გადახდილი თვე აქედან არ უქმდება. თანხის დასაბრუნებლად გამოიყენეთ ქვემოთ „ბარათით გადახდები“.";

/**
 * Take back the last recorded payment. Admin only, enforced on the server.
 *
 * ⏪ Restores the subscription to exactly what it was before that payment,
 * rather than subtracting thirty days from what it is now. Those are the same
 * date only when the client paid early; after a lapse the payment counted
 * thirty days from the day it was recorded, and the date it replaced is gone
 * unless it was kept.
 *
 * Returns `null` when the reversal removed the subscription entirely, which
 * is what happens to a first payment: the client goes back to having none.
 * That is why this is not `runSubscriptionAction` with another argument.
 */
export async function reverseLastPayment(
  uid: string,
): Promise<Subscription | null> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  const res = await fetch("/api/subscription", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: "reverse", uid }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    // The one error worth translating: it is what a second click produces,
    // and "nothing_to_reverse" on screen would read as a fault rather than
    // as the guard doing its job.
    if (data.error === "nothing_to_reverse") {
      throw new Error("გასაუქმებელი გადახდა არ არის. ერთი ჩანაწერი ერთხელ უქმდება.");
    }
    // 💳 The screen hides the button for a card month, but the client can
    // pay by card while an admin has the confirmation open.
    if (data.error === "card_payment") {
      throw new Error(CARD_MONTH_NOT_REVERSIBLE);
    }
    throw new Error(data.error ?? "reverse_failed");
  }

  const data = (await res.json()) as { subscription: Subscription | null };
  return data.subscription;
}

/**
 * 🎁 Give a client days back, e.g. for a visit the courier did not make.
 * Admin only, enforced on the server; see `applyCredit` in `@/lib/billing` for
 * what the days are added to.
 *
 * Not a payment: no receipt by SMS, no undo record spent. The live
 * subscription listener shows the new date, and the credit appears in the
 * list from `subscribeCredits`.
 */
export async function creditDays(
  uid: string,
  days: number,
  reason: CreditReason,
): Promise<Subscription> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  const res = await fetch("/api/subscription", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: "credit", uid, days, reason }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    subscription?: Subscription;
    error?: string;
    detail?: string;
  };
  if (!res.ok || !data.subscription) {
    throw new Error(data.detail ?? data.error ?? "credit_failed");
  }
  return data.subscription;
}

export type SubscriptionCreditWithId = SubscriptionCredit & { id: string };

/**
 * Admin: every credit given to one client, newest first. Admin-only read by
 * the rules, like the payment ledger: the client learns about a credit from
 * its notification and the new date, not from a log.
 */
export function subscribeCredits(
  uid: string,
  onChange: (credits: SubscriptionCreditWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, "subscriptions", uid, "credits"), orderBy("at", "desc")),
    (snap) =>
      onChange(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as SubscriptionCredit) })),
      ),
    (error) => onError?.(error),
  );
}

/** Whether this deployment takes cards, and whether it is Flitt's test merchant. */
export interface CardPayments {
  enabled: boolean;
  sandbox: boolean;
  /** The merchant this deployment's keys belong to; absent when cards are off. */
  merchantId?: number;
}

/**
 * 💳 Can the client pay by card here? Asked once when the portal opens.
 *
 * A failed answer reads as "off": the portal then shows the same "coming
 * soon" line as before card payments existed, which is true enough for a
 * screen that could not reach the server.
 */
export async function getCardPayments(): Promise<CardPayments> {
  try {
    const res = await fetch("/api/payments/checkout", { cache: "no-store" });
    if (!res.ok) return { enabled: false, sandbox: false };
    const data = (await res.json()) as Partial<CardPayments>;
    return {
      enabled: data.enabled === true,
      sandbox: data.sandbox === true,
      ...(typeof data.merchantId === "number" ? { merchantId: data.merchantId } : {}),
    };
  } catch {
    return { enabled: false, sandbox: false };
  }
}

/**
 * 💳 `getCardPayments()` as a hook: `null` until the answer is in.
 *
 * The portal decides whether to draw a pay button with it, and the admin
 * screens decide how loudly to offer the manual "paid by transfer" record:
 * with cards on, a month nobody recorded by hand is the normal case, not one
 * waiting on an admin.
 */
export function useCardPayments(): CardPayments | null {
  const [card, setCard] = useState<CardPayments | null>(null);
  useEffect(() => {
    let active = true;
    getCardPayments().then((c) => active && setCard(c));
    return () => {
      active = false;
    };
  }, []);
  return card;
}

/**
 * 💳 Open a payment page for one month, for the signed-in client, and return
 * its address. The caller sends the browser there.
 *
 * Nothing is granted by this call. The month arrives when Flitt reports the
 * payment, and the live subscription listener shows it.
 */
export async function startCardPayment(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  let res: Response;
  try {
    res = await fetch("/api/payments/checkout", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error(PAY_COPY.checkoutFailed);
  }

  const data = (await res.json().catch(() => ({}))) as {
    checkoutUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.checkoutUrl) {
    throw new Error(
      data.error === "payments_unavailable"
        ? PAY_COPY.unavailable
        : PAY_COPY.checkoutFailed,
    );
  }
  return data.checkoutUrl;
}
