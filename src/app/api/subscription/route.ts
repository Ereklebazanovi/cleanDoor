import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import type { AppNotification, Subscription } from "@/types";

// firebase-admin needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

type Action = "subscribe" | "pause" | "resume";
const ACTIONS: Action[] = ["subscribe", "pause", "resume"];

/**
 * Server-authoritative subscription mutations.
 *
 * The client sends its Firebase ID token; we verify it and mutate ONLY that
 * user's `subscriptions/{uid}` doc via the Admin SDK. This is the same seam
 * the TBC webhook will use. `subscribe` here is a pre-TBC MOCK so the portal
 * has something to pause/resume; `pause`/`resume` are the real pattern.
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

  let uid: string;
  try {
    uid = (await admin.auth.verifyIdToken(idToken)).uid;
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { action?: Action };
  if (!body.action || !ACTIONS.includes(body.action)) {
    return NextResponse.json({ error: "invalid_action" }, { status: 400 });
  }

  const ref = admin.db.collection("subscriptions").doc(uid);

  let next: Subscription;
  try {
    const snap = await ref.get();
    const current = snap.exists ? (snap.data() as Subscription) : null;

    switch (body.action) {
      case "subscribe": {
        // The waitlist gate, enforced server-side. The portal already hides
        // the CTA for a building that is `forming` or not yet created, but
        // that is a UI courtesy: this endpoint is reachable directly, and
        // billing state must never depend on the client having behaved.
        const userSnap = await admin.db.collection("users").doc(uid).get();
        const buildingId = userSnap.exists
          ? ((userSnap.data() as { buildingId?: string }).buildingId ?? "")
          : "";
        if (!buildingId) {
          return NextResponse.json({ error: "building_pending" }, { status: 409 });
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
          return NextResponse.json({ error: "building_forming" }, { status: 409 });
        }

        // MOCK: real creation comes from the TBC webhook.
        next = {
          status: "active",
          tbcRecurringId: current?.tbcRecurringId ?? "mock",
          planId: current?.planId ?? "basic",
          paidMonths: current?.paidMonths ?? 0,
        };
        break;
      }
      case "pause":
        if (!current) {
          return NextResponse.json({ error: "no_subscription" }, { status: 409 });
        }
        next = { ...current, status: "paused" };
        break;
      case "resume":
        if (!current) {
          return NextResponse.json({ error: "no_subscription" }, { status: 409 });
        }
        next = { ...current, status: "active" };
        break;
    }

    await ref.set(next, { merge: true });
  } catch (e) {
    // Surface the real reason instead of a bare 500 / "action_failed".
    return NextResponse.json(
      { error: "write_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }

  // In-app notification (best-effort: must never fail the core action).
  const NOTIFICATION_BODY: Record<Action, string> = {
    subscribe: "გამოწერა გააქტიურდა ✅ ხვალიდან ყოველდღე მოვალთ.",
    pause: "სერვისი შეჩერდა 🌙 დაბრუნებისას ერთი ღილაკით განაახლებთ.",
    resume: "სერვისი განახლდა ✅ ხვალიდან ისევ ყოველდღე მოვალთ.",
  };
  try {
    const notification: AppNotification = {
      userId: uid,
      type: "subscription",
      body: NOTIFICATION_BODY[body.action],
      createdAt: new Date().toISOString(),
      read: false,
    };
    await admin.db.collection("notifications").add(notification);
  } catch {
    // swallow — subscription already succeeded
  }

  return NextResponse.json({ subscription: next });
}
