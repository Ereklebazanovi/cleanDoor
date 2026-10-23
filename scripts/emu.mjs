/**
 * Run any command against the LOCAL Firebase emulators, never production.
 *
 *   npm run emulators   (terminal 1) the emulators themselves, UI on :4000
 *   npm run seed:emu    (terminal 2) the TESTING.md accounts, in the emulator
 *   npm run dev:emu     (terminal 2) the app on http://localhost:3003
 *
 * 🧪 Why one launcher sets everything at once: each variable below is harmless
 * alone and dangerous in the wrong company. The browser flag without the
 * server hosts sends the screens to the emulator and the API routes to
 * production. The hosts without the dry SMS mode would let a test registration
 * text a real phone. So none of them is ever set by hand; this file is the
 * only place they live, and they arrive together or not at all.
 *
 * Everything is FORCED, not defaulted: a stray `SMS_MODE=live` in the shell,
 * or the real key in `.env.local`, is overwritten here. Next.js and the seed
 * script both leave an already-set variable alone, so these values win.
 *
 *   FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST
 *       The Admin SDK (API routes, seed) follows these on its own.
 *   NEXT_PUBLIC_USE_EMULATORS
 *       The browser SDK, see `src/lib/firebase.ts`.
 *   SMS_MODE=dry + a fake key
 *       Every message is built, locked and recorded in the emulator's `sms`
 *       collection exactly as in production, and nothing is sent. The fake key
 *       is the second lock: even `live` could not spend anything with it.
 *   CRON_SECRET
 *       So the 08:00 run can be triggered by hand:
 *       curl -H "Authorization: Bearer emulator-cron" http://localhost:3003/api/pickups/generate
 *   NEXT_PUBLIC_PAYMENTS_MODE=mock
 *       So a client can "pay" for themselves and the whole money flow can be
 *       walked without an admin in the middle.
 *   FLITT_MERCHANT_ID / FLITT_SECRET_KEY
 *       Flitt's PUBLIC sandbox (merchant 1549901, key "test", printed in their
 *       docs), so the real card flow runs locally on test cards and no money
 *       moves. Forced like the rest: a real key in `.env.local` must never
 *       reach a run whose database is the emulator.
 */
import { spawn } from "node:child_process";

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  console.error("usage: node scripts/emu.mjs <command> [args...]");
  process.exit(1);
}

const env = {
  ...process.env,
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  NEXT_PUBLIC_USE_EMULATORS: "1",
  SMS_MODE: "dry",
  SMS_SENDER: "CleanDoor",
  SMS_OFFICE_API_KEY: "emulator-dry-run-not-a-real-key",
  SMS_ALLOWLIST: "",
  CRON_SECRET: "emulator-cron",
  NEXT_PUBLIC_PAYMENTS_MODE: "mock",
  FLITT_MERCHANT_ID: "1549901",
  FLITT_SECRET_KEY: "test",
};

console.log("🧪 emulators only: firestore 127.0.0.1:8080, auth 127.0.0.1:9099, SMS dry");

// `shell: true` so `npx` resolves on Windows as well; the same reason
// `sim-serve.mjs` exists rather than an inline `FOO=bar cmd` in package.json.
const child = spawn(cmd, args, { env, stdio: "inherit", shell: true });
child.on("exit", (code) => process.exit(code ?? 0));
