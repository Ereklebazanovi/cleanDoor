import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { buildEvent } from "@/lib/sms/events";
import { notifyUser } from "@/lib/server/notify";
import { AUDIT_TEXT } from "@/lib/audit";
import { recordAudit } from "@/lib/server/audit";
import type { Subscription, User } from "@/types";

export const runtime = "nodejs";

/**
 * Open a building, and tell the neighbours who have been waiting for it.
 *
 * 💰 The highest-value message this product sends. These people registered
 * weeks ago, were told their building was still forming, and have had no reason
 * to open the app since. The text is what turns a name on a waiting list into a
 * paying subscriber, and it is the whole reason the density model works.
 *
 * ⚠️ Moved off the client deliberately. The admin screen used to flip the status
 * with the browser SDK and then broadcast in-app notifications from the same
 * place. That was fine when a notification was a free document. It is not fine
 * now: an action that spends money must not be triggerable from a browser, and
 * the list of who is owed a message must be computed from the database rather
 * than from whatever the admin's screen happened to have loaded.
 *
 * 🚫 The free-text broadcast on the density screen stays in-app only and is NOT
 * routed through here. Its length is whatever an admin types, and a Georgian
 * paragraph is three messages per neighbour; a channel that bills by the
 * character cannot carry a text box.
 */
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

  const caller = await admin.db.collection("users").doc(callerUid).get();
  if (!caller.exists || (caller.data() as User).role !== "admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    buildingId?: string;
  };
  const buildingId = body.buildingId?.trim();
  if (!buildingId) {
    return NextResponse.json({ error: "no_building" }, { status: 400 });
  }

  const db = admin.db;
  const buildingRef = db.collection("buildings").doc(buildingId);
  const buildingSnap = await buildingRef.get();
  if (!buildingSnap.exists) {
    return NextResponse.json({ error: "no_such_building" }, { status: 404 });
  }

  // Already open: nothing changes and nobody is told twice. The idempotency key
  // would catch a repeat anyway, but refusing here also keeps the admin's
  // screen honest about what just happened.
  const wasLive = (buildingSnap.data()?.status ?? "live") === "live";
  if (wasLive) {
    return NextResponse.json({ opened: false, notified: 0, alreadyLive: true });
  }

  await buildingRef.update({ status: "live" });

  // ── Who is actually waiting ────────────────────────────────────────────────
  //
  // Everyone registered against this building who does NOT already have an
  // active subscription. Read here rather than accepted from the caller: a list
  // of recipients posted by a browser is a list anyone could have edited, and
  // this one costs money per entry.
  const residents = await db
    .collection("users")
    .where("buildingId", "==", buildingId)
    .get();

  const waiting: string[] = [];
  for (const doc of residents.docs) {
    const u = doc.data() as User;
    if (u.role !== "user") continue;
    const sub = await db.collection("subscriptions").doc(doc.id).get();
    const status = sub.exists ? (sub.data() as Subscription).status : null;
    // `paused` counts as already ours: they subscribed once and know the
    // building. Only people who never started are told it has opened.
    if (status === "active" || status === "paused") continue;
    waiting.push(doc.id);
  }

  const now = new Date();
  let notified = 0;

  // Small chunks: the provider's rate limit is not documented, and opening a
  // full building can mean thirty messages at once.
  const CONCURRENCY = 5;
  for (let i = 0; i < waiting.length; i += CONCURRENCY) {
    const results = await Promise.allSettled(
      waiting.slice(i, i + CONCURRENCY).map((uid) => {
        const event = buildEvent({ name: "building_open", uid, buildingId });
        return notifyUser(db, uid, event, now);
      }),
    );
    for (const r of results) {
      if (r.status === "fulfilled" && r.value.sms === "sent") notified++;
    }
  }

  await recordAudit(db, callerUid, {
    action: "building_opened",
    text: AUDIT_TEXT.buildingOpened(
      String(buildingSnap.data()?.name ?? buildingId),
      waiting.length,
      notified,
    ),
  });

  return NextResponse.json({
    opened: true,
    waiting: waiting.length,
    notified,
  });
}
