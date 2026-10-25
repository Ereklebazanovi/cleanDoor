/**
 * Sentry on the Edge runtime. Nothing in this app runs there today; the file
 * exists so that the first thing that does is not invisible. Loaded by
 * `register()` in `src/instrumentation.ts`.
 */
import * as Sentry from "@sentry/nextjs";
import { sentryEnv, sentryInitOptions } from "@/lib/sentryOptions";

const options = sentryInitOptions(sentryEnv());
if (options) Sentry.init(options);
