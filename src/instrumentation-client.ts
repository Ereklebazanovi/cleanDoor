/**
 * Sentry in the browser. Next.js loads this file before the app's own code.
 *
 * 🛰 Errors only (see `@/lib/sentryOptions`): no tracing, no Session Replay.
 * The DSN must be `NEXT_PUBLIC_SENTRY_DSN` to reach the browser at all.
 */
import * as Sentry from "@sentry/nextjs";
import { sentryEnv, sentryInitOptions } from "@/lib/sentryOptions";

const options = sentryInitOptions(sentryEnv());
if (options) Sentry.init(options);

/** Navigation marks for Sentry's own use; with tracing at 0 nothing is sent. */
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
