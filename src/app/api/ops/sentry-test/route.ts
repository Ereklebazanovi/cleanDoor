import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { getAdmin } from "@/lib/firebaseAdmin";
import type { User } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 🛰 "Is Sentry actually receiving?" Admin only, GET with the admin's ID token.
 *
 * Captures one test message and waits up to 5 s for it to leave, then says
 * what it knows: the event id (search for it in Sentry), whether a client
 * exists at all (no DSN: none), whether it is enabled (only on production
 * and preview) and whether the SDK's queue emptied in time. A test that
 * "worked" while Sentry was never initialised would be the worst possible
 * answer, so the reply says which case it is.
 *
 * `flushed` is NOT "Sentry accepted it": the SDK counts a send that failed
 * (blocked network, wrong DSN) as done, so it is true then too. Only the
 * event id turning up in Sentry proves delivery.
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

  const client = Sentry.getClient();
  const options = client?.getOptions();
  const eventId = Sentry.captureMessage("Clean Door: Sentry test from /api/ops/sentry-test", {
    level: "info",
    tags: { area: "ops" },
  });
  const flushed = client ? await Sentry.flush(5000) : false;

  return NextResponse.json({
    eventId,
    initialized: !!client,
    enabled: options?.enabled ?? false,
    environment: options?.environment ?? null,
    flushed,
  });
}
