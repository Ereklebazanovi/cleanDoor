/**
 * The Plate — the one container this brand uses, except it is no longer a
 * container.
 *
 * It used to be a sharp rectangle with a DOUBLE engraved edge and a card
 * ground, which was right when the page was built from framed surfaces. The
 * hero now dissolves its subject into the page instead of framing it, and a
 * grid of double-bordered boxes underneath contradicted that on sight: the
 * top of the page said "no edges", everything below said "edges everywhere".
 *
 * So the plate keeps its grammar (a rule, a figure, a caption in Georgian
 * MTAVRULI, then the text) and drops the box. One rule above a block, no
 * ground of its own, no second border.
 *
 * ⚠️ The figure should carry SERVICE meaning - a visit time, a step index -
 * not door numbering. An earlier draft pushed the door metaphor so far that
 * the founders (and their logo designer) rightly asked what we actually sell:
 * a door says *where*, never *what*. Keep the precision, drop the doors.
 *
 * ⚠️ The `tone="dark"` variant is gone. It existed to fill one plate in a row
 * of three with `bg-deep` as a visual accent, which needs a box to fill and
 * put a fourth ground on a page that already had too many.
 */
export function Plate({
  n,
  label,
  children,
  className = "",
}: {
  /** Step index or visit time. Service meaning, never a door number. */
  n?: string;
  /** Engraved caption. Keep it short - it is set in caps. */
  label?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`border-t border-border pt-4 ${className}`}>
      {(n || label) && (
        <div className="mb-4 flex items-baseline gap-4">
          {n && (
            <span className="font-num text-[0.95rem] font-semibold leading-none text-foreground tabular-nums">
              {n}
            </span>
          )}
          {label && (
            <span className="font-plate text-[0.7rem] leading-none tracking-[0.22em] text-muted-foreground">
              {label}
            </span>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

/**
 * A number cut straight into the page, at door-plate scale. Used for the
 * visit time and the headline figures - the only places digits get to shout.
 */
export function PlateNumber({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`font-num font-semibold leading-none tracking-[-0.02em] tabular-nums ${className}`}
    >
      {children}
    </span>
  );
}
