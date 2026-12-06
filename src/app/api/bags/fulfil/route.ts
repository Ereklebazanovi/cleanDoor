import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { buildEvent } from "@/lib/sms/events";
import { notifyUser } from "@/lib/server/notify";
import type { User } from "@/types";

export const runtime = "nodejs";

/**
 * Close a package request and tell the client a fresh roll is coming.
 *
 * 📦 The smallest message in the catalogue and the easiest one to argue away,
 * so the reason it survived: this is the only event where the client made a
 * request of US and then heard nothing. They pressed "I am running out" and
 * then waited an unknown number of days with no way to tell whether anyone had
 * seen it. Every other notice reports something we decided; this one answers a
 * question they asked.
 *
 * Server-side for the usual reason: an action that spends the balance is not
 * the browser's to take, and the recipient is read from the request document
 * rather than accepted from whoever called.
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

  const db = admin.db;
  const caller = await db.collection("users").doc(callerUid).get();
  const role = caller.exists ? (caller.data() as User).role : null;
  if (role !== "courier" && role !== "admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    requestId?: string;
  };
  const requestId = body.requestId?.trim();
  if (!requestId) {
    return NextResponse.json({ error: "no_request" }, { status: 400 });
  }

  const ref = db.collection("bagRequests").doc(requestId);

  // 🔒 Read and close in ONE transaction. Read outside it, two taps at once
  // both saw "open", both answered 200 and both wrote an in-app notice (the
  // SMS lock stopped only the second text; audit S-03).
  //
  // 👤 Who handed it over, from the verified token rather than the body: the
  // admin's "გაცემული პაკეტები" list reads it to answer which courier gave
  // which client a roll, and that answer is only worth having if the caller
  // could not choose it.
  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { error: "no_such_request" as const };
    const data = snap.data() as { userId: string; status: string };
    // Already closed: no second write and no second message. An honest 409
    // keeps the screen from claiming it did something it did not.
    if (data.status === "fulfilled") return { error: "already_fulfilled" as const };
    tx.update(ref, {
      status: "fulfilled",
      fulfilledAt: new Date().toISOString(),
      fulfilledBy: callerUid,
    });
    return { req: data };
  });
  if ("error" in outcome) {
    return NextResponse.json(
      { error: outcome.error },
      { status: outcome.error === "no_such_request" ? 404 : 409 },
    );
  }
  const req = outcome.req;

  const now = new Date();
  const event = buildEvent({
    name: "bags_dispatched",
    uid: req.userId,
    requestId,
  });
  const result = await notifyUser(db, req.userId, event, now);

  return NextResponse.json({ fulfilled: true, sms: result.sms });
}
