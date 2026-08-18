import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { formatGeorgianTime } from "@/lib/date";
import { buildEvent } from "@/lib/sms/events";
import { deliverAt } from "@/lib/sms/schedule";
import { notifyUser } from "@/lib/server/notify";
import type { Pickup, User } from "@/types";

export const runtime = "nodejs";

/**
 * Tell a client what happened to today's visit.
 *
 * The courier's screen still writes the pickup itself with the client SDK, as
 * it always has. Only the telling moved here, and only because one of the two
 * outcomes now costs money: an action that spends the balance cannot be
 * triggered by a phone in someone's coat pocket holding nothing but a login.
 *
 * ⚠️ Nothing about the visit is taken from the request body. The caller sends a
 * pickup id and this route reads the document: status, reason, note and owner
 * all come from the database. A courier could otherwise report a failure that
 * did not happen, or attach a note of their own choosing to somebody's phone.
 *
 * Safe to call repeatedly. Both events key on the pickup id, so a courier
 * tapping twice, or a flaky connection retrying, produces one message.
 */

/**
 * How many visits in a row have now failed, this one included.
 *
 * 🚫 The number exists so that only the FIRST failure in a run is texted. A
 * client who has stopped putting packages out - travelling, ill, or quietly
 * finished with us - would otherwise be told every single morning that their
 * empty doorway was empty again. That is the same daily-noise mistake that
 * killed the "visit completed" message, wearing a different hat.
 *
 * Walks BACKWARDS BY DOCUMENT ID rather than querying. A pickup's id is
 * `{uid}_{YYYY-MM-DD}` in UTC, so yesterday's is computable rather than
 * searchable: no composite index, no collection scan, and the same trick the
 * daily generator already relies on for idempotency.
 *
 * A missing day breaks the run on purpose. No pickup means the client was
 * paused or lapsed, and coming back from a pause starts a fresh count.
 */
const LOOKBACK_DAYS = 7;

async function failureStreak(
  db: ReturnType<typeof getAdmin>["db"],
  userId: string,
  dateISO: string,
): Promise<number> {
  const day = new Date(dateISO);
  const refs = [];
  for (let back = 1; back <= LOOKBACK_DAYS; back++) {
    const d = new Date(day);
    d.setUTCDate(d.getUTCDate() - back);
    refs.push(
      db.collection("pickups").doc(`${userId}_${d.toISOString().slice(0, 10)}`),
    );
  }

  const previous = await db.getAll(...refs);
  let streak = 1; // the visit we were called about
  for (const snap of previous) {
    if (!snap.exists) break;
    if ((snap.data() as Pickup).status !== "failed") break;
    streak++;
  }
  return streak;
}

export async function POST(request: Request) {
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

  let callerUid: string;
  try {
    callerUid = (await admin.auth.verifyIdToken(idToken)).uid;
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const db = admin.db;
  const caller = await db.collection("users").doc(callerUid).get();
  const role = caller.exists ? (caller.data() as User).role : null;
  if (role !== "courier" && role !== "admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    pickupId?: string;
  };
  const pickupId = body.pickupId?.trim();
  if (!pickupId) {
    return NextResponse.json({ error: "no_pickup" }, { status: 400 });
  }

  const snap = await db.collection("pickups").doc(pickupId).get();
  if (!snap.exists) {
    return NextResponse.json({ error: "no_such_pickup" }, { status: 404 });
  }
  const pickup = snap.data() as Pickup;

  const now = new Date();
  let event;

  if (pickup.status === "done") {
    event = buildEvent({
      name: "pickup_done",
      uid: pickup.userId,
      pickupId,
      time: formatGeorgianTime(pickup.completedAt ?? now.toISOString()),
    });
  } else if (pickup.status === "failed") {
    event = buildEvent({
      name: "pickup_failed",
      uid: pickup.userId,
      pickupId,
      reason: pickup.failReason ?? "other",
      note: pickup.note,
      streak: await failureStreak(db, pickup.userId, pickup.date),
    });
  } else {
    // Still pending: nothing has happened yet and there is nothing to say.
    return NextResponse.json({ error: "not_finished" }, { status: 409 });
  }

  const result = await notifyUser(db, pickup.userId, {
    ...event,
    scheduledAt: deliverAt(now, event.policy),
  });

  return NextResponse.json(result);
}
