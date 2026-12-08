import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { PAYMENTS_COLLECTION } from "@/lib/server/paymentLedger";
import { AUDIT_TEXT } from "@/lib/audit";
import { recordAudit } from "@/lib/server/audit";
import type { Payment, Subscription, User } from "@/types";

export const runtime = "nodejs";

/**
 * Close a building nobody is paying for: `live` → `forming`.
 *
 * 🏢 The undo of an opening that did not work out. New registrations for the
 * address go back on the waiting list, and the people already waiting stay
 * there; nobody is told anything, because nothing has changed for anyone who
 * could be told.
 *
 * 🚫 Refused while anyone in the building has an `active` or `paused`
 * subscription (the agreed rule for closing a building). Their month is
 * paid and money is never
 * returned, so closing the address under them would keep the money and stop
 * the visits. The stored status is what counts, not the date: an `active`
 * document whose month ran out yesterday has not been swept by the morning
 * run yet, and is somebody an admin should look at before closing anyway.
 *
 * Server-side, and not the browser write it used to be (`setBuildingStatus`),
 * because the check is only as good as the moment it is made. Everything is
 * read and written in ONE transaction: a client whose payment lands between
 * the check and the write makes the transaction retry and then refuse, rather
 * than become a paying subscriber of a closed building.
 *
 * 💳 Refused too while anyone in the building has a payment page that can
 * still be paid (`open_checkout`). The checkout let them through when the
 * building was open, and a card charged after the closing is a month granted
 * in a building no courier walks to, because money is never returned. Pages
 * live an hour, so the answer is to wait one. `opening` counts as well as
 * `open`: a record whose page Flitt opened but whose address we failed to
 * store stays `opening`, and that page can be paid all the same.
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

  type Outcome =
    | "closed"
    | "already_closed"
    | "no_such_building"
    | "has_subscribers"
    | "open_checkout";
  let outcome: Outcome;
  // For the history line; read inside the transaction with everything else.
  let buildingName = buildingId;
  try {
    outcome = await db.runTransaction(async (tx): Promise<Outcome> => {
      const building = await tx.get(buildingRef);
      if (!building.exists) return "no_such_building";
      buildingName = String(building.data()?.name ?? buildingId);
      // Legacy documents without a status predate the field and are live.
      if ((building.data()?.status ?? "live") !== "live") return "already_closed";

      const residents = await tx.get(
        db.collection("users").where("buildingId", "==", buildingId),
      );
      const clientIds = residents.docs
        .filter((d) => (d.data() as User).role === "user")
        .map((d) => d.id);
      const subs = clientIds.length
        ? await tx.getAll(
            ...clientIds.map((uid) => db.collection("subscriptions").doc(uid)),
          )
        : [];
      const settled = subs.some((s) => {
        const status = s.exists ? (s.data() as Subscription).status : null;
        return status === "active" || status === "paused";
      });
      if (settled) return "has_subscribers";

      // By uid, thirty at a time (the most an `in` takes), with the state
      // checked here rather than in the query: one filter needs no index.
      const nowMs = Date.now();
      for (let i = 0; i < clientIds.length; i += 30) {
        const pages = await tx.get(
          db
            .collection(PAYMENTS_COLLECTION)
            .where("uid", "in", clientIds.slice(i, i + 30)),
        );
        const payable = pages.docs.some((d) => {
          const p = d.data() as Payment;
          return (
            (p.state === "open" || p.state === "opening") &&
            Date.parse(p.expiresAt) > nowMs
          );
        });
        if (payable) return "open_checkout";
      }

      tx.update(buildingRef, { status: "forming" });
      return "closed";
    });
  } catch (e) {
    return NextResponse.json(
      { error: "write_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }

  switch (outcome) {
    case "no_such_building":
      return NextResponse.json({ error: "no_such_building" }, { status: 404 });
    case "has_subscribers":
      return NextResponse.json({ error: "has_subscribers" }, { status: 409 });
    case "open_checkout":
      return NextResponse.json({ error: "open_checkout" }, { status: 409 });
    case "already_closed":
      // Nothing to do, and saying so keeps the admin's screen honest.
      return NextResponse.json({ closed: false, alreadyClosed: true });
    case "closed":
      await recordAudit(db, callerUid, {
        action: "building_closed",
        text: AUDIT_TEXT.buildingClosed(buildingName),
      });
      return NextResponse.json({ closed: true });
  }
}
