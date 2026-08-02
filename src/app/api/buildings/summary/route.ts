import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";

// firebase-admin needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

/**
 * Registration social proof — how many neighbours are already signed up in each
 * building, for the map on /register.
 *
 * ⚠️ This route has NO auth, and that is deliberate: it serves the registration
 * screen, which by definition runs before anyone has an account. What makes
 * that safe is what it returns. Security Rules stop a client from reading or
 * counting `users` because a neighbour's identity is private; the privacy that
 * protects is identity, not the fact that a building has residents. This hands
 * back one integer per building and nothing else. No name, no uid, no address,
 * no way to ask about a person. The building list it keys on is already public,
 * because the registration dropdown has to load before sign-in.
 *
 * Counted with Firestore aggregation rather than by fetching users, so the cost
 * does not grow with the number of residents. Exact by construction, so it can
 * never drift the way a denormalised counter on the building would.
 *
 * The count is EVERYONE registered to the building, waiting and paying alike
 * (founders' decision, 2026-08-02): a resident deciding whether to sign up is
 * asking how many neighbours want this, not how many have paid this month.
 */
export async function GET() {
  let admin: ReturnType<typeof getAdmin>;
  try {
    admin = getAdmin();
  } catch (e) {
    return NextResponse.json(
      { error: "server_misconfigured", detail: (e as Error).message },
      { status: 500 },
    );
  }

  try {
    const buildingsSnap = await admin.db.collection("buildings").get();

    const counts = await Promise.all(
      buildingsSnap.docs.map(async (doc) => {
        const agg = await admin.db
          .collection("users")
          .where("buildingId", "==", doc.id)
          .count()
          .get();
        return [doc.id, agg.data().count] as const;
      }),
    );

    return NextResponse.json(
      { counts: Object.fromEntries(counts) },
      {
        // A neighbour count does not need to be to-the-second fresh, and the
        // registration page is the most public page we have. One minute of
        // caching keeps a burst of visitors from becoming a burst of queries.
        headers: { "Cache-Control": "public, max-age=60, s-maxage=60" },
      },
    );
  } catch (e) {
    return NextResponse.json(
      { error: "summary_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }
}
