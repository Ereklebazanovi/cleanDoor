import Link from "next/link";

/**
 * The one and only "Clean Door" brand lockup. Used site-wide (marketing nav,
 * footer, legal, auth, and the in-app header) so the wordmark never changes
 * shape between routes.
 *
 * Purely typographic on purpose: the previous badge-with-an-icon lockup read
 * as generic app chrome. A name set in the display serif with open letter-
 * spacing is what luxury retail and hotel brands actually do.
 *
 * The text carries NO color class - it inherits `currentColor`, so the same
 * component reads correctly on paper and on ink surfaces alike.
 */
export function Wordmark({
  className = "",
  withTagline = false,
}: {
  className?: string;
  withTagline?: boolean;
  /** Deprecated: the mark now inherits its color, so no inverse variant is
   *  needed. Kept so existing call sites do not break. */
  invert?: boolean;
}) {
  return (
    <Link
      href="/"
      aria-label="Clean Door — მთავარი გვერდი"
      className={`group inline-flex flex-col leading-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background ${className}`}
    >
      <span className="font-wordmark text-[1.35rem] leading-none tracking-[0.02em]">
        Clean Door
      </span>
      {withTagline && (
        <span className="mt-1.5 hidden text-[0.55rem] font-medium uppercase leading-none tracking-[0.34em] text-muted-foreground sm:block">
          Vake · Saburtalo
        </span>
      )}
    </Link>
  );
}
