import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { courierView, mayReadDayAccess, type CourierAccess } from "@/lib/access";
import type { User } from "@/types";

export const runtime = "nodejs";
/** Codes change; a cached answer would send a courier to a door with an old one. */
export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 🔑 How to get into each entrance on one day's route, for the courier's screen.
 *
 * Server-side, and that is the point. The codes live on the clients' own
 * profiles, which a courier may not read (closed on 2026-10-26: any courier
 * login could otherwise download the whole client list). This hands over the
 * entrances of ONE day's visits, keyed by visit, and only today's to a
 * courier (`mayReadDayAccess`). An admin may look at any day.
 *
 * Read live from the profiles rather than copied onto each visit at 08:00, so
 * a code a client corrects at 09:30 reaches the courier at 10:00, and no visit
 * document keeps a door code for the months it stays in the history.
 *
 * GET ?day=YYYY-MM-DD → { access: { [pickupId]: CourierAccess | null } }
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const day = new URL(request.url).searchParams.get("day") ?? "";
  if (!DAY.test(day)) {
    return NextResponse.json({ error: "bad_day" }, { status: 400 });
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
  if (!mayReadDayAccess(role, day)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  // The same bounds the courier's screen subscribes with (`dayBoundsUTC`).
  const start = `${day}T00:00:00.000Z`;
  const end = new Date(Date.parse(start) + 24 * 3600 * 1000).toISOString();
  const visits = await admin.db
    .collection("pickups")
    .where("date", ">=", start)
    .where("date", "<", end)
    .get();

  const userIds = [...new Set(visits.docs.map((d) => d.data().userId as string))]
    .filter(Boolean);
  const profiles = userIds.length
    ? await admin.db.getAll(
        ...userIds.map((id) => admin.db.collection("users").doc(id)),
      )
    : [];
  const byUser = new Map(
    profiles.map((p) => [p.id, courierView((p.data() as User | undefined)?.access)]),
  );

  const access: Record<string, CourierAccess | null> = {};
  for (const v of visits.docs) {
    access[v.id] = byUser.get(v.data().userId as string) ?? null;
  }
  return NextResponse.json(
    { access },
    { headers: { "Cache-Control": "no-store" } },
  );
}
