/**
 * Teaches plain Node the `@/…` import alias.
 *
 * `npm run test:match` runs the real `src/lib/*.ts` through Node's built-in
 * type stripping, with no bundler in the way. That is deliberate: a unit test
 * should exercise the file the application imports, not a copy. But the alias
 * lives in tsconfig, which Node does not read, so `@/lib/routing` has to be
 * resolved here.
 *
 * Mirrors `compilerOptions.paths`: `@/*` → `./src/*`. Directories resolve
 * through `index.ts`, matching how the bundler treats `@/types`.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SRC = new URL("../src/", import.meta.url);

/**
 * 🛰 `@sentry/nextjs` lists its CommonJS build under the `node` condition
 * ahead of `import`, and Node cannot see through that build's re-exports, so
 * `import * as Sentry` came out with no `captureException` in it. Next's
 * bundler reads the same package correctly; plain Node gets the ESM build the
 * package also ships, which is the same code with real named exports.
 */
const SENTRY_ESM = new URL("../node_modules/@sentry/nextjs/build/esm/index.server.js", import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@sentry/nextjs") return { url: SENTRY_ESM.href, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const base = new URL(specifier.slice(2), SRC);
    const candidates = [base.href, `${base.href}.ts`, `${base.href}/index.ts`];
    for (const url of candidates) {
      if (existsSync(fileURLToPath(url))) {
        return { url, shortCircuit: true };
      }
    }
  }
  return nextResolve(specifier, context);
}
