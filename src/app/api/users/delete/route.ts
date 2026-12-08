import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import {
  accountDeletionPlan,
  decideAccountDeletion,
  executeAccountDeletion,
} from "@/lib/server/accountDeletion";
import { reportError } from "@/lib/server/report";
import { AUDIT_TEXT } from "@/lib/audit";
import { recordAudit } from "@/lib/server/audit";
import type { User } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A client with years of visits is a few thousand writes. */
export const maxDuration = 60;

/**
 * 🗑 Delete a client's account. Admin only, checked against the caller's own
 * profile, never a claim from the body.
 *
 * Body `{ uid, confirmEmail }`: the address must be the client's, as the
 * admin's screen showed it. Staff accounts are refused (`not_a_client`).
 * What is deleted, anonymised and kept is `accountDeletionPlan`; nothing is
 * sent to the client (their login and their phone number are what is going).
 *
 * Not atomic, deliberately safe to repeat: if a run stops half way, the
 * client's page still opens (the profile goes last) and pressing again
 * finishes the job.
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
    uid?: unknown;
    confirmEmail?: unknown;
  };
  const uid = typeof body.uid === "string" ? body.uid.trim() : "";
  if (!uid || uid.includes("/")) {
    return NextResponse.json({ error: "invalid_uid" }, { status: 400 });
  }

  const snap = await admin.db.collection("users").doc(uid).get();
  const user = snap.exists ? (snap.data() as User) : null;
  const decision = decideAccountDeletion(user, body.confirmEmail);
  if (!decision.ok) {
    const status =
      decision.reason === "no_such_user" ? 404 : decision.reason === "not_a_client" ? 409 : 400;
    return NextResponse.json({ error: decision.reason }, { status });
  }

  try {
    const counts = await executeAccountDeletion(
      admin.db,
      admin.auth,
      uid,
      accountDeletionPlan(uid, user!.email ?? ""),
    );
    console.warn(`[users] client ${uid} deleted by ${callerUid}: ${JSON.stringify(counts)}`);
    // By id only: the account is gone, and its name goes with it, here too.
    await recordAudit(admin.db, callerUid, {
      action: "client_deleted",
      text: AUDIT_TEXT.clientDeleted(),
      targetUid: uid,
    });
    return NextResponse.json({ deleted: true, counts });
  } catch (e) {
    reportError(e, "users", { what: "account_deletion_failed", uid });
    return NextResponse.json(
      { error: "delete_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }
}
