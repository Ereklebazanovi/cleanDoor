import { NextResponse } from "next/server";
import { daysLeft, formatPaidUntil, isPaidUp, RENEWAL_NOTICE_DAYS } from "@/lib/billing";
import { getAdmin } from "@/lib/firebaseAdmin";
import type { AppNotification, Pickup, Subscription, User } from "@/types";

export const runtime = "nodejs";

/**
 * Admin-triggered daily pickup generator (the seam a scheduled Cloud Function
 * will later fill). Creates one `pending` pickup per active subscriber for
 * today. Idempotent: the pickup id is `{userId}_{YYYY-MM-DD}` (UTC), so
 * re-running skips users who already have today's pickup.
 *
 * 💳 It is also where the billing month is enforced, for one reason: nothing
 * else runs on a schedule. A subscription cannot notice its own expiry, so an
 * `active` document quietly outlives its payment until something looks at it.
 * The daily run is that something. It flips lapsed subscriptions to `past_due`
 * before planning the route, and warns the ones about to lapse.
 */
export async function POST(request: Request) {
  const token = (request.headers.get("authorization") ?? "").replace(
    /^Bearer /,
    "",
  );
  if (!token) {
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

  let uid: string;
  try {
    uid = (await admin.auth.verifyIdToken(token)).uid;
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const me = await admin.db.collection("users").doc(uid).get();
  if (!me.exists || (me.data() as User).role !== "admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
  const dateISO = now.toISOString();

  const activeSubs = await admin.db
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
  const buildingsSnap = await admin.db.collection("buildings").get();
  const liveBuildings = new Set(
    buildingsSnap.docs
      .filter((b) => (b.data().status ?? "live") === "live")
      .map((b) => b.id),
  );

  let created = 0;
  let skipped = 0;
  let expired = 0;
  let reminded = 0;
  const batch = admin.db.batch();

  /** Queue an in-app notification inside the same batch as the state change. */
  const queueNotification = (
    userId: string,
    body: AppNotification["body"],
  ) => {
    const notification: AppNotification = {
      userId,
      type: "subscription",
      body,
      createdAt: dateISO,
      read: false,
    };
    batch.set(admin.db.collection("notifications").doc(), notification);
  };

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
      batch.update(sub.ref, {
        status: leaving ? "canceled" : "past_due",
      });
      queueNotification(
        userId,
        leaving
          ? "გამოწერა დასრულდა. მადლობა ნდობისთვის, დაბრუნება ნებისმიერ დროს შეგიძლიათ."
          : "გამოწერის ვადა ამოიწურა. ვიზიტები დროებით შეჩერებულია, განახლება ერთი ღილაკითაა შესაძლებელი.",
      );
      expired++;
      skipped++;
      continue;
    }

    // The renewal is manual, so the reminder is the only thing standing between
    // a happy client and a silent lapse. `renewalNoticeFor` pins it to the
    // month it belongs to, so the daily run cannot repeat it every morning.
    const left = daysLeft(subscription, now);
    if (
      left !== null &&
      left <= RENEWAL_NOTICE_DAYS &&
      subscription.paidUntil &&
      subscription.renewalNoticeFor !== subscription.paidUntil &&
      // Not to someone who has already asked to leave. Nudging them to renew
      // is arguing with a decision they have made and told us about.
      subscription.cancelAtPeriodEnd !== true
    ) {
      batch.update(sub.ref, { renewalNoticeFor: subscription.paidUntil });
      queueNotification(
        userId,
        `გამოწერის ვადა იწურება ${formatPaidUntil(subscription.paidUntil)}-ს. განაახლეთ, რომ საღამოს სიმშვიდე არ შეწყდეს.`,
      );
      reminded++;
    }

    const pickupRef = admin.db.collection("pickups").doc(`${userId}_${dayKey}`);

    const [userSnap, existing] = await Promise.all([
      admin.db.collection("users").doc(userId).get(),
      pickupRef.get(),
    ]);

    if (!userSnap.exists || existing.exists) {
      skipped++;
      continue;
    }

    const u = userSnap.data() as User;
    if (!u.buildingId || !liveBuildings.has(u.buildingId)) {
      skipped++;
      continue;
    }

    const pickup: Pickup = {
      userId,
      buildingId: u.buildingId,
      addressSnapshot: u.address ?? "",
      date: dateISO,
      status: "pending",
    };
    batch.set(pickupRef, pickup);
    created++;
  }

  await batch.commit();
  return NextResponse.json({ created, skipped, expired, reminded });
}
