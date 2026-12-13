import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { DAILY_PICKUPS_MONITOR } from "@/lib/sentryOptions";
import { reportError } from "@/lib/server/report";
import { timingSafeEqual } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import {
  daysLeft,
  isPaidUp,
  isVisitDue,
  routeBuildAt,
  serviceDayOnOrAfter,
} from "@/lib/billing";
import { coerceSettings, SETTINGS_DOC } from "@/lib/settings";
import { getAdmin } from "@/lib/firebaseAdmin";
import { buildEvent, type EventInput } from "@/lib/sms/events";
import { notifyUser } from "@/lib/server/notify";
import { UNCLOSED_NOTE } from "@/lib/pickupReasons";
import type { Pickup, Subscription, User } from "@/types";

export const runtime = "nodejs";

/**
 * ⏱ Vercel's default is 10-15 seconds, and this run cannot promise to fit in it.
 *
 * One pass reads `config/app`, every active subscription and every building,
 * then a user and a pickup per subscriber, then the whole of today's route, and
 * only then starts handing messages to SMSOffice - where `TIMEOUT_MS` in
 * `@/lib/server/sms` allows each call ten seconds on its own. A single hung
 * request to Tbilisi was therefore enough to kill the function, and killing it
 * halfway is the expensive failure: the batch may already have committed while
 * the `outbox` had not been sent, so the day exists and nobody was told about
 * it. The cron has no second attempt to fix that with.
 */
export const maxDuration = 300;

/**
 * The daily run: today's route, plus the billing month it depends on.
 *
 * ⏰ This used to be an admin button and nothing else, which made a service
 * that runs 365 days a year depend on a person remembering to press it every
 * morning. Missing a day meant no route for the courier, no expiry detected,
 * and no renewal reminder sent - the whole day silently did not happen.
 *
 * There are now three ways in, all landing on the same idempotent run:
 *
 *   GET  + CRON_SECRET   the scheduled trigger (`vercel.json`, 04:00 UTC =
 *                        08:00 Tbilisi). This is the one that matters.
 *   POST + courier token  a safety net: opening /staff makes sure the day
 *                        exists even if the schedule failed.
 *   POST + admin token    the original button, kept for testing and repair.
 *
 * Running it twice is harmless by construction: a pickup's id is
 * `{userId}_{YYYY-MM-DD}` (UTC), so the second run finds them already there,
 * and `renewalNoticeFor` pins each reminder to the month it belongs to.
 */

/** What one run did. Reported back so a human can confirm it worked. */
export interface DailyRunResult {
  created: number;
  skipped: number;
  expired: number;
  reminded: number;
  /** Visits cancelled because the client paused or lapsed after generation. */
  withdrawn: number;
  /** Yesterday's visits nobody ever closed, written off as `failed`. */
  stale: number;
  /** How many of the above actually reached a phone. */
  texted: number;
}

/**
 * Firestore rejects a WriteBatch over 500 operations, and rejects the WHOLE
 * commit rather than the overflow. One subscriber can cost three writes in a
 * single run (a status update, a notification, a pickup), so the ceiling is
 * roughly 165 subscribers - inside this year's growth plan. Committing in
 * chunks turns that cliff into a straight line.
 */
const BATCH_LIMIT = 400;

/** A batch that commits itself before it can overflow. */
class BatchQueue {
  private batch;
  private ops = 0;

  constructor(private readonly db: Firestore) {
    this.batch = db.batch();
  }

  private async count() {
    if (++this.ops < BATCH_LIMIT) return;
    await this.batch.commit();
    this.batch = this.db.batch();
    this.ops = 0;
  }

  async set(ref: FirebaseFirestore.DocumentReference, data: object) {
    this.batch.set(ref, data);
    await this.count();
  }

  async update(ref: FirebaseFirestore.DocumentReference, data: object) {
    this.batch.update(ref, data);
    await this.count();
  }

  async delete(ref: FirebaseFirestore.DocumentReference) {
    this.batch.delete(ref);
    await this.count();
  }

  async flush() {
    if (this.ops > 0) await this.batch.commit();
  }
}

/** UTC bounds of the given day. Mirrors `dayBoundsUTC` in `@/lib/pickups`,
 *  duplicated on purpose: that module imports the CLIENT Firebase SDK and must
 *  never be pulled into a server route. */
function dayBoundsUTC(day: Date) {
  const start = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
  );
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { startISO: start.toISOString(), endISO: end.toISOString() };
}

// ─────────────────────────────────────────────────────────────────────────────
// Authorisation
// ─────────────────────────────────────────────────────────────────────────────

/** Constant-time comparison, so a wrong secret cannot be guessed by timing. */
function secretMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

type Caller = "cron" | "admin" | "courier";

/**
 * Two ways to prove you may start the day.
 *
 * `CRON_SECRET` is how the scheduler gets in: Vercel sends it as a bearer
 * token on every cron invocation. If the variable is unset, that path simply
 * does not exist and a Firebase ID token is the only way through - unset means
 * closed, never open.
 */
async function authorize(
  request: Request,
  admin: ReturnType<typeof getAdmin>,
): Promise<{ via: Caller } | { error: NextResponse }> {
  const bearer = (request.headers.get("authorization") ?? "")
    .replace(/^Bearer /, "")
    .trim();
  if (!bearer) {
    return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  }

  const secret = process.env.CRON_SECRET?.trim();
  if (secret && secretMatches(bearer, secret)) return { via: "cron" };

  let uid: string;
  try {
    uid = (await admin.auth.verifyIdToken(bearer)).uid;
  } catch {
    return { error: NextResponse.json({ error: "invalid_token" }, { status: 401 }) };
  }

  const me = await admin.db.collection("users").doc(uid).get();
  const role = me.exists ? (me.data() as User).role : null;
  // The courier is allowed in because the safety net lives on their screen:
  // opening /staff must be able to build the day the schedule did not.
  if (role !== "admin" && role !== "courier") {
    return { error: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  }
  return { via: role };
}

// ─────────────────────────────────────────────────────────────────────────────
// The run itself
// ─────────────────────────────────────────────────────────────────────────────

async function runDaily(
  admin: ReturnType<typeof getAdmin>,
  now: Date,
): Promise<DailyRunResult> {
  const db = admin.db;
  const dayKey = now.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
  const dateISO = now.toISOString();

  // ⚙️ The renewal notice window is set by an admin at /admin/settings, so
  // the reminder this run sends has to ask the document rather than a constant
  // compiled in weeks ago. One read a day, and `coerceSettings` guarantees a
  // usable number whatever is stored - a missing document simply yields the
  // value the app shipped with, which is what ran here before.
  //
  // Imported from `@/lib/settings`, which is pure. The Firestore half lives in
  // `settingsStore.ts` and uses the CLIENT SDK; pulling that into this route
  // would take the whole server half of the app down.
  const settingsSnap = await db
    .collection(SETTINGS_DOC.collection)
    .doc(SETTINGS_DOC.id)
    .get();
  const { renewalNoticeDays } = coerceSettings(
    settingsSnap.exists ? settingsSnap.data() : null,
  );

  const activeSubs = await db
    .collection("subscriptions")
    .where("status", "==", "active")
    .get();

  // Which buildings are actually open. An active subscription is not enough on
  // its own: a subscriber can sit in a `forming` building, or - since users may
  // now register against a building that does not exist yet - in no building at
  // all. Either way the courier must not be sent there.
  //
  // Legacy docs saved before `status` existed are treated as live, matching
  // `isBuildingLive` on the client.
  const buildingsSnap = await db.collection("buildings").get();
  const liveBuildings = new Set(
    buildingsSnap.docs
      .filter((b) => (b.data().status ?? "live") === "live")
      .map((b) => b.id),
  );

  let created = 0;
  let skipped = 0;
  let expired = 0;
  let reminded = 0;
  let withdrawn = 0;
  let stale = 0;
  let texted = 0;
  const queue = new BatchQueue(db);

  /** Who is owed a visit today, and who stopped being owed one in this run. */
  const owedToday = new Set<string>();
  const lapsedNow = new Set<string>();

  /**
   * Notifications are COLLECTED here and sent after the batch, not inside it.
   *
   * They used to be plain writes queued alongside the state change that caused
   * them, which was right when the only cost was a document. Now each one may
   * reach an SMS gateway in Tbilisi, and doing that inside the loop would make
   * the courier's route wait on a third party: fifteen lapsed subscribers at a
   * second each is fifteen seconds of a function that has a timeout.
   *
   * So the run does its own work first, commits, and only then talks to anyone
   * else. If every message failed, the day would still be correctly built.
   */
  const outbox: EventInput[] = [];

  for (const sub of activeSubs.docs) {
    const userId = sub.id;
    const subscription = sub.data() as Subscription;

    // 💳 The paid month, checked before anything else. An expired subscriber is
    // marked `past_due` here rather than merely skipped, so the client sees why
    // the visits stopped and the admin sees who to chase. Without this write
    // the lapse would be invisible everywhere the stored status is trusted.
    if (!isPaidUp(subscription, now)) {
      // A client who asked to leave has not "fallen behind": they said so, and
      // the paid month simply ran out. Closing them as `past_due` would put
      // them in the chase-for-money list and send them a notice about renewing,
      // which is the wrong thing to say to someone who already left.
      const leaving = subscription.cancelAtPeriodEnd === true;
      await queue.update(sub.ref, { status: leaving ? "canceled" : "past_due" });
      // `closed` is in-app only and `expired` is not: someone who asked to
      // leave already knows, someone who simply ran out has just lost a service
      // they are still paying attention to. See the catalogue for both.
      outbox.push({
        name: leaving ? "closed" : "expired",
        uid: userId,
        paidUntil: subscription.paidUntil ?? dayKey,
      });
      lapsedNow.add(userId);
      expired++;
      skipped++;
      continue;
    }

    // 🗓 Paid, but not started yet.
    //
    // The activation message names the day the visits begin, and this is the
    // line that makes that sentence true rather than hopeful. Without it a
    // payment recorded before the 08:00 run puts the client on TODAY's route,
    // hours after they were told we would come tomorrow: nobody has left
    // anything at the door, and the courier walks to a doorway for nothing.
    //
    // A string comparison is the whole check: both sides are `YYYY-MM-DD` and
    // that format sorts as dates do.
    //
    // ⚠️ `dayKey` is a UTC date and `startsOn` a Tbilisi one, which is not
    // pedantry in this codebase. They name the same day at every hour this
    // route actually runs: the schedule fires at 04:00 UTC, which is 08:00 in
    // Tbilisi on the same date, and the courier's safety net runs mid-morning.
    // They can only disagree between midnight and 04:00 Tbilisi, when UTC is
    // still on yesterday, and there the comparison errs toward NOT creating a
    // visit. That is the safe direction: a missing row is repaired by the next
    // run, a wrongly-created one sends somebody to a door.
    //
    // Documents from before 2026-09-06 have no `startsOn` and fall straight
    // through, which is right: their service started long ago.
    //
    // The rule itself is `isVisitDue`, shared with the courier's look at
    // tomorrow (`/api/staff/outlook`). Status and payment are already settled
    // by the query and the branch above, so here it decides the start date.
    if (!isVisitDue(subscription, dayKey, now)) {
      skipped++;
      continue;
    }

    // The renewal is manual, so the reminder is the only thing standing between
    // a happy client and a silent lapse. `renewalNoticeFor` pins it to the
    // month it belongs to, so a second run cannot repeat it.
    const left = daysLeft(subscription, now);
    if (
      left !== null &&
      left <= renewalNoticeDays &&
      subscription.paidUntil &&
      subscription.renewalNoticeFor !== subscription.paidUntil &&
      // Not to someone who has already asked to leave. Nudging them to renew
      // is arguing with a decision they have made and told us about.
      subscription.cancelAtPeriodEnd !== true
    ) {
      await queue.update(sub.ref, { renewalNoticeFor: subscription.paidUntil });
      outbox.push({
        name: "renewal_due",
        uid: userId,
        paidUntil: subscription.paidUntil,
        days: left,
      });
      reminded++;
    }

    const pickupRef = db.collection("pickups").doc(`${userId}_${dayKey}`);

    const [userSnap, existing] = await Promise.all([
      db.collection("users").doc(userId).get(),
      pickupRef.get(),
    ]);

    if (!userSnap.exists) {
      skipped++;
      continue;
    }

    const u = userSnap.data() as User;
    if (!u.buildingId || !liveBuildings.has(u.buildingId)) {
      skipped++;
      continue;
    }

    // Paid up and in an open building: a visit is owed whether or not it had
    // already been created, which is what keeps the sweep below from deleting
    // one the earlier run made.
    owedToday.add(userId);

    if (existing.exists) {
      skipped++;
      continue;
    }

    const pickup: Pickup = {
      userId,
      buildingId: u.buildingId,
      addressSnapshot: u.address ?? "",
      date: dateISO,
      status: "pending",
      // 🆕 Day one of a client's first month: the courier brings the 10 bags
      // the business gives every new client. A client coming back after a
      // lapse also starts on `startsOn`, but has paid before and has bags.
      // `serviceDayOnOrAfter`: a start date written as a Sunday (before the
      // rest day existed) still has its first visit on the Monday.
      ...(subscription.startsOn &&
      serviceDayOnOrAfter(subscription.startsOn) === dayKey &&
      (subscription.paidMonths ?? 1) <= 1
        ? { firstVisit: true }
        : {}),
    };
    await queue.set(pickupRef, pickup);
    created++;
  }

  // ── Withdraw visits that stopped being owed after they were created ────────
  //
  // The route is planned in the morning; a client can pause at six in the
  // evening. Nothing used to remove the visit that was already on the list, so
  // the courier walked to a door whose owner had paused and whose portal said
  // so. Both screens were confident and they disagreed.
  //
  // Deliberately conservative: a pickup is withdrawn only when the
  // subscription positively SAYS it is paused, cancelled or overdue. A missing
  // or unreadable subscription leaves the visit alone, because failing to read
  // a document must never be the reason a paying client is skipped.
  const { startISO, endISO } = dayBoundsUTC(now);
  const todaySnap = await db
    .collection("pickups")
    .where("date", ">=", startISO)
    .where("date", "<", endISO)
    .get();

  const STOPPED = new Set(["paused", "canceled", "past_due"]);

  for (const doc of todaySnap.docs) {
    const pickup = doc.data() as Pickup;
    // Only a visit nobody has acted on yet. A completed or failed one is a
    // record of something that really happened and is never touched.
    if (pickup.status !== "pending") continue;
    if (owedToday.has(pickup.userId)) continue;

    let status: string | null = lapsedNow.has(pickup.userId) ? "past_due" : null;
    if (!status) {
      const subSnap = await db
        .collection("subscriptions")
        .doc(pickup.userId)
        .get();
      const subscription = subSnap.exists
        ? (subSnap.data() as Subscription)
        : null;
      status = subscription?.status ?? null;
      // ⏸ Paused after this morning's route was built: today was not
      // credited back (`resumedPaidUntil`), so today's visit is still theirs.
      // Withdrawing it took a paid day with nothing in return.
      if (
        status === "paused" &&
        subscription?.pausedAt &&
        new Date(subscription.pausedAt).getTime() > routeBuildAt(now)
      ) {
        continue;
      }
    }
    if (!status || !STOPPED.has(status)) continue;

    await queue.delete(doc.ref);
    withdrawn++;
  }

  // ── Close yesterday, silently ──────────────────────────────────────────────
  //
  // 🌙 A visit the courier never closed stayed `pending` FOREVER. Nothing else
  // in the product ever revisits a past day: the courier walks today's route,
  // the sweep above only looks at today, and the row simply aged in place.
  //
  // Three things were wrong downstream, and none of them looked like this bug:
  //
  //   · the client's week ribbon in /portal drew an open "waiting" circle
  //     against a day that ended sixteen hours ago, so the screen whose whole
  //     job is "did they come?" answered "still coming".
  //   · `failureStreak` in /api/pickups/notify walks backwards by document id
  //     and breaks on anything that is not `failed`. A stale `pending` broke
  //     the chain, so the streak never grew past 1, so the "only text the
  //     FIRST failure" rule silently stopped working and a client with a run
  //     of failures was texted every single morning.
  //   · every count of a day's outcomes was short by however many nobody had
  //     touched.
  //
  // Written off as `failed`, which is the honest record: the day is over and
  // the visit did not happen. `other` rather than a reason we would be
  // inventing - nobody was at that door to say why.
  //
  // 🔇 SILENT by construction, not by a flag. The client notice for a failed
  // visit is sent by `/api/pickups/notify`, which the COURIER's screen calls;
  // nothing here talks to `notifyUser`, so this cannot text anybody. That
  // matters: the business rule is that we never tell a client something they
  // cannot act on, and "yesterday went unrecorded" is our bookkeeping, not
  // their problem.
  const yesterday = new Date(now);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yBounds = dayBoundsUTC(yesterday);
  const staleSnap = await db
    .collection("pickups")
    .where("date", ">=", yBounds.startISO)
    .where("date", "<", yBounds.endISO)
    .get();

  for (const doc of staleSnap.docs) {
    if ((doc.data() as Pickup).status !== "pending") continue;
    await queue.update(doc.ref, {
      status: "failed",
      failReason: "other",
      note: UNCLOSED_NOTE,
      // The moment we wrote it off, not a time we are pretending somebody was
      // at the door. `completedAt` means "resolved at" for a failure.
      completedAt: dateISO,
    });
    stale++;
  }

  await queue.flush();

  // ── Now, and only now, talk to the outside world ───────────────────────────
  //
  // Committed state first, messages second. `allSettled` because one client's
  // unusable phone number must not stop the notice going to the next one, and
  // small chunks because the provider's rate limit is not documented and a
  // hundred simultaneous requests is not a polite way to discover it.
  const CONCURRENCY = 5;
  for (let i = 0; i < outbox.length; i += CONCURRENCY) {
    const results = await Promise.allSettled(
      outbox.slice(i, i + CONCURRENCY).map((input) => {
        const event = buildEvent(input);
        return notifyUser(db, input.uid, event, now);
      }),
    );
    for (const r of results) {
      if (r.status === "fulfilled" && r.value.sms === "sent") texted++;
    }
  }

  return { created, skipped, expired, reminded, withdrawn, stale, texted };
}

// ─────────────────────────────────────────────────────────────────────────────
// Handlers
// ─────────────────────────────────────────────────────────────────────────────

async function handle(request: Request) {
  let admin: ReturnType<typeof getAdmin>;
  try {
    admin = getAdmin();
  } catch (e) {
    reportError(e, "pickups", { what: "server_misconfigured" });
    return NextResponse.json(
      { error: "server_misconfigured", detail: (e as Error).message },
      { status: 500 },
    );
  }

  const auth = await authorize(request, admin);
  if ("error" in auth) return auth.error;

  // 🌙 Before 08:00 Tbilisi only the schedule may build a day. The courier's
  // safety net fires whenever /staff is opened, and opened at 00:10 or 06:30
  // it ran the whole morning early: expiry and renewal texts to sleeping
  // clients, and (before 04:00, while UTC is still on yesterday) a pass over
  // the wrong day. Nothing is owed before 08:00, so there is nothing to repair.
  const now = new Date();
  if (auth.via !== "cron" && now.getTime() < routeBuildAt(now)) {
    return NextResponse.json({ skipped: "before_route_build", via: auth.via });
  }

  // ⏰ Only the SCHEDULED run is a check-in. The courier's safety net and the
  // admin's call build the same day, but on no schedule: counted as
  // check-ins they would hide a missed 08:00 run behind a courier who
  // happened to open /staff at 09:30.
  const run = () => runDaily(admin, now);
  try {
    const result =
      auth.via === "cron"
        ? await Sentry.withMonitor(DAILY_PICKUPS_MONITOR.slug, run, DAILY_PICKUPS_MONITOR.config)
        : await run();
    return NextResponse.json({ ...result, via: auth.via });
  } catch (e) {
    reportError(e, "pickups", { what: "run_failed", via: auth.via });
    return NextResponse.json(
      { error: "run_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }
}

/** The scheduled trigger. Vercel Cron always calls with GET. */
export async function GET(request: Request) {
  return handle(request);
}

/** The admin button and the courier's safety net. */
export async function POST(request: Request) {
  return handle(request);
}
