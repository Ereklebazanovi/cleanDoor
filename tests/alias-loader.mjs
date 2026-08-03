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

export async function resolve(specifier, context, nextResolve) {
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
