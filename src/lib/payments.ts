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
  /**
   * 🚨 On a PRODUCTION deployment this flag does not exist, whatever it is set
   * to, and that is not belt-and-braces: it is the only thing standing between
   * a stray environment variable and giving the service away.
   *
   * What `mock` unlocks is the `!byAdmin` door in `/api/subscription`, and
   * behind that door a client calling `{"action":"subscribe"}` grants THEMSELVES
   * a paid month, an SMS promising a courier tomorrow, and a place on the
   * round. Nothing charges them. That is exactly what happened during the
   * 2026-09-05 walkthrough, and the only reason it was not worse is that the
   * portal does not draw the button - but the endpoint never needed the button.
   *
   * The variable it guards is the easiest one in the project to set by
   * accident. It is `NEXT_PUBLIC_`, so it is inlined at BUILD time and cannot
   * be checked or corrected on a running deployment; Vercel copies environment
   * variables from Preview to Production when somebody promotes a branch; and
   * the only visible symptom is a subscription nobody paid for, discovered
   * whenever the bank statement is next reconciled.
   *
   * `NEXT_PUBLIC_VERCEL_ENV` is Vercel's own, set by the platform rather than by
   * us, and inlined by the same mechanism at the same moment - so it cannot be
   * out of step with the flag it overrules. Preview and local builds are
   * untouched, which is the entire point of the mock existing.
   */
  if (process.env.NEXT_PUBLIC_VERCEL_ENV === "production") return "off";

  return (process.env.NEXT_PUBLIC_PAYMENTS_MODE ?? "").trim().toLowerCase() ===
    "mock"
    ? "mock"
    : "off";
}

/** True when the portal may offer, and the server may honour, a fake payment. */
export function isMockPayments(): boolean {
  return paymentsMode() === "mock";
}
