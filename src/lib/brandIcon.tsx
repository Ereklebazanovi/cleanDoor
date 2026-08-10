/**
 * Clean Door — the app icon, rendered from code.
 *
 * 🚧 PLACEHOLDER, and deliberately an obvious one.
 *
 * The founders have a logo designer, and the door metaphor was already
 * rejected once by them (see the note in `components/landing/Plate.tsx`: "a
 * door says WHERE, never WHAT"). So this does not invent a mark. It sets the
 * initials in the brand's own grotesque on the brand's own ground, in the
 * plate grammar the landing already uses: a hairline rule, then the figure.
 *
 * When the real logo arrives, only this file changes. Every size, the browser
 * tab, the iOS home screen and the three manifest entries are rendered from
 * it, so there is no set of exported PNGs to regenerate and keep in sync.
 *
 * Rendered with `next/og` rather than committed PNGs on purpose: the sizes
 * stay generated from one definition, and swapping the mark cannot leave a
 * stale 512 behind that nobody notices for a month.
 */
import { ImageResponse } from "next/og";

/** Straight from `globals.css`. Near-black ground, warm off-white figure. */
const INK = "#0b0b0b";
const PAPER = "#f3f1ed";

export interface BrandIconOptions {
  /** Square canvas edge, in pixels. */
  size: number;
  /**
   * Fraction of the canvas the mark is allowed to occupy.
   *
   * Android masks adaptive icons to whatever shape the launcher prefers, and
   * anything outside the central circle can be cropped away. A maskable icon
   * therefore keeps the mark small (≈0.6) while still painting the ground
   * edge to edge; a normal icon uses the space (≈0.82).
   */
  coverage?: number;
}

/**
 * The mark at any size.
 *
 * The rule above the letters is the landing's plate device, and it is dropped
 * below 96px: at browser-tab scale it stops being a rule and becomes a stray
 * grey pixel sitting on the letters.
 */
export function brandIcon({ size, coverage = 0.82 }: BrandIconOptions) {
  const inner = size * coverage;
  const showRule = size >= 96;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: INK,
        }}
      >
        <div
          style={{
            width: inner,
            height: inner,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: inner * 0.09,
          }}
        >
          {showRule && (
            <div
              style={{
                width: inner * 0.52,
                height: Math.max(1, Math.round(size * 0.012)),
                background: PAPER,
              }}
            />
          )}
          <div
            style={{
              display: "flex",
              fontSize: inner * (showRule ? 0.46 : 0.56),
              fontWeight: 600,
              letterSpacing: inner * -0.015,
              color: PAPER,
              lineHeight: 1,
            }}
          >
            CD
          </div>
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
