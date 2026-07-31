import Link from "next/link";

/**
 * The "Clean Door" mark, set like lettering on a door plate: a signal
 * grotesque, letterspaced, with a hairline under it. No icon - the previous
 * lockup used a generic sparkle badge that read as stock app chrome.
 *
 * Colour is inherited (`currentColor`), so the same component works on plaster
 * and on the dark thresholds without a variant.
 */
export function Wordmark({
  className = "",
  withTagline = false,
}: {
  className?: string;
  withTagline?: boolean;
  /** Deprecated: the mark inherits its colour, no inverse variant needed. */
  invert?: boolean;
}) {
  return (
    <Link
      href="/"
      aria-label="Clean Door — მთავარი გვერდი"
      className={`inline-flex flex-col leading-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background ${className}`}
    >
      <span className="font-wordmark text-[1.15rem] font-semibold uppercase leading-none tracking-[0.16em]">
        Clean Door
      </span>
      {withTagline && (
        <span className="mt-2 hidden border-t border-current/25 pt-2 font-plate text-[0.55rem] leading-none tracking-[0.3em] opacity-60 sm:block">
          ვაკე · საბურთალო
        </span>
      )}
    </Link>
  );
}
