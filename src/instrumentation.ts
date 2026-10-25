/**
 * Next.js instrumentation: runs once when a server instance starts.
 *
 * 🛰 Loads Sentry for whichever runtime this instance is, and hands Next's
 * own request-error hook to it, so an error thrown while rendering or in a
 * route reaches Sentry even where nobody wrapped it. Without a DSN the init
 * files do nothing and `captureRequestError` has no client to send to.
 */
import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./sentry.server.config");
  if (process.env.NEXT_RUNTIME === "edge") await import("./sentry.edge.config");
}

export const onRequestError = Sentry.captureRequestError;
