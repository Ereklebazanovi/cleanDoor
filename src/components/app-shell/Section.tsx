import { cn } from "@/lib/utils";

/**
 * A block of the app, separated by a rule and by space instead of by a box.
 *
 * The marketing pages settled this argument already: a page of bordered,
 * shadowed cards reads as boxes stacked down a screen, and the fix was a rule
 * above a block rather than a frame around it. The signed-in screens never got
 * the same pass, so `/portal` alone was six nested cards.
 *
 * The heading is plate lettering: Georgian mtavruli, small and letterspaced.
 * That is the one job that face has, and a section label is exactly it. It is
 * never a display size here (a big mtavruli headline is what made an earlier
 * draft look templated).
 *
 * ⚠️ This is not "no containers anywhere". A single strong container still
 * earns its place when a block IS the subject, like the portal's status card.
 * What it replaces is the default of wrapping everything.
 */
export function Section({
  title,
  description,
  action,
  className,
  children,
}: {
  title: string;
  description?: string;
  /** Optional control aligned with the heading (a link, a small button). */
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("mt-8", className)}>
      <div className="flex items-baseline justify-between gap-3 border-t pt-3">
        <h2 className="font-plate text-[0.7rem] tracking-[0.18em] text-muted-foreground">
          {title}
        </h2>
        {action}
      </div>
      {description && (
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      )}
      <div className="mt-4">{children}</div>
    </section>
  );
}
