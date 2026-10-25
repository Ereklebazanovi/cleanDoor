/**
 * Sentry, decided in one place: whether it runs at all, and how.
 *
 * 🛰 Read by the three init files (browser, Node, Edge) so they cannot drift
 * apart. Pure, and unit-tested in `tests/ops.test.mjs`.
 *
 *   · No DSN, no Sentry: `null`, and the init files do not call `init` at all.
 *     A local run or a fork without the variable carries no Sentry client,
 *     not a disabled one waiting to be misconfigured.
 *   · With a DSN, it SENDS only on Vercel's production and preview
 *     deployments, and says which one it is: a test on a preview must never
 *     read as a production incident, and `next dev` sends nothing.
 *   · Errors only. No performance tracing (`tracesSampleRate: 0`), no Session
 *     Replay (it is simply not added), and no personal data attached by the
 *     SDK itself (`sendDefaultPii: false`): the people in these logs are our
 *     clients, at their own front doors.
 */

/** The environment the options are read from, named so the browser can inline it. */
export interface SentryEnv {
  NEXT_PUBLIC_SENTRY_DSN?: string;
  SENTRY_DSN?: string;
  NEXT_PUBLIC_VERCEL_ENV?: string;
}

export interface SentryInitOptions {
  dsn: string;
  enabled: boolean;
  environment: string;
  tracesSampleRate: 0;
  sendDefaultPii: false;
}

export function sentryInitOptions(env: SentryEnv): SentryInitOptions | null {
  const dsn = env.NEXT_PUBLIC_SENTRY_DSN?.trim() || env.SENTRY_DSN?.trim();
  if (!dsn) return null;
  const vercelEnv = env.NEXT_PUBLIC_VERCEL_ENV?.trim() || "development";
  return {
    dsn,
    enabled: vercelEnv === "production" || vercelEnv === "preview",
    environment: vercelEnv,
    tracesSampleRate: 0,
    sendDefaultPii: false,
  };
}

/**
 * The variables as the code must spell them for Next to inline them into the
 * browser bundle: `process.env.NEXT_PUBLIC_…` written out, never `process.env`
 * passed whole (in the browser that object is empty). `SENTRY_DSN` is server
 * only and simply absent there.
 */
export function sentryEnv(): SentryEnv {
  return {
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    SENTRY_DSN: process.env.SENTRY_DSN,
    NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
  };
}

/**
 * ⏰ The cron monitor for the 08:00 run (`vercel.json`: `0 4 * * *` UTC).
 * Sentry raises an alert when a check-in is missing by 30 minutes or a run
 * takes longer than 10, which is how a day nobody built gets noticed before
 * a courier opens an empty screen. `tests/ops.test.mjs` holds the schedule to
 * the one in `vercel.json`.
 */
export const DAILY_PICKUPS_MONITOR = {
  slug: "daily-pickups",
  config: {
    schedule: { type: "crontab" as const, value: "0 4 * * *" },
    checkinMargin: 30,
    maxRuntime: 10,
    timezone: "UTC",
  },
};
