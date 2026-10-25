import type { NextConfig } from "next";
// In this SDK version the build wrapper has its own entry point.
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  /* config options here */
};

/**
 * 🛰 Sentry's build step. Without `SENTRY_AUTH_TOKEN` nothing is uploaded and
 * nothing is required: source maps are switched off entirely, so a build on a
 * laptop, a fork or a deployment without the token passes exactly as before.
 * With the token (Vercel only), the maps of each production build are sent to
 * the "cleandoor" project so a stack trace reads as our code, not minified.
 * `silent` keeps the build log to Next's own; `telemetry: false` keeps the
 * plugin from reporting its own usage to Sentry during our builds.
 */
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN?.trim();

export default withSentryConfig(nextConfig, {
  org: "clean-door",
  project: "cleandoor",
  silent: true,
  telemetry: false,
  authToken: sentryAuthToken || undefined,
  sourcemaps: { disable: !sentryAuthToken },
});
