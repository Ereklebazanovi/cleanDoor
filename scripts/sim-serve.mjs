/**
 * Serve the built app against the Firebase emulators, for `simulate-e2e.mjs`.
 *
 * The point of doing it this way: the Admin SDK inside the API routes picks up
 * `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST` automatically, so
 * the simulation exercises the REAL route handlers with no code changes and no
 * test-only branches in `src/`.
 *
 * A launcher rather than an inline `FOO=bar next start` in package.json,
 * because that syntax does not work in cmd.exe and the alternative is adding
 * `cross-env` as a dependency for one line.
 *
 * `next start` (not `next dev`): Next 16 refuses a second dev server in the
 * same directory, and the developer usually has one running already. Run
 * `npm run build` first.
 */
import { spawn } from "node:child_process";

const env = {
  ...process.env,
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080",
  FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099",
};

console.log(
  `serving on :3002 against firestore ${env.FIRESTORE_EMULATOR_HOST} / auth ${env.FIREBASE_AUTH_EMULATOR_HOST}`,
);

const child = spawn("npx", ["next", "start", "-p", "3002"], {
  env,
  stdio: "inherit",
  shell: true,
});

child.on("exit", (code) => process.exit(code ?? 0));
