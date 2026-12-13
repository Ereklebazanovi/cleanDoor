import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdmin } from "@/lib/firebaseAdmin";
import { isMockPayments } from "@/lib/payments";
import {
  applyCredit,
  applyPayment,
  isCreditDays,
  isCreditReason,
  restoreWithCredits,
  resumedPaidUntil,
  serviceStartsOn,
} from "@/lib/billing";
import { buildingGate } from "@/lib/server/buildingGate";
import { buildEvent, type EventInput } from "@/lib/sms/events";
import { notifyUser } from "@/lib/server/notify";
import { AUDIT_TEXT, type AuditInput } from "@/lib/audit";
import { recordAudit } from "@/lib/server/audit";
import type { Subscription, SubscriptionCredit, User } from "@/types";

// firebase-admin needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

type Action =
  | "subscribe"
  | "renew"
  | "pause"
  | "resume"
  | "cancel"
  | "uncancel"
  /** Take back the last recorded payment. Admin only. */
  | "reverse"
  /** Give days back (a missed visit). Admin only, never a payment. */
  | "credit";
const ACTIONS: Action[] = [
  "subscribe",
  "renew",
  "pause",
  "resume",
  "cancel",
  "uncancel",
  "reverse",
  "credit",
];

/**
 * Server-authoritative subscription mutations.
 *
 * The caller sends its Firebase ID token; we verify it and mutate
 * `subscriptions/{uid}` via the Admin SDK. This is the same seam the TBC
 * webhook will use.
 *
 * 💳 Billing model (Plan B, decided 2026-07-19): one prepaid month at a time,
 * renewed by hand. `subscribe` and `renew` are the payment seam and currently
 * record a payment WITHOUT charging anything, because there is no TBC
 * integration yet. The moment there is, only this handler changes: the client
 * gets redirected to a payment link and the bank calls back here.
 *
 * Two callers are allowed to record a payment:
 *   · the client, for themselves (the self-serve button in /portal), and
 *   · an admin, for anyone (`uid` in the body). That is the path that actually
 *     works at launch: the client pays by link or transfer and an admin
 *     confirms it, which is what "manual renewal" means until the bank calls us.
 *
 * All arithmetic lives in `src/lib/billing.ts` so the screens and this route
 * cannot disagree about what "paid up" means.
 */
export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : "";
  if (!idToken) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let admin: ReturnType<typeof getAdmin>;
  try {
    admin = getAdmin();
  } catch (e) {
    return NextResponse.json(
      { error: "server_misconfigured", detail: (e as Error).message },
      { status: 500 },
    );
  }

  let callerUid: string;
  try {
    callerUid = (await admin.auth.verifyIdToken(idToken)).uid;
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: Action;
    uid?: string;
    /**
     * `lastPaymentAt` as the caller SAW it when they decided to pay, `null`
     * for "there was none". Optional; see the `stale` check in the payment
     * branch for why the admin screens always send it.
     */
    expectLastPaymentAt?: string | null;
    /** `credit` only: whole days, 1 to 30. Checked, never trusted. */
    days?: unknown;
    /** `credit` only: `missed_visit` or `other`. */
    reason?: unknown;
  };
  const action = body.action;
  if (!action || !ACTIONS.includes(action)) {
    return NextResponse.json({ error: "invalid_action" }, { status: 400 });
  }

  // Acting on somebody else is an admin-only power, checked against the users
  // collection rather than a claim the client sent.
  const uid = body.uid?.trim() || callerUid;
  const byAdmin = uid !== callerUid;
  if (byAdmin) {
    const caller = await admin.db.collection("users").doc(callerUid).get();
    if (!caller.exists || (caller.data() as User).role !== "admin") {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    const target = await admin.db.collection("users").doc(uid).get();
    if (!target.exists) {
      return NextResponse.json({ error: "no_such_user" }, { status: 404 });
    }
  }

  const ref = admin.db.collection("subscriptions").doc(uid);
  const now = new Date();
  const nowISO = now.toISOString();

  let next: Subscription;
  // What actually hits Firestore. Diverges from `next` only where a field has
  // to be REMOVED, which a plain object cannot express under a merging write.
  let write: Record<string, unknown>;
  /**
   * The day THIS action starts the visits on, when it starts them at all.
   *
   * Deliberately not `next.startsOn`: that field carries the date even for a
   * renewal that changed nothing, and the message must only mention a start
   * when there is one. Set inside the payment branch, read by the notice at
   * the bottom, `undefined` everywhere else.
   */
  let startedOn: string | undefined;

  try {
    const snap = await ref.get();
    const current = snap.exists ? (snap.data() as Subscription) : null;

    // ⏪ Undo, handled before the switch because it is the one action that may
    // DELETE the document, and a merging write cannot express removal.
    //
    // Restores the exact document the last payment replaced rather than
    // subtracting a month from the current one. Those are different dates
    // whenever the payment followed a lapse, and only one of them ever existed.
    if (action === "reverse") {
      // Admin-only ALWAYS, including on their own account. `byAdmin` is false
      // when the ids match, so relying on it would leave any client able to
      // rewrite their own billing history through this endpoint.
      const caller = await admin.db.collection("users").doc(callerUid).get();
      if (!caller.exists || (caller.data() as User).role !== "admin") {
        return NextResponse.json({ error: "forbidden" }, { status: 403 });
      }

      // 💳 Never a month paid by card. The undo exists for an admin who
      // recorded a transfer that never came; a card month is money that did
      // arrive and stays at the bank whatever this document says, so taking
      // it back here would only leave the client paid and unserved. Money
      // goes back from Flitt's merchant portal, by a person.
      if (current?.lastPaymentVia === "card") {
        return NextResponse.json({ error: "card_payment" }, { status: 409 });
      }

      const prev = current?.previousBilling;
      if (!current || !prev) {
        // Nothing recorded, or the last payment has already been taken back.
        // This is the guard that makes a double-click harmless.
        return NextResponse.json(
          { error: "nothing_to_reverse" },
          { status: 409 },
        );
      }

      let restored: Subscription | null = null;
      if (prev.existed && prev.doc) {
        // 🎁 With the days credited since the payment put back on top: the
        // snapshot predates them, and restoring it alone took them away.
        // See `restoreWithCredits`.
        const credits = await ref.collection("credits").get();
        restored = restoreWithCredits(
          prev.doc,
          credits.docs.map((d) => d.data() as SubscriptionCredit),
          prev.at,
          now,
        );
        // `set` WITHOUT merge, on purpose: a merge would leave behind every
        // field the payment added, including the undo record itself.
        await ref.set(restored);
      } else {
        // There was no subscription before this payment, so the honest
        // restoration is no subscription. The client returns to the state a
        // registered person has before they ever pay.
        await ref.delete();
      }

      // In-app only. The client may already have had an SMS saying the month
      // was paid, and a second text correcting the first is noise on top of a
      // mistake. Whoever needs telling is told by a person.
      try {
        const event = buildEvent({ name: "payment_reversed", uid, at: nowISO });
        await notifyUser(admin.db, uid, event, now);
      } catch {
        // The reversal itself already succeeded.
      }

      await recordAudit(admin.db, callerUid, {
        action: "payment_reversed",
        text: AUDIT_TEXT.paymentReversed(),
        targetUid: uid,
      });

      return NextResponse.json({ reversed: true, subscription: restored });
    }

    // 🎁 Days given back. Before the switch for the same reason as `reverse`:
    // it writes a second document (the credit log) and sends its own notice.
    if (action === "credit") {
      // Admin-only ALWAYS, like `reverse`: `byAdmin` is false on one's own
      // uid, and an admin's own subscription is no exception.
      const caller = await admin.db.collection("users").doc(callerUid).get();
      if (!caller.exists || (caller.data() as User).role !== "admin") {
        return NextResponse.json({ error: "forbidden" }, { status: 403 });
      }
      if (!isCreditDays(body.days)) {
        return NextResponse.json({ error: "invalid_days" }, { status: 400 });
      }
      if (!isCreditReason(body.reason)) {
        return NextResponse.json({ error: "invalid_reason" }, { status: 400 });
      }

      const credited = applyCredit(current, body.days, now);
      if (!credited.ok) {
        return NextResponse.json({ error: credited.reason }, { status: 409 });
      }

      // One batch: the new date and the line explaining it land together or
      // not at all, so `paidUntil` never moves without a reason beside it.
      // Only the three fields a credit can change are written; above all
      // `previousBilling`, the undo of the last PAYMENT, is left alone.
      const creditRef = ref.collection("credits").doc();
      const entry: SubscriptionCredit = {
        days: body.days,
        reason: body.reason,
        by: callerUid,
        at: nowISO,
      };
      const batch = admin.db.batch();
      batch.update(
        ref,
        {
          status: credited.next.status,
          paidUntil: credited.next.paidUntil,
          ...(credited.startedOn ? { startsOn: credited.startedOn } : {}),
        },
        // The same guard as every other write below: two admins crediting
        // the same missed visit at once give it once, not twice.
        { lastUpdateTime: snap.updateTime },
      );
      batch.create(creditRef, entry);
      try {
        await batch.commit();
      } catch (e) {
        if ((e as { code?: number }).code === 9) {
          return NextResponse.json({ error: "conflict" }, { status: 409 });
        }
        throw e;
      }

      // In-app only (see the catalogue). The days are already given.
      try {
        const event = buildEvent({
          name: "credited",
          uid,
          days: body.days,
          paidUntil: credited.next.paidUntil!,
          creditId: creditRef.id,
        });
        await notifyUser(admin.db, uid, event, now);
      } catch {
        // swallow, as for every notice in this route
      }

      await recordAudit(admin.db, callerUid, {
        action: "days_credited",
        text: AUDIT_TEXT.daysCredited(body.days, body.reason),
        targetUid: uid,
      });

      return NextResponse.json({ subscription: credited.next, credit: entry });
    }

    switch (action) {
      case "subscribe":
      case "renew": {
        // 💳 Admin only, until the bank can take a card.
        //
        // These two actions grant a paid month, and under Plan B nothing
        // charges anybody: the money arrives outside the app and a human
        // records it. A client calling this for themselves therefore gave
        // themselves thirty free days, an SMS saying we would arrive
        // tomorrow, and a place on the courier's route. That is exactly
        // what happened during the 2026-09-05 walkthrough.
        //
        // The portal no longer offers the button, but the endpoint is
        // reachable without it and billing state must never depend on the
        // client having behaved.
        //
        // ⏳ When TBC is live this reopens to the client, because by then
        // the bank will have taken the money before this line is reached.
        //
        // 🧪 `isMockPayments()` is the door held open for testing before the
        // bank's keys arrive. It is off unless the build was made with
        // NEXT_PUBLIC_PAYMENTS_MODE=mock, so production reaches the 403 exactly
        // as before. Everything below still applies to a client paying for
        // themselves - above all the waitlist gate - because a pretend payment
        // must produce a REAL subscription or it tests nothing worth testing.
        if (!byAdmin && !isMockPayments()) {
          return NextResponse.json({ error: "admin_only" }, { status: 403 });
        }
        if (action === "renew" && !current) {
          return NextResponse.json(
            { error: "no_subscription" },
            { status: 409 },
          );
        }

        // 👥 Somebody else already recorded a payment since this one was
        // decided on. Refused, not repeated.
        //
        // Two admins with the panel open, one bank transfer: both see the
        // client as unpaid, both confirm, and the client got SIXTY days for
        // thirty. Reproduced in the 2026-10-22 review (paidMonths 4 → 6). The same
        // shape covers a retry after a timeout whose first attempt had in fact
        // gone through. The server cannot know whether two payments are the
        // same money; it CAN know the screen was out of date, and then the
        // honest answer is to stop and make a person look.
        if (
          body.expectLastPaymentAt !== undefined &&
          (current?.lastPaymentAt ?? null) !== body.expectLastPaymentAt
        ) {
          return NextResponse.json({ error: "stale" }, { status: 409 });
        }

        // 🏢 The waitlist gate. An admin recording a payment is exempt: the
        // admin IS the gate. See `@/lib/server/buildingGate`.
        if (!byAdmin) {
          const refusal = await buildingGate(admin.db, uid);
          if (refusal) {
            return NextResponse.json({ error: refusal }, { status: 409 });
          }
        }

        // 💳 The arithmetic of a paid month (pause credit, start date, stacking,
        // the undo record) lives in `applyPayment`, shared with the card
        // processor's callback. This branch only decides WHO may pay.
        //
        // The payment itself is still a MOCK here: no card is charged.
        // Everything around it (the ledger, the expiry date, the gate) is real,
        // so a card payment is a change of trigger, not a change of model.
        // A client reaches this line only in a mock build (the 403 above), so
        // a non-admin payment here is always the rehearsal one.
        const paid = applyPayment(current, now, {
          by: callerUid,
          via: byAdmin ? "admin" : "mock",
        });
        next = paid.next;
        startedOn = paid.startedOn;
        write = {
          ...paid.next,
          previousBilling: paid.previousBilling,
          ...Object.fromEntries(
            paid.remove.map((field) => [field, FieldValue.delete()]),
          ),
        };
        break;
      }

      case "cancel":
      case "uncancel": {
        if (!current) {
          return NextResponse.json(
            { error: "no_subscription" },
            { status: 409 },
          );
        }
        // ⚠️ Cancelling does NOT stop the visits today. The month is paid for
        // and money is never returned, so ending the service on the spot would
        // mean keeping both. `status` is untouched; only the renewal stops, and
        // the daily generator closes the subscription when `paidUntil` passes.
        const leaving = action === "cancel";
        next = { ...current, cancelAtPeriodEnd: leaving };
        if (!leaving) delete next.cancelAtPeriodEnd;
        write = leaving
          ? { ...next }
          : { ...next, cancelAtPeriodEnd: FieldValue.delete() };
        break;
      }

      case "pause": {
        if (!current) {
          return NextResponse.json(
            { error: "no_subscription" },
            { status: 409 },
          );
        }
        if (current.status === "paused") {
          return NextResponse.json(
            { error: "already_paused" },
            { status: 409 },
          );
        }
        // `pausedAt` is what makes the pause free: on resume the service days
        // skipped since `pausedAt` (judged against the 08:00 Tbilisi route
        // build) are added back to `paidUntil`. Without the stamp there is
        // nothing to credit, which is why it is written in the same operation.
        next = { ...current, status: "paused", pausedAt: nowISO };
        write = { ...next };
        break;
      }

      case "resume": {
        if (!current) {
          return NextResponse.json(
            { error: "no_subscription" },
            { status: 409 },
          );
        }
        if (current.status !== "paused") {
          return NextResponse.json({ error: "not_paused" }, { status: 409 });
        }
        const paidUntil = resumedPaidUntil(current, now);
        // Credited time can still land in the past if the month had already
        // run out when the client paused, so the resumed status is decided by
        // the date, not assumed to be active.
        const paidUp = !!paidUntil && new Date(paidUntil).getTime() > now.getTime();
        next = {
          ...current,
          status: paidUp ? "active" : "past_due",
          // Spread conditionally: an explicit `undefined` is a value Firestore
          // rejects outright, unlike an absent key.
          ...(paidUntil ? { paidUntil } : {}),
          // 🗓 Back TOMORROW, which is what the `resumed` notice tells them.
          // Without the date, the courier's safety net (`ensureTodayPickups`
          // on opening /staff) put a client who resumed at half past nine on
          // TODAY's route: a door with nothing left at it, a failed visit, and
          // a "today's visit failed" text to somebody who was told we would
          // come tomorrow. The same rule as a payment that restarts service.
          ...(paidUp ? { startsOn: serviceStartsOn(now) } : {}),
        };
        delete next.pausedAt;
        write = { ...next, pausedAt: FieldValue.delete() };
        break;
      }
    }

    // 🔒 Written only if the document is still exactly the one read above.
    //
    // The `stale` check catches two PEOPLE racing; this catches two REQUESTS
    // racing inside the same few milliseconds, which a check-then-write cannot.
    // Both requests would otherwise read the same state, both pass every guard,
    // and the second would overwrite the first with a month computed from data
    // that was no longer true.
    //
    // `update` rather than the merging `set` this used to be, and not only for
    // the precondition: a merge DEEP-merges nested maps, so the previous
    // `previousBilling.doc` left its fields behind inside the new one, and an
    // undo could restore a field (a `pausedAt`, say) the subscription no longer
    // had. `update` replaces each top-level field whole.
    try {
      if (snap.exists && snap.updateTime) {
        await ref.update(write, { lastUpdateTime: snap.updateTime });
      } else {
        // No document: only a first `subscribe` reaches this. `create` fails if
        // one appeared in the meantime, the same guard for that case. It cannot
        // carry delete sentinels, and a new document has nothing to delete.
        await ref.create(
          Object.fromEntries(
            Object.entries(write).filter(([, v]) => !(v instanceof FieldValue)),
          ),
        );
      }
    } catch (e) {
      // FAILED_PRECONDITION (9) and ALREADY_EXISTS (6): somebody got there
      // first. Anything else is a real failure and falls through to the 500.
      const code = (e as { code?: number }).code;
      if (code === 9 || code === 6) {
        return NextResponse.json({ error: "conflict" }, { status: 409 });
      }
      throw e;
    }
  } catch (e) {
    // Surface the real reason instead of a bare 500 / "action_failed".
    return NextResponse.json(
      { error: "write_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }

  // ── Tell the client, best-effort: never fail the core action ───────────────
  //
  // 📣 Which of these six costs a text message is decided in the catalogue, not
  // here. Four of them are things the client did themselves a second ago in the
  // app and were shown a confirmation for, so they stay on the free channel;
  // the two that involve money handed over are receipts and go by SMS.
  //
  // ⚠️ `subscribe` and `renew` are the same handler above but NOT the same
  // event. The first is somebody's first day and has to say when we will come;
  // the second is a receipt for a month they already understand.
  const paidUntil = next.paidUntil ?? nowISO;
  // `reverse` and `credit` are absent on purpose: they returned above, having
  // written their own notification. Excluding them here keeps the compiler
  // checking that every OTHER action still has something to say to the client.
  const EVENT: Record<Exclude<Action, "reverse" | "credit">, EventInput> = {
    // `startedOn` is always set for `subscribe`: a first month has nothing to
    // continue, so it is always a start.
    // A first month has nothing to continue, so `startedOn` is always set here.
    // The fallback recomputes the same day rather than trusting that: a date
    // is about to be read out to a customer, and there is no version of it
    // that may be blank.
    subscribe: {
      name: "activated",
      uid,
      paidUntil,
      startsOn: startedOn ?? serviceStartsOn(now),
    },
    // ...and present on `renew` only when the visits had actually stopped.
    renew: { name: "payment", uid, paidUntil, startsOn: startedOn },
    pause: { name: "paused", uid, at: nowISO },
    resume: {
      name: "resumed",
      uid,
      paidUntil,
      ...(next.status === "active" && next.startsOn ? { startsOn: next.startsOn } : {}),
    },
    cancel: { name: "canceling", uid, paidUntil },
    uncancel: { name: "uncanceling", uid, paidUntil },
  };

  try {
    const event = buildEvent(EVENT[action]);
    await notifyUser(admin.db, uid, event, now);
  } catch {
    // swallow — the subscription itself already succeeded, and a receipt that
    // could not be delivered is not a reason to tell the client their payment
    // failed.
  }

  // 📜 Only what an admin did to somebody else's subscription. A client
  // pausing or cancelling their own is the client's business, not the panel's.
  if (byAdmin) {
    const ADMIN_LINE: Record<Exclude<Action, "reverse" | "credit">, AuditInput> = {
      subscribe: { action: "payment_recorded", text: AUDIT_TEXT.paymentRecorded(), targetUid: uid },
      renew: { action: "payment_recorded", text: AUDIT_TEXT.paymentRecorded(), targetUid: uid },
      cancel: { action: "subscription_canceled", text: AUDIT_TEXT.subscriptionCanceled(), targetUid: uid },
      uncancel: { action: "subscription_uncanceled", text: AUDIT_TEXT.subscriptionUncanceled(), targetUid: uid },
      pause: { action: "subscription_paused", text: AUDIT_TEXT.subscriptionPaused(), targetUid: uid },
      resume: { action: "subscription_resumed", text: AUDIT_TEXT.subscriptionResumed(), targetUid: uid },
    };
    await recordAudit(admin.db, callerUid, ADMIN_LINE[action]);
  }

  return NextResponse.json({ subscription: next });
}
