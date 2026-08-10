import { brandIcon } from "@/lib/brandIcon";

/**
 * The icons the web manifest points at.
 *
 * Android wants three: a 192 for the launcher, a 512 for the splash screen,
 * and a `maskable` one it may crop to whatever shape the launcher uses. They
 * are one route rather than three files because they differ only in a number,
 * and `generateStaticParams` prerenders all of them at build time, so this
 * costs nothing at runtime.
 *
 * `dynamicParams = false` means /icons/anything-else is a 404 instead of a
 * render, which keeps a stray URL from turning into an image generation job.
 */
const VARIANTS = {
  "192": { size: 192 },
  "512": { size: 512 },
  // Cropped by the launcher, so the mark stays well inside the safe circle.
  maskable: { size: 512, coverage: 0.6 },
} as const;

type Variant = keyof typeof VARIANTS;

export function generateStaticParams() {
  return Object.keys(VARIANTS).map((variant) => ({ variant }));
}

export const dynamicParams = false;
export const dynamic = "force-static";

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ variant: string }> },
) {
  const { variant } = await ctx.params;
  const spec = VARIANTS[variant as Variant];
  if (!spec) return new Response("Not found", { status: 404 });
  return brandIcon(spec);
}
