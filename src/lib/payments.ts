/**
 * Whether the app will pretend a card payment succeeded.
 *
 * 🧪 Added 2026-09-07, for one reason: until TBC's keys arrive, the only way to
 * exercise the client's half of the money flow was for a founder to register as
 * a client, sign out, sign in as an admin, record the payment by hand, sign
 * back in and look. That is not a test of the thing being shipped, it is a test
 * of the admin panel, and it made the founder's own testing so tedious that the
 * flow was going unexercised.
 *
 * ── Why this is safe ───────────────────────────────────────────────────────
 *
 * OFF unless the environment explicitly says `mock`, so a missing or misspelled
 * variable in production means the real behaviour, never the pretend one. The
 * safe state is the default, as with `SMS_MODE`.
 *
 * ⚠️ `NEXT_PUBLIC_` deliberately, and it is ONE variable rather than two. The
 * portal needs it to decide whether to draw the button and the API route needs
 * it to decide whether to honour the request; splitting those into a public and
 * a private flag would let them disagree, and the failure that produces is a
 * button that exists and does nothing, or worse, one that does something in an
 * environment where nobody meant it to. It is not a secret: it turns on a
 * button that takes no money and tells anyone looking that this is not
 * production.
 *
 * ⚠️ Inlined at BUILD time, like every `NEXT_PUBLIC_` value. Changing it means
 * a rebuild, not a restart, which is a feature here: a production deployment
 * cannot have mock payments switched on by editing a running environment.
 *
 * 🗓 DELETE THIS FILE when TBC is live. It is scaffolding with an expiry date,
 * and the route it unlocks is the one the bank's webhook will use for real.
 */
export type PaymentsMode = "off" | "mock";

export function paymentsMode(): PaymentsMode {
  return (process.env.NEXT_PUBLIC_PAYMENTS_MODE ?? "").trim().toLowerCase() ===
    "mock"
    ? "mock"
    : "off";
}

/** True when the portal may offer, and the server may honour, a fake payment. */
export function isMockPayments(): boolean {
  return paymentsMode() === "mock";
}
