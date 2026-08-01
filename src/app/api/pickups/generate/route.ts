import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import type { Pickup, User } from "@/types";

export const runtime = "nodejs";

/**
 * Admin-triggered daily pickup generator (the seam a scheduled Cloud Function
 * will later fill). Creates one `pending` pickup per active subscriber for
 * today. Idempotent: the pickup id is `{userId}_{YYYY-MM-DD}` (UTC), so
 * re-running skips users who already have today's pickup.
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
  const batch = admin.db.batch();

  for (const sub of activeSubs.docs) {
    const userId = sub.id;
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
  return NextResponse.json({ created, skipped });
}
