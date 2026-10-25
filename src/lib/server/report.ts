/**
 * 🛰 Telling Sentry about a server failure that a person must hear about.
 *
 * Every call here sits next to a `console.error` that already existed: the
 * log line stays (it is what Vercel shows), and this makes sure the failure
 * also raises an alert instead of waiting for somebody to read logs.
 *
 * The context is explicit and small on purpose: order ids, error codes,
 * counts. Never an email address, a phone number or a link: the people in
 * these events are our clients, and a reset link is a key to their account.
 *
 * With no DSN Sentry was never initialised and these calls do nothing.
 */
import * as Sentry from "@sentry/nextjs";

type Context = Record<string, string | number | boolean | undefined>;

/** Something threw. `area` groups it ("payments", "auth", "pickups"). */
export function reportError(error: unknown, area: string, context: Context = {}): void {
  Sentry.captureException(error, { tags: { area }, extra: context });
}

/** Something went wrong without throwing: a refusal, a mismatch, a gap. */
export function reportMessage(
  message: string,
  level: "warning" | "error" | "fatal",
  area: string,
  context: Context = {},
): void {
  Sentry.captureMessage(message, { level, tags: { area }, extra: context });
}
