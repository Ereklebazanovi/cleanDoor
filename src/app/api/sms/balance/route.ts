import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { smsBalance, smsConfig } from "@/lib/server/sms";
import type { User } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 💬 How many SMS are left on the SMSOffice balance. Admin only, GET with the
 * admin's ID token.
 *
 * The balance ran out silently before: messages simply stopped, the app went
 * on working, and the only trace was an error in Sentry, which the founders
 * do not read. The dashboard asks this once when it opens and warns when the
 * number is low.
 *
 * `balance: null` when it cannot be known: SMS are not live (the emulator and
 * previews run "dry" with a fake key, and asking SMSOffice with it would only
 * produce a misleading number), or SMSOffice did not answer.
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
  const caller = await admin.db.collection("users").doc(uid).get();
  if (!caller.exists || (caller.data() as User).role !== "admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  if (smsConfig().mode !== "live") {
    return NextResponse.json({ balance: null, mode: smsConfig().mode });
  }
  return NextResponse.json({ balance: await smsBalance(), mode: "live" });
}
