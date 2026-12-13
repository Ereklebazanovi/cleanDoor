/**
 * The event catalogue — every notification this product can send, in one place.
 *
 * PURE: no Firebase, no provider, no clock of its own. It turns a thing that
 * happened into the exact words a client will read, and nothing else.
 *
 * 📣 This file is the answer to "which events cost money". A route says what
 * happened; this decides whether that fact is worth a text message. When the
 * business changes its mind about an event, the change is one field here, not
 * an audit of five API routes.
 *
 * ✍️ It is also where the texts live, deliberately close together. They are
 * read as a set by whoever approves them, and `tests/events.test.mjs` measures
 * every one of them at its longest possible substitution. 70 UTF-16 units is
 * one SMS; 71 is two, and two is double the money for the same sentence.
 *
 * Rule the catalogue was built on (decided 2026-08-18):
 *
 *   SMS is for facts that live OUTSIDE the app. If the client pressed the
 *   button themselves a second ago, they know. If it is written in the app and
 *   they will open it anyway, the free channel is enough. Spend a message only
 *   when not knowing would cost them money or service.
 */
import { formatPaidUntil, formatTetri } from "@/lib/billing";
import { formatGeorgianDayKeyFrom } from "@/lib/date";
import { FAIL_REASON_LABEL } from "@/lib/pickupReasons";
import type { NotificationType, PickupFailReason } from "@/types";

/**
 * One rendered event, ready for `notifyUser`.
 *
 * Mirrors `NotifyEvent` in `@/lib/server/notify`, declared here instead of
 * imported so this module stays free of anything that touches firebase-admin.
 */
export interface BuiltEvent {
  code: string;
  type: NotificationType;
  inApp: string;
  /** `null` means in-app only. That is a decision, never an oversight. */
  sms: string | null;
  key: string;
  urgent?: boolean;
  /* ⏰ `policy` ("immediate" | "midday") lived here until 2026-09-07, with
     `@/lib/sms/schedule` behind it: nothing was delivered between 21:00 and
     09:00, and anything the daily run produced was held until noon.

     Deleted by business decision, and the reason is stronger than the
     rule was. In production the hold protected nobody. Visit and package
     messages fire between 10:00 and 12:00; the renewal reminder comes off an
     08:00 cron. The ONLY message that can land at night is a payment receipt,
     which is the one message a client is awake and actively waiting for, and
     holding that until nine the next morning is the opposite of the service.

     What it did do was catch us: a test run at three in the morning arrived
     as three messages stacked at 09:00, which reads as a broken system rather
     than a considerate one. Every message now goes the moment it is real. */
}

/**
 * Cut a name or an address down to a fixed number of billable units.
 *
 * ✂️ The only place in this catalogue where text arrives from OUTSIDE it. Every
 * other message is built from dates, counts and words written here, so its
 * longest possible form is knowable and the test measures it. A person's name
 * and the address they typed have no such ceiling: somebody can register as
 * anything, and the message an admin gets must still be one SMS.
 *
 * So the budget is spent explicitly rather than discovered at the gateway:
 * 13 units of label, 30 of address, 3 of separator, 22 of name, which is 68 of
 * the 70 available.
 *
 * ✂️ The first real test still arrived cut off, and the fix was NOT more
 * clipping or a dictionary of abbreviations. The caller was sending the whole
 * lead address, flat number included, and "ბინა 5 სადარბაზო 4" is 21 units
 * answering a question nobody asked: an admin reading this is deciding which
 * BUILDING to create. `/api/register/notify` now sends the building half alone
 * (`splitRequest`), which fits with room to spare. Abbreviating "სადარბაზო" to
 * "სად." would have saved units by inventing a second spelling of an address
 * the admin also reads on screen, to rescue a field that should not have been
 * in the message at all.
 *
 * The ellipsis is the single character U+2026, not three dots, so a truncated
 * message does not silently cost two more units than the budget allows.
 */
function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

/** Everything that can happen to one person. */
export type EventInput =
  // ── Billing, from the daily run ────────────────────────────────────────────
  | { name: "renewal_due"; uid: string; paidUntil: string; days: number }
  | { name: "expired"; uid: string; paidUntil: string }
  | { name: "closed"; uid: string; paidUntil: string }
  // ── Billing, from /api/subscription ────────────────────────────────────────
  | { name: "activated"; uid: string; paidUntil: string; startsOn: string }
  /**
   * `startsOn` only when the visits had actually stopped: a renewal made mid
   * month restarts nothing, and telling somebody their service "begins on the
   * 7th" while the courier is at their door every morning is a worse message
   * than saying nothing.
   */
  | { name: "payment"; uid: string; paidUntil: string; startsOn?: string }
  | { name: "payment_reversed"; uid: string; at: string }
  /**
   * Days an admin gave back. `creditId` is the `credits/{autoId}` entry the
   * route wrote, so two credits on one account are two messages and a retry
   * of the same one is a single message.
   */
  /**
   * Money sent back to the card by an admin (`/api/payments/refund`).
   * `refundId` is the `refunds/{autoId}` entry, so each refund is told once.
   */
  | {
      name: "refunded";
      uid: string;
      amountTetri: number;
      paidUntil: string;
      /** Every day of a month that had not started was refunded. */
      ended?: boolean;
      refundId: string;
    }
  | {
      name: "credited";
      uid: string;
      days: number;
      paidUntil: string;
      creditId: string;
    }
  | { name: "paused"; uid: string; at: string }
  | {
      name: "resumed";
      uid: string;
      paidUntil: string;
      /** The day the visits restart (the next service day), when they do. */
      startsOn?: string;
    }
  | { name: "canceling"; uid: string; paidUntil: string }
  | { name: "uncanceling"; uid: string; paidUntil: string }
  // ── Operations ────────────────────────────────────────────────────────────
  | { name: "building_open"; uid: string; buildingId: string }
  | { name: "pickup_done"; uid: string; pickupId: string; time: string }
  | {
      name: "pickup_failed";
      uid: string;
      pickupId: string;
      reason: PickupFailReason;
      note?: string;
      /**
       * How many visits in a row have now failed, this one included.
       *
       * Only the FIRST earns a message. A client who has stopped leaving
       * packages out - away, ill, or simply done with the service - would
       * otherwise be told about it every single morning, which is the same
       * daily-noise mistake that killed the "visit completed" text.
       */
      streak: number;
    }
  | { name: "bags_dispatched"; uid: string; requestId: string }
  // ── Staff ──────────────────────────────────────────────────────────────────
  /**
   * Somebody registered. `uid` is the ADMIN being told, not the person who
   * signed up - that one is `newUserId`, which also keys the message so every
   * admin is told once per registration however many times the client's
   * browser retries.
   */
  | {
      name: "registered";
      uid: string;
      newUserId: string;
      /** The new client's name. */
      who: string;
      /** Their building, or the address they typed when it was not listed. */
      where: string;
    };

export type EventName = EventInput["name"];

/** Portal link, short enough to survive inside a 70-character message. */
const PORTAL = "cleandoor.ge/portal";

/**
 * Render one event.
 *
 * ⚠️ The `key` of every event must contain everything that makes it unique and
 * NOTHING that changes between two runs of the same event. A timestamp in a key
 * silently disables idempotency, and the symptom is a client charged twice in
 * attention: the same sentence, twice, hours apart.
 */
export function buildEvent(e: EventInput): BuiltEvent {
  switch (e.name) {
    // ─────────────────────────────────────────────────────────────────────────
    // Billing. The only three events where silence costs the client money.
    // ─────────────────────────────────────────────────────────────────────────

    case "renewal_due":
      return {
        code: "rnw",
        type: "subscription",
        // The last line in the product still selling an evening service.
        // The visits moved to 10:00-12:00; this went on saying otherwise to
        // the one person who would notice, on the message that asks them for
        // money.
        inApp: `გამოწერის ვადა იწურება ${formatPaidUntil(e.paidUntil, "on")}. განაახლეთ, რომ ვიზიტები არ შეწყდეს.`,
        // A nudge, not a fact about their account, so it does not force its way
        // through a block the subscriber chose to set.
        sms: `გამოწერის ვადა ${e.days} დღეში იწურება. განახლება: ${PORTAL}`,
        // Pinned to the month it belongs to: the same paid month can never
        // produce a second reminder however many times the run repeats.
        key: `rnw_${e.uid}_${e.paidUntil}`,
      };

    case "expired":
      return {
        code: "exp",
        type: "subscription",
        inApp:
          "გამოწერის ვადა ამოიწურა. ვიზიტები დროებით შეჩერებულია, განახლება ერთი ღილაკითაა შესაძლებელი.",
        sms: `გამოწერის ვადა ამოიწურა. ვიზიტები შეჩერდა: ${PORTAL}`,
        key: `exp_${e.uid}_${e.paidUntil}`,
        // The service has actually stopped. That is a fact about the client's
        // own account, not marketing, and it goes through a block.
        urgent: true,
      };

    case "closed":
      return {
        code: "cls",
        type: "subscription",
        inApp:
          "გამოწერა დასრულდა. მადლობა ნდობისთვის, დაბრუნება ნებისმიერ დროს შეგიძლიათ.",
        // 🚫 They asked to leave and we confirmed it at the time. Texting
        // someone about a decision they already made and told us about is
        // arguing with them at our own expense.
        sms: null,
        key: `cls_${e.uid}_${e.paidUntil}`,
      };

    // ─────────────────────────────────────────────────────────────────────────
    // Payment. Under Plan B the client transfers money and a human records it
    // afterwards, so the confirmation is a RECEIPT for money already sent - the
    // one message a client is actively waiting for.
    // ─────────────────────────────────────────────────────────────────────────

    case "activated":
      return {
        code: "act",
        type: "subscription",
        inApp: `გამოწერა გააქტიურდა ✅ მომსახურება ${formatGeorgianDayKeyFrom(e.startsOn)} ჩაირთვება, ორშაბათიდან შაბათის ჩათვლით, 10:00-12:00. ვადა: ${formatPaidUntil(e.paidUntil)}.`,
        // 🗓 A date and not "tomorrow", by the business decision of
        // 2026-09-06. The word was a guess dressed as a fact: nothing in the
        // system knew when the first visit would be, and at half past midnight
        // "tomorrow" is not even a guess. The date now comes from `startsOn`,
        // which the daily generator obeys, so the sentence is a rule rather
        // than a promise somebody typed.
        //
        // The visit window is spelled out because this is the first one: it is
        // the only time a subscriber does not yet know when to expect us.
        sms: `მომსახურება ${formatGeorgianDayKeyFrom(e.startsOn)} ჩაირთვება. ორშ-შაბ, 10:00-12:00.`,
        key: `act_${e.uid}_${e.paidUntil}`,
      };

    case "payment":
      return {
        code: "pay",
        type: "subscription",
        inApp: e.startsOn
          ? `თვე განახლდა ✅ ვიზიტები ${formatGeorgianDayKeyFrom(e.startsOn)} განახლდება. ვადა: ${formatPaidUntil(e.paidUntil)}.`
          : `თვე განახლდა ✅ სერვისი აქტიურია ${formatPaidUntil(e.paidUntil, "until")}.`,
        // 📌 "ვადა: 28 სექტემბერი" and not "28 სექტემბრამდე" on purpose: the
        // stored month names are nominative, and a colon takes them unchanged.
        // Declining them in code would be a grammar engine nobody asked for.
        // (`MONTHS_FROM` in `@/lib/date` is twelve literals for the one
        // sentence that needs the ablative, not a rule for making them.)
        //
        // 🗓 The branch is the difference between a renewal and a RESTART. Both
        // arrive as a payment, but one of them follows days with no visits, and
        // the only question that client has is when we come back. Saying it to
        // the other one would be alarming: their service never stopped.
        sms: e.startsOn
          ? `გადახდა დაფიქსირდა. ვიზიტები ${formatGeorgianDayKeyFrom(e.startsOn)} განახლდება.`
          : `გადახდა დაფიქსირდა. სერვისი აქტიურია. ვადა: ${formatPaidUntil(e.paidUntil)}.`,
        key: `pay_${e.uid}_${e.paidUntil}`,
        // A receipt for money the client has already handed over. If anything
        // in this product earns the right to pass a block, it is this.
        urgent: true,
      };

    case "payment_reversed":
      return {
        code: "rev",
        type: "subscription",
        inApp:
          "გადახდის ჩანაწერი გაუქმდა. თუ თანხა ნამდვილად გადარიცხეთ, დაგვიკავშირდით.",
        // 🔇 In-app only, and this is the one case where silence is the kind
        // thing. A reversal almost always means an admin clicked the wrong
        // row, so the person about to be corrected is someone who never paid
        // and just received a text saying they had. A second message about
        // the first is noise stacked on a mistake; whoever genuinely needs
        // telling gets a phone call from a human.
        sms: null,
        // Keyed on the instant of the reversal: two corrections on the same
        // account are two separate events and both belong in the feed.
        key: `rev_${e.uid}_${e.at}`,
      };

    case "refunded": {
      // A refund that took the whole unstarted month ends the subscription;
      // "ვადა: today" under it read as a mistake (audit, texts table).
      const text = e.ended
        ? `თქვენს ბარათზე დაბრუნდა ${formatTetri(e.amountTetri)} ₾. გამოწერა შეწყდა.`
        : `თქვენს ბარათზე დაბრუნდა ${formatTetri(e.amountTetri)} ₾. გამოწერის ვადა: ${formatPaidUntil(e.paidUntil)}.`;
      return {
        code: "rfd",
        type: "subscription",
        inApp: text,
        // 💸 By text as well. Money arriving on a card is a fact that lives
        // OUTSIDE the app, on a bank statement, and a client who sees it
        // there with no word from us has a reason to call the bank first.
        sms: text,
        key: `rfd_${e.uid}_${e.refundId}`,
      };
    }

    case "credited":
      return {
        code: "crd",
        type: "subscription",
        inApp: `გამოწერას დაემატა ${e.days} დღე. ახალი ვადა: ${formatPaidUntil(e.paidUntil)}.`,
        // 🔇 In-app only. Good news about their own account, but nothing they
        // must act on and nothing lost by reading it the next time they open
        // the app; the rule this catalogue was built on spends a message only
        // when not knowing would cost the client money or service.
        sms: null,
        key: `crd_${e.uid}_${e.creditId}`,
      };

    // ─────────────────────────────────────────────────────────────────────────
    // 🚫 Silent by design. Every one of these is something the client did
    // themselves, in the app, one second earlier, and was shown a confirmation
    // for. A text would tell them what they just typed.
    // ─────────────────────────────────────────────────────────────────────────

    case "paused":
      return {
        code: "pau",
        type: "subscription",
        inApp:
          "სერვისი შეჩერდა 🌙 დაბრუნებისას ერთი ღილაკით გააგრძელებთ, პაუზის დღეები კი ვადას დაემატება.",
        sms: null,
        key: `pau_${e.uid}_${e.at}`,
      };

    case "resumed":
      return {
        code: "res",
        type: "subscription",
        // 🗓 A date, not "tomorrow": resumed on a Saturday, we are back on Monday.
        inApp: e.startsOn
          ? `სერვისი გაგრძელდა ✅ ${formatGeorgianDayKeyFrom(e.startsOn)} ისევ მოვალთ, ორშაბათიდან შაბათის ჩათვლით. ვადა: ${formatPaidUntil(e.paidUntil)}.`
          : `სერვისი გაგრძელდა ✅ ვადა: ${formatPaidUntil(e.paidUntil)}.`,
        sms: null,
        key: `res_${e.uid}_${e.paidUntil}`,
      };

    case "canceling":
      return {
        code: "can",
        type: "subscription",
        inApp: `გამოწერა აღარ განახლდება. ვიზიტები ${formatPaidUntil(e.paidUntil, "until")} ჩვეულებრივ გაგრძელდება.`,
        sms: null,
        key: `can_${e.uid}_${e.paidUntil}`,
      };

    case "uncanceling":
      return {
        code: "unc",
        type: "subscription",
        inApp: `გამოწერა გრძელდება ✅ ვადა: ${formatPaidUntil(e.paidUntil)}.`,
        sms: null,
        key: `unc_${e.uid}_${e.paidUntil}`,
      };

    // ─────────────────────────────────────────────────────────────────────────
    // Operations
    // ─────────────────────────────────────────────────────────────────────────

    case "building_open":
      return {
        code: "bop",
        type: "waitlist",
        inApp:
          "თქვენი კორპუსი გაიხსნა 🎉 საკმარისი მეზობელი შეიკრიბა და სერვისის ჩართვა უკვე შეგიძლიათ.",
        // 💰 The highest-value message in the catalogue: it is what turns a
        // name on a waiting list into a paying subscriber. These people
        // registered weeks ago and are certainly not opening the app today.
        sms: `თქვენი კორპუსი გაიხსნა. სერვისის ჩართვა: ${PORTAL}`,
        // Per building, per person. Reopening a building that was closed by
        // mistake will not text the same neighbours twice.
        key: `bop_${e.uid}_${e.buildingId}`,
      };

    case "pickup_done":
      return {
        code: "pkd",
        type: "pickup_done",
        inApp: `ვიზიტი შესრულებულია ${e.time}-ზე`,
        // 🚨 NEVER. At a hundred subscribers this is roughly 3000 messages a
        // month, about 90 GEL, to tell people something they already know: the
        // space outside their door is tidy and they can see it. The business
        // killed it on 2026-08-18 and it is `null` here so that no future
        // wiring can switch it back on by accident.
        sms: null,
        key: `pkd_${e.pickupId}`,
      };

    case "pickup_failed": {
      const note = e.note?.trim();
      return {
        code: "pkf",
        type: "pickup_failed",
        inApp: `დღეს ვიზიტი ვერ შესრულდა: ${FAIL_REASON_LABEL[e.reason]}${note ? ` · „${note}“` : ""}`,
        // Only the first of a run. See `streak` on the input type: telling
        // someone every morning that their empty doorway was empty again is
        // the daily-noise mistake, wearing a different hat.
        sms:
          e.streak === 1
            ? `დღეს ვიზიტი ვერ შესრულდა. დეტალები: ${PORTAL}`
            : null,
        // Keyed on the visit, so a courier tapping twice sends one message.
        key: `pkf_${e.pickupId}`,
      };
    }

    case "bags_dispatched":
      return {
        code: "bag",
        type: "bags",
        inApp: "ახალი პაკეტები კართან დაგიტოვეთ.",
        // 📦 A RECEIPT, not a promise, and that is the whole of the 2026-09-06
        // change. It used to say the set was "on its way" and that the courier
        // would bring it, and an admin at a desk sent it: the one thing it
        // asserted, that somebody was carrying packages, was the one thing
        // nobody had done. It now fires when the courier closes the request at
        // the door, so it can only report what has already happened.
        //
        // The client is not left in silence in between: the portal reads
        // "მოთხოვნა მიღებულია" from the moment they press the button, and that
        // is what answers the question they actually asked.
        sms: "ახალი პაკეტები კართან დაგიტოვეთ.",
        key: `bag_${e.requestId}`,
      };

    // ─────────────────────────────────────────────────────────────────────────
    // Staff. Addressed to an admin, never to a client.
    // ─────────────────────────────────────────────────────────────────────────

    case "registered":
      return {
        code: "reg",
        type: "staff",
        // The full text, because a screen has no 70-unit budget.
        inApp: `ახალი რეგისტრაცია: ${e.who} · ${e.where}`,
        /**
         * 🧑‍💼 One of the few outgoing texts that is worth its 3 tetri.
         *
         * A registration is somebody asking to become a paying client, and
         * under Plan B NOTHING happens until an admin records their payment by
         * hand. Before this event the only way to find out was to open the
         * panel and look, so a person who signed up on a Friday evening waited
         * until somebody happened to check. The message is the difference
         * between a client served the same day and one left wondering.
         *
         * The address is in it deliberately. Where they live decides whether
         * this is a client we can serve at all, a neighbour who tips a closed
         * building over its threshold, or a new address to create - and an
         * admin can tell which from the phone, without opening anything.
         */
        // Address FIRST. It is the half an admin acts on, and putting it in
        // front means the clip, if it ever bites, eats a surname rather than a
        // street. The name is only there so they know who to ring, and the
        // phone number is in the panel either way.
        sms: `რეგისტრაცია: ${clip(e.where, 30)} · ${clip(e.who, 22)}`,
        /**
         * Per registration AND per admin.
         *
         * ⚠️ The admin's uid is not decoration. `key` becomes the reference
         * that the at-most-once lock is taken on, so keying on the new account
         * alone would let the FIRST admin's message claim it and every other
         * admin would be silently deduplicated away. Retries and double submits
         * are still collapsed, which is the part that matters.
         */
        key: `reg_${e.newUserId}_${e.uid}`,
      };
  }
}

/**
 * Every event name, for the test that measures all of their texts.
 * Kept beside the catalogue so a new event cannot be added without the length
 * guard noticing it.
 */
export const EVENT_NAMES: EventName[] = [
  "renewal_due",
  "expired",
  "closed",
  "activated",
  "payment",
  "payment_reversed",
  "refunded",
  "credited",
  "paused",
  "resumed",
  "canceling",
  "uncanceling",
  "building_open",
  "pickup_done",
  "pickup_failed",
  "bags_dispatched",
  "registered",
];
