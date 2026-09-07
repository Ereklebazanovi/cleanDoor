import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { notifyUser } from "@/lib/server/notify";
import { buildEvent } from "@/lib/sms/events";
import { splitRequest } from "@/lib/buildingMatch";
import type { Building, User } from "@/types";

// firebase-admin needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

/**
 * Tell the admins that somebody just registered.
 *
 * 🧑‍💼 Added 2026-09-07, on the founders' instruction, and it closes a real
 * hole rather than adding a nicety. Under Plan B a registration does NOTHING
 * on its own: the client has an account, no subscription, and no visits until
 * an admin records their payment by hand. Until now the only way to discover
 * one was to open the panel and look, so somebody who signed up on a Friday
 * evening sat unserved until a founder happened to check. An admin does not
 * sit at a desk all day, so the panel had to learn to reach out.
 *
 * ── Why the client's browser calls this ────────────────────────────────────
 *
 * Registration is a client-SDK flow (`registerWithProfile`), and the Security
 * Rules will not let a client write a notification to somebody else - rightly,
 * or any account could post messages into an admin's bell. So the browser asks
 * the server, and the server decides everything: who the admins are, what the
 * message says, and whether it is worth a text message. Called fire and forget,
 * exactly like `/api/pickups/notify`: the account already exists, and a client
 * must never see their registration fail because a Tbilisi SMS gateway did.
 *
 * ── What it will and will not do ───────────────────────────────────────────
 *
 * The caller sends nothing but their token. Every word of the message is read
 * from the database here, so the worst a hostile caller can do is ask us to
 * describe THEIR OWN account to an admin, once - `notifyUser` keys the message
 * on the new account and the admin being told, so calling it in a loop sends
 * one message and then costs nothing.
 *
 * Staff calling it is a no-op: a courier or an admin created by another admin
 * is not a registration anybody needs to hear about.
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

  let uid: string;
  try {
    uid = (await admin.auth.verifyIdToken(idToken)).uid;
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const snap = await admin.db.collection("users").doc(uid).get();
  if (!snap.exists) {
    return NextResponse.json({ error: "no_such_user" }, { status: 404 });
  }
  const user = snap.data() as User;
  if (user.role !== "user") {
    return NextResponse.json({ ok: true, notified: 0, reason: "not_a_client" });
  }

  /**
   * Where they live, in the words an admin can act on.
   *
   * A linked building is named. An unlinked account is the interesting case:
   * their building was not on the list, so the address they typed is sitting
   * in `leads` and creating it is the job this message exists to trigger.
   */
  let where = "მისამართი უცნობია";
  if (user.buildingId) {
    const b = await admin.db.collection("buildings").doc(user.buildingId).get();
    where = b.exists ? (b.data() as Building).name : "კორპუსი წაშლილია";
  } else {
    const leadSnap = await admin.db
      .collection("leads")
      .where("userId", "==", uid)
      .get();
    const requested = leadSnap.docs
      .map((d) => d.data() as { address?: string; createdAt?: string })
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))[0];
    /**
     * The BUILDING half only, never the flat.
     *
     * ✂️ Sending the whole lead address cost us a truncated message on the
     * first real test: "ბინა 5 სადარბაზო 4" is 21 of the SMS's units, and it
     * answers nothing an admin is deciding at that moment. The question this
     * message exists to provoke is "which building do I create", and a flat
     * number has no part in it. The flat is on the request row and on the
     * client's own page, both one tap away.
     *
     * "ახალი:" leads rather than trails, because a marker on the end is the
     * first thing a clip would take, and this is the one registration an admin
     * must be able to recognise at a glance.
     */
    where = requested?.address
      ? `ახალი: ${splitRequest(requested.address).building}`
      : "კორპუსი მიბმული არ არის";
  }

  const admins = await admin.db
    .collection("users")
    .where("role", "==", "admin")
    .get();

  // `allSettled`, because one admin with an unusable phone number must not
  // stop the next one being told.
  const results = await Promise.allSettled(
    admins.docs.map((d) =>
      notifyUser(
        admin.db,
        d.id,
        buildEvent({
          name: "registered",
          uid: d.id,
          newUserId: uid,
          who: user.name,
          where,
        }),
      ),
    ),
  );

  return NextResponse.json({
    ok: true,
    notified: results.filter((r) => r.status === "fulfilled").length,
  });
}
