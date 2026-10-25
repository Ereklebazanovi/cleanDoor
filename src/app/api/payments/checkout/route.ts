import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/firebaseAdmin";
import { MONTHLY_PRICE_TETRI } from "@/lib/billing";
import { PAY_COPY } from "@/lib/paymentCopy";
import { buildingGate } from "@/lib/server/buildingGate";
import {
  createFlittCheckout,
  FLITT_CURRENCY,
  flittConfig,
} from "@/lib/server/flitt";
import {
  CHECKOUT_LIFETIME_SECONDS,
  newOrderId,
  PAYMENTS_COLLECTION,
  paymentUrls,
  pickReusableOrder,
} from "@/lib/server/paymentLedger";
import { reportMessage } from "@/lib/server/report";
import type { Payment } from "@/types";

// firebase-admin and node:crypto need the Node.js runtime (not Edge).
export const runtime = "nodejs";
/** Whether card payments are on is read from the environment per request. */
export const dynamic = "force-dynamic";

/** Flitt's payment page in Georgian (accepted by the sandbox, 2026-10-23). */
const PAGE_LANGUAGE = "ka";

/**
 * Are card payments on here? `sandbox` is true on Flitt's public test
 * merchant, so the portal can label the button as a rehearsal: a test payment
 * that looks like a real one is how a screenshot ends up read as a receipt.
 *
 * Public on purpose. It says whether a button should be drawn, nothing more.
 *
 * `merchantId` too, which is not a secret (it is in every payment page's
 * address and on the client's bank statement): the admin's list of a
 * client's payments compares each order against it, because an order opened
 * under another merchant cannot be refunded with this deployment's keys.
 */
export async function GET() {
  const cfg = flittConfig();
  return NextResponse.json({
    enabled: cfg.ok,
    sandbox: cfg.ok ? cfg.config.sandbox : false,
    ...(cfg.ok ? { merchantId: cfg.config.merchantId } : {}),
  });
}

/**
 * 💳 Start a card payment for one month: write the ledger record, ask Flitt
 * for a payment page, hand its address to the client. Or, when the client
 * already has a page open that can still be paid, hand back that one.
 *
 * Nothing is granted here. The month is granted only when Flitt reports the
 * order approved (the callback, or the return page asking Flitt itself), and
 * only for the amount recorded below.
 *
 * The client pays for THEMSELVES only: the uid comes from the verified ID
 * token, never from the body. An admin recording a transfer still does that
 * through `/api/subscription`.
 */
export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // 🔌 Off, not broken: no keys, or the public test keys on production. The
  // second one is a configuration mistake somebody has to hear about.
  const cfg = flittConfig();
  if (!cfg.ok) {
    if (cfg.reason !== "unset") {
      console.error(`[payments] card payments refused: ${cfg.reason}`);
      reportMessage("card payments refused by configuration", "error", "payments", { reason: cfg.reason });
    }
    return NextResponse.json({ error: "payments_unavailable" }, { status: 503 });
  }
  const { config } = cfg;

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

  // 🏢 Asked BEFORE any money can move. Once a card is charged the month is
  // granted whatever the building's state, because money is never returned.
  const refusal = await buildingGate(admin.db, uid);
  if (refusal) {
    return NextResponse.json({ error: refusal }, { status: 409 });
  }

  const now = new Date();

  // 🔁 A page already open for this client is where they go back to. See
  // `pickReusableOrder` for which ones count. One equality filter, so the
  // automatic single-field index serves it.
  let reusable: ReturnType<typeof pickReusableOrder>;
  try {
    const mine = await admin.db
      .collection(PAYMENTS_COLLECTION)
      .where("uid", "==", uid)
      .get();
    reusable = pickReusableOrder(
      mine.docs.map((d) => ({ id: d.id, ...(d.data() as Payment) })),
      now,
      { merchantId: config.merchantId, amount: MONTHLY_PRICE_TETRI },
    );
  } catch (e) {
    // Not "open another one anyway": that is the double page this exists to
    // prevent, and the client can simply press again.
    return NextResponse.json(
      { error: "read_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }
  if (reusable) {
    return NextResponse.json(reusable);
  }

  const orderId = newOrderId(now);
  const ref = admin.db.collection(PAYMENTS_COLLECTION).doc(orderId);

  // 📒 The record comes FIRST. If it were written after Flitt opened the page,
  // a failed write would leave an order that can be paid and that we know
  // nothing about: money taken, no month, no trace.
  const record: Payment = {
    uid,
    provider: "flitt",
    amount: MONTHLY_PRICE_TETRI,
    currency: FLITT_CURRENCY,
    merchantId: config.merchantId,
    sandbox: config.sandbox,
    state: "opening",
    createdAt: now.toISOString(),
    expiresAt: new Date(
      now.getTime() + CHECKOUT_LIFETIME_SECONDS * 1000,
    ).toISOString(),
  };
  try {
    await ref.create(record);
  } catch (e) {
    return NextResponse.json(
      { error: "write_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }

  const { responseUrl, callbackUrl } = paymentUrls(
    new URL(request.url).origin,
    orderId,
  );
  const opened = await createFlittCheckout(config, {
    orderId,
    amountTetri: record.amount,
    description: PAY_COPY.orderDescription,
    responseUrl,
    callbackUrl,
    lifetimeSeconds: CHECKOUT_LIFETIME_SECONDS,
    lang: PAGE_LANGUAGE,
  });

  if (!opened.ok) {
    // No page means nothing could be paid. Kept, with Flitt's reason, so a
    // run of these is visible instead of being a vague "it didn't work".
    console.error(
      `[payments] Flitt refused ${orderId}: ${opened.error.code} ${opened.error.message}`,
    );
    reportMessage("Flitt refused to open a payment page", "error", "payments", {
      orderId,
      code: opened.error.code,
    });
    await ref
      .update({ state: "failed_to_open", error: opened.error })
      .catch(() => {});
    return NextResponse.json({ error: "checkout_failed" }, { status: 502 });
  }

  try {
    await ref.update({
      state: "open",
      paymentId: opened.value.paymentId,
      checkoutUrl: opened.value.checkoutUrl,
    });
  } catch (e) {
    // The page exists but the client is not sent to it, so it will expire
    // unpaid. The record stays `opening`, which is still enough to settle it
    // if somebody pays it anyway.
    return NextResponse.json(
      { error: "write_failed", detail: (e as Error).message },
      { status: 500 },
    );
  }

  return NextResponse.json({ checkoutUrl: opened.value.checkoutUrl, orderId });
}
