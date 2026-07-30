import Link from "next/link";
import { Sparkles } from "lucide-react";

/**
 * The one and only "Clean Door" brand lockup. Used site-wide (marketing nav,
 * footer, legal, auth, and the in-app header) so the wordmark never changes
 * font or shape between routes.
 *
 * The "Clean Door" text intentionally has NO color class: it inherits
 * `currentColor`, so the same component reads correctly on light pages and on
 * dark panels (e.g. the auth brand aside) without a variant.
 */
export function Wordmark({
  className = "",
  withTagline = false,
  invert = false,
}: {
  className?: string;
  withTagline?: boolean;
  /** Set on ink-colored panels (e.g. the auth brand aside) so the mark flips
   *  to paper-on-ink instead of disappearing into the background. */
  invert?: boolean;
}) {
  return (
    <Link
      href="/"
      aria-label="Clean Door — მთავარი გვერდი"
      className={`group inline-flex items-center gap-2.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${className}`}
    >
      <span
        className={`grid size-9 place-items-center rounded-xl shadow-sm transition-transform duration-300 ease-out group-hover:-rotate-6 group-hover:scale-105 ${
          invert
            ? "bg-background text-foreground"
            : "bg-foreground text-background"
        }`}
      >
        <Sparkles className="size-4.5" strokeWidth={2.25} />
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-wordmark text-[1.2rem] font-semibold leading-none tracking-tight">
          Clean Door
        </span>
        {withTagline && (
          <span className="mt-1 hidden text-[0.58rem] font-medium uppercase leading-none tracking-[0.28em] text-muted-foreground sm:block">
            Vake · Saburtalo
          </span>
        )}
      </span>
    </Link>
  );
}
