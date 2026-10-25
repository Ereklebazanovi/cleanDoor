/**
 * Clean Door — operations: when Sentry runs, what it is told, and the cron
 * monitor on the 08:00 run.
 *
 * Sentry itself is unreachable from tests (and must not be reached): the SDK
 * is given a fake transport that records the envelopes it would have sent.
 *
 * Run with: npm run test:ops
 */
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as Sentry from "@sentry/nextjs";
import { createTransport } from "@sentry/core";
import { DAILY_PICKUPS_MONITOR, sentryInitOptions } from "@/lib/sentryOptions.ts";
import { reportError, reportMessage } from "@/lib/server/report.ts";

describe("when Sentry runs at all", () => {
  const DSN = "https://public@o0.ingest.sentry.io/1";

  test("no DSN: not initialised at all", () => {
    assert.equal(sentryInitOptions({}), null);
    assert.equal(sentryInitOptions({ NEXT_PUBLIC_VERCEL_ENV: "production" }), null);
    assert.equal(sentryInitOptions({ SENTRY_DSN: "  " }), null);
  });

  test("the public DSN first, the server one otherwise", () => {
    assert.equal(sentryInitOptions({ NEXT_PUBLIC_SENTRY_DSN: DSN, SENTRY_DSN: "other" }).dsn, DSN);
    assert.equal(sentryInitOptions({ SENTRY_DSN: DSN }).dsn, DSN);
  });

  test("sends only on production and preview, and says which", () => {
    for (const env of ["production", "preview"]) {
      const o = sentryInitOptions({ SENTRY_DSN: DSN, NEXT_PUBLIC_VERCEL_ENV: env });
      assert.equal(o.enabled, true, env);
      assert.equal(o.environment, env);
    }
    assert.equal(sentryInitOptions({ SENTRY_DSN: DSN, NEXT_PUBLIC_VERCEL_ENV: "development" }).enabled, false);
    const local = sentryInitOptions({ SENTRY_DSN: DSN });
    assert.equal(local.enabled, false, "next dev sends nothing");
    assert.equal(local.environment, "development");
  });

  test("errors only: no tracing, no personal data, no replay", () => {
    const o = sentryInitOptions({ SENTRY_DSN: DSN, NEXT_PUBLIC_VERCEL_ENV: "production" });
    assert.equal(o.tracesSampleRate, 0);
    assert.equal(o.sendDefaultPii, false);
    assert.ok(!("integrations" in o), "no replay or other integration added");
    assert.ok(!("replaysSessionSampleRate" in o) && !("replaysOnErrorSampleRate" in o));
  });
});

describe("the cron monitor", () => {
  test("watches the schedule vercel.json actually runs", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8"));
    const generate = crons.find((c) => c.path === "/api/pickups/generate");
    assert.equal(DAILY_PICKUPS_MONITOR.config.schedule.value, generate.schedule);
    assert.deepEqual(DAILY_PICKUPS_MONITOR, {
      slug: "daily-pickups",
      config: {
        schedule: { type: "crontab", value: "0 4 * * *" },
        checkinMargin: 30,
        maxRuntime: 10,
        timezone: "UTC",
      },
    });
  });
});

describe("what Sentry is told (fake transport)", () => {
  const sent = [];
  Sentry.init({
    dsn: "https://public@o0.ingest.sentry.io/1",
    enabled: true,
    environment: "test",
    tracesSampleRate: 0,
    sendDefaultPii: false,
    defaultIntegrations: false,
    transport: (options) =>
      createTransport(options, async (request) => {
        sent.push(String(request.body));
        return { statusCode: 200 };
      }),
  });
  after(() => Sentry.close(1000));
  const items = () => sent.join("\n");

  test("a refund that could not be recorded arrives with its order and no client data", async () => {
    sent.length = 0;
    reportError(new Error("deadline exceeded"), "payments", {
      what: "refund_not_recorded",
      orderId: "cd_mh3x9k2a_1f2e3d4c5b6a",
      amount: 1167,
    });
    await Sentry.flush(2000);
    const body = items();
    assert.match(body, /deadline exceeded/);
    assert.match(body, /"area":"payments"/);
    assert.match(body, /refund_not_recorded/);
    assert.match(body, /cd_mh3x9k2a_1f2e3d4c5b6a/);
    assert.ok(!/@[a-z0-9-]+\.[a-z]{2,}/i.test(body.replace(/@o0\.ingest\.sentry\.io/g, "")), "no email address");
  });

  test("a mismatch is a message at error level", async () => {
    sent.length = 0;
    reportMessage("payment report disagrees with the ledger", "error", "payments", { field: "amount" });
    await Sentry.flush(2000);
    assert.match(items(), /payment report disagrees with the ledger/);
    assert.match(items(), /"level":"error"/);
  });

  test("the scheduled run checks in under its slug, with its schedule", async () => {
    sent.length = 0;
    const result = await Sentry.withMonitor(
      DAILY_PICKUPS_MONITOR.slug,
      async () => ({ created: 3 }),
      DAILY_PICKUPS_MONITOR.config,
    );
    assert.deepEqual(result, { created: 3 }, "the run's own result passes through");
    await Sentry.flush(2000);
    const body = items();
    assert.match(body, /"monitor_slug":"daily-pickups"/);
    assert.match(body, /"status":"in_progress"/);
    assert.match(body, /"status":"ok"/);
    assert.match(body, /"value":"0 4 \* \* \*"/);
  });

  test("a failed run checks in as an error, and the error still reaches the caller", async () => {
    sent.length = 0;
    await assert.rejects(
      Sentry.withMonitor(DAILY_PICKUPS_MONITOR.slug, async () => {
        throw new Error("firestore unavailable");
      }, DAILY_PICKUPS_MONITOR.config),
      /firestore unavailable/,
    );
    await Sentry.flush(2000);
    assert.match(items(), /"status":"error"/);
  });
});
