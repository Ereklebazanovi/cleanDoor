import * as React from "react";
import { cn } from "@/lib/utils";

interface SectionProps {
  /** Small uppercase/medium heading at the top of the section. */
  title?: React.ReactNode;
  /** Optional muted subtitle right below or beside the title. */
  description?: React.ReactNode;
  /** Right-aligned slot in the header (button, badge, link, filter…). */
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * Quiet section divider for app screens.
 *
 * Replaces stacked `<Card>` boxes when a screen has multiple groups that do
 * not each need their own border + shadow (e.g. `/portal`, `/account`,
 * `/admin/settings`). A top rule + generous breathing room separates content
 * without "card-inside-card" noise, so the one real hero card on the page
 * keeps its weight.
 */
export function Section({
  title,
  description,
  action,
  className,
  children,
}: SectionProps) {
  return (
    <section
      className={cn(
        "mt-8 border-t pt-6",
        className,
      )}
    >
      {(title || description || action) && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            {title && (
              <h2 className="text-base font-semibold text-foreground">{title}</h2>
            )}
            {description && (
              <p className="text-xs text-muted-foreground">{description}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
