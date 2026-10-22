import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdmin } from "@/lib/firebaseAdmin";
import { isMockPayments } from "@/lib/payments";
import {
  isPaidUp,
  nextPaidUntil,
  paidUntilFromStart,
  PLAN_ID,
  resumedPaidUntil,
  serviceStartsOn,
} from "@/lib/billing";
import { buildEvent, type EventInput } from "@/lib/sms/events";
import { notifyUser } from "@/lib/server/notify";
import type { Subscription, User } from "@/types";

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
  | "reverse";
const ACTIONS: Action[] = [
  "subscribe",
  "renew",
  "pause",
  "resume",
  "cancel",
  "uncancel",
  "reverse",
];

/**
 * Server-authoritative subscription mutations.
 *
 * The caller sends its Firebase ID token; we verify it and mutate
 * `subscriptions/{uid}` via the Admin SDK. This is the same seam the TBC
 * webhook will use.
 *
 * 💳 Billing model (Plan B, founders 2026-07-19): one prepaid month at a time,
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

      const prev = current?.previousBilling;
      if (!current || !prev) {
        // Nothing recorded, or the last payment has already been taken back.
        // This is the guard that makes a double-click harmless.
        return NextResponse.json(
          { error: "nothing_to_reverse" },
          { status: 409 },
        );
      }

      if (prev.existed && prev.doc) {
        // `set` WITHOUT merge, on purpose: a merge would leave behind every
        // field the payment added, including the undo record itself.
        await ref.set(prev.doc);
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

      return NextResponse.json({
        reversed: true,
        subscription: prev.existed ? prev.doc : null,
      });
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
        // thirty. Reproduced in the Codex review (paidMonths 4 → 6). The same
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

        // The waitlist gate, enforced server-side. The portal already hides the
        // CTA for a building that is `forming` or not yet created, but that is
        // a UI courtesy: this endpoint is reachable directly, and billing state
        // must never depend on the client having behaved. Taking money for a
        // building no courier visits is the worst version of that bug.
        //
        // An admin recording a payment is exempt: the admin IS the gate, and
        // they may legitimately settle an account while a building is reopened.
        if (!byAdmin) {
          const userSnap = await admin.db.collection("users").doc(uid).get();
          const buildingId = userSnap.exists
            ? ((userSnap.data() as { buildingId?: string }).buildingId ?? "")
            : "";
          if (!buildingId) {
            return NextResponse.json(
              { error: "building_pending" },
              { status: 409 },
            );
          }
          const buildingSnap = await admin.db
            .collection("buildings")
            .doc(buildingId)
            .get();
          // Legacy docs without `status` count as live, as everywhere else.
          const status = buildingSnap.exists
            ? ((buildingSnap.data() as { status?: string }).status ?? "live")
            : null;
          if (status !== "live") {
            return NextResponse.json(
              { error: "building_forming" },
              { status: 409 },
            );
          }
        }

        // 🗓 Does this payment START the visits, or continue them?
        //
        // Both arrive here as the same act, and everything the client is told
        // afterwards depends on the answer. Nobody is walking to their door
        // today if there was no paid month a second ago: a first subscriber
        // has never been visited, and a lapsed one stopped being visited when
        // the month ran out. Either way the service begins tomorrow, and the
        // date is recorded rather than described, so the generator and the
        // message cannot disagree about it.
        //
        // A renewal made while the month is still running restarts nothing, so
        // it keeps whatever start date it already had and says nothing about
        // one. See the founders' instruction of 2026-09-06.
        //
        // ⏸ A PAUSED client is a restart too: nobody has been walking to their
        // door either. And their payment is a resume and a payment in one act,
        // in that order. The pause is credited FIRST, exactly as `resume` would
        // credit it, and the new month is stacked on top of that.
        //
        // This used to read the stored `paidUntil` as if the pause had never
        // happened, add thirty days to it, and then delete `pausedAt` below -
        // the one field the credit could have been computed from. A client six
        // days into a holiday paid for a month and silently lost six days they
        // had already paid for, against the founders' rule that a pause costs
        // nothing. Found by the Codex review of 2026-10-22 (F-02).
        const paused = current?.status === "paused";
        const balance: Subscription | null =
          current && paused
            ? { ...current, paidUntil: resumedPaidUntil(current, now) }
            : current;
        const restarting = !current || paused || !isPaidUp(current, now);
        // What THIS payment starts, if anything...
        const starting = restarting ? serviceStartsOn(now) : undefined;
        // ...and the start date the subscription carries afterwards, which for
        // a plain renewal is the one it already had.
        const startsOn = starting ?? current?.startsOn;
        // Days still owed to the client, pause credit included. When there are
        // any, the new month goes on the end of them; when there are none, it
        // is thirty days from the first visit.
        const stillOwed = !!balance && isPaidUp(balance, now);

        // 💳 The payment itself is still a MOCK: no card is charged. Everything
        // around it (the ledger, the expiry date, the gate) is real, so wiring
        // TBC in later is a change of trigger, not a change of model.
        next = {
          status: "active",
          tbcRecurringId: current?.tbcRecurringId ?? "mock",
          planId: current?.planId ?? PLAN_ID,
          paidMonths: (current?.paidMonths ?? 0) + 1,
          // Thirty days on the end of whatever is still owed, and thirty days
          // from the first day of service when nothing is.
          paidUntil: stillOwed
            ? nextPaidUntil(balance, now)
            : paidUntilFromStart(starting ?? serviceStartsOn(now)),
          lastPaymentAt: nowISO,
          // Firestore rejects an explicit `undefined`, and a legacy renewal
          // that never had a start date must not acquire an empty one.
          ...(startsOn ? { startsOn } : {}),
          ...(byAdmin ? { lastPaymentBy: callerUid } : {}),
        };
        startedOn = starting;
        // ⏪ What this payment is about to overwrite, kept verbatim so it can
        // be put back. NOT recomputed on the way out: `nextPaidUntil` counts
        // thirty days from TODAY when the month had already lapsed, so
        // subtracting thirty afterwards lands on a date that never existed.
        //
        // Its presence is also the permission to undo, and reversing spends
        // it. One payment, one undo, however many times the button is hit.
        //
        // The stored copy drops its OWN undo record. Keeping it would nest a
        // payment inside a payment inside a payment, and a client renewing
        // for two years would eventually hit Firestore's depth limit. One
        // level is all an undo needs: the mistake being corrected is always
        // the one just made.
        const priorDoc = { ...(current ?? {}) } as Partial<Subscription>;
        delete priorDoc.previousBilling;
        const previousBilling = {
          existed: !!current,
          doc: current ? (priorDoc as Subscription) : null,
          at: nowISO,
          by: callerUid,
        };
        // A fresh month means the previous "your month is ending" notice is
        // spent, a payment while paused lifts the pause, and paying again is
        // the plainest possible statement that the client is not leaving.
        write = {
          ...next,
          previousBilling,
          pausedAt: FieldValue.delete(),
          renewalNoticeFor: FieldValue.delete(),
          cancelAtPeriodEnd: FieldValue.delete(),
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
        // `pausedAt` is what makes the pause free: on resume the exact span is
        // added back to `paidUntil`. Without the stamp there is nothing to
        // credit, which is why it is written in the same operation.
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
  // `reverse` is absent on purpose: it returned above, having written its own
  // notification. Excluding it here keeps the compiler checking that every
  // OTHER action still has something to say to the client.
  const EVENT: Record<Exclude<Action, "reverse">, EventInput> = {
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
    resume: { name: "resumed", uid, paidUntil },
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

  return NextResponse.json({ subscription: next });
}
