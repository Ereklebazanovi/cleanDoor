/**
 * Sentry on the Node.js server: API routes, server rendering. Loaded by
 * `register()` in `src/instrumentation.ts`. See `@/lib/sentryOptions` for
 * when it runs at all.
 */
import * as Sentry from "@sentry/nextjs";
import { sentryEnv, sentryInitOptions } from "@/lib/sentryOptions";

const options = sentryInitOptions(sentryEnv());
if (options) Sentry.init(options);
