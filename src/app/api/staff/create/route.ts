import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { AUDIT_TEXT } from "@/lib/audit";
import { recordAudit } from "@/lib/server/audit";
import type { User, UserRole } from "@/types";

// firebase-admin needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

const CREATABLE_ROLES: UserRole[] = ["courier", "admin"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Provision a staff account directly: Firebase Auth + `users/{uid}`, in one
 * server-side write.
 *
 * 🧑‍💼 Added 2026-09-07. Until now the only way to make somebody staff was
 * `updateUserRole`, which flips the role on an EXISTING `users/{uid}` document
 * — and the Security Rules only let a document like that be created by
 * somebody signing themselves up as a customer (`allow create: … role ==
 * 'user'`). Hiring a courier therefore meant making them sit through the
 * customer registration flow — pick a building, type a flat number — for a
 * job that has neither. This route is the missing front door: an admin types
 * a name, an email and a password, and both halves of the account are
 * created together.
 *
 * Admin SDK only, and deliberately never the client SDK from the browser:
 * `createUserWithEmailAndPassword` there SIGNS THE BROWSER INTO the new
 * account, which would throw the admin doing the hiring out of their own
 * session. The Admin SDK has no such side effect — it acts on Firebase Auth
 * directly, without touching whoever is calling it.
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
    name?: string;
    email?: string;
    password?: string;
    role?: UserRole;
  };
  const name = body.name?.trim() ?? "";
  const email = body.email?.trim().toLowerCase() ?? "";
  const password = body.password ?? "";
  const role = body.role;

  if (name.length < 2) {
    return NextResponse.json({ error: "invalid_name" }, { status: 400 });
  }
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  }
  if (password.length < 6) {
    return NextResponse.json({ error: "invalid_password" }, { status: 400 });
  }
  if (!role || !CREATABLE_ROLES.includes(role)) {
    return NextResponse.json({ error: "invalid_role" }, { status: 400 });
  }

  let uid: string;
  try {
    const record = await admin.auth.createUser({
      email,
      password,
      displayName: name,
      emailVerified: true,
    });
    uid = record.uid;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "auth/email-already-exists") {
      return NextResponse.json({ error: "email_taken" }, { status: 409 });
    }
    return NextResponse.json(
      { error: "auth_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }

  // Staff carry neither a building nor a flat: those describe a subscriber's
  // address, and a courier or admin is not one. `address: "-"` rather than
  // `""` so it reads as "not applicable" wherever a screen prints it verbatim,
  // rather than as a blank someone forgot to fill in.
  const profile: User = {
    role,
    name,
    phone: "",
    email,
    buildingId: "",
    address: "-",
  };

  try {
    await admin.db.collection("users").doc(uid).set(profile);
  } catch (e) {
    // The Auth account exists but the profile write failed: roll it back
    // rather than leave a login with no role Firestore can see, which would
    // otherwise land on `/dashboard`'s dead end forever.
    await admin.auth.deleteUser(uid).catch(() => {});
    return NextResponse.json(
      { error: "profile_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }

  await recordAudit(admin.db, callerUid, {
    action: "staff_created",
    text: AUDIT_TEXT.staffCreated(role),
    targetUid: uid,
  });

  return NextResponse.json({ uid });
}
