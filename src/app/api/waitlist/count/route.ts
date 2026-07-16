import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";

// firebase-admin needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

/**
 * Waitlist social proof — how many people have registered to the caller's own
 * building.
 *
 * Security Rules forbid a client from reading/counting other `users` docs (a
 * neighbour's identity must stay private). So the count is computed here with
 * the Admin SDK, which returns only an aggregate integer — no identities leak.
 * The caller can only ever learn the size of their OWN building: we read the
 * building id from the verified token's user doc, never from client input.
 *
 * Exact by construction (a live `count()` query, not a denormalised counter),
 * so it never drifts when a user is deleted or moved.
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

  try {
    const userSnap = await admin.db.collection("users").doc(uid).get();
    const buildingId = userSnap.exists
      ? (userSnap.data()?.buildingId as string | undefined)
      : undefined;

    if (!buildingId) {
      return NextResponse.json({ count: 0 });
    }

    // Aggregate count of everyone registered to the caller's building. Billed
    // as a handful of reads regardless of size (Firestore count aggregation).
    const agg = await admin.db
      .collection("users")
      .where("buildingId", "==", buildingId)
      .count()
      .get();

    return NextResponse.json({ count: agg.data().count });
  } catch (e) {
    return NextResponse.json(
      { error: "count_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }
}
