import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { isVisitDue, serviceStartsOn } from "@/lib/billing";
import type { DayOutlook, OutlookBuilding, Subscription, User } from "@/types";

export const runtime = "nodejs";
/** A forecast of tomorrow, as of now; nothing here may be cached. */
export const dynamic = "force-dynamic";

/**
 * 🚚 Tomorrow, for the courier: how many doors, in which buildings.
 *
 * Asked for by the user on 2026-10-24, walking the courier's screen on a day
 * with nothing on it: "სრული სიცარიელეა". An empty today is the normal state
 * between the end of one round and the next morning, and it said nothing at
 * all about what was coming.
 *
 * A FORECAST, not the route. The route is built at 08:00 by the daily run and
 * can still differ: somebody may pause tonight, an admin may open a building
 * tomorrow morning. Counted with the very rule that run uses (`isVisitDue`,
 * judged at 08:00 tomorrow), so the two only part ways when something really
 * changes in between.
 *
 * Server-side because a courier may not read subscriptions, and should not:
 * they need a count of doors, not anybody's billing.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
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

  let uid: string;
  try {
    uid = (await admin.auth.verifyIdToken(idToken)).uid;
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }
  const me = await admin.db.collection("users").doc(uid).get();
  const role = me.exists ? (me.data() as User).role : null;
  if (role !== "courier" && role !== "admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const now = new Date();
  // 🗓 The next day WITH visits: on a Saturday that is Monday, not Sunday.
  const date = serviceStartsOn(now);
  // 08:00 in Tbilisi, when the daily run builds that day.
  const builtAt = new Date(`${date}T04:00:00.000Z`);

  const [subsSnap, buildingsSnap] = await Promise.all([
    admin.db.collection("subscriptions").where("status", "==", "active").get(),
    admin.db.collection("buildings").get(),
  ]);

  const due = subsSnap.docs.filter((d) =>
    isVisitDue(d.data() as Subscription, date, builtAt),
  );
  const users = due.length
    ? await admin.db.getAll(
        ...due.map((d) => admin.db.collection("users").doc(d.id)),
      )
    : [];

  // Open buildings only, legacy documents without a status counting as open:
  // the same line the daily run draws.
  const live = new Map(
    buildingsSnap.docs
      .filter((b) => (b.data().status ?? "live") === "live")
      .map((b) => [b.id, b.data() as { name?: string; courierId?: string }]),
  );

  const counts = new Map<string, number>();
  for (const u of users) {
    const buildingId = u.exists ? (u.data() as User).buildingId : "";
    if (buildingId && live.has(buildingId)) {
      counts.set(buildingId, (counts.get(buildingId) ?? 0) + 1);
    }
  }

  const buildings: OutlookBuilding[] = [...counts]
    .map(([id, count]) => ({
      id,
      name: live.get(id)?.name ?? "-",
      count,
      courierId: live.get(id)?.courierId ?? null,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const outlook: DayOutlook = {
    date,
    visits: buildings.reduce((n, b) => n + b.count, 0),
    buildings,
  };
  return NextResponse.json(outlook);
}
