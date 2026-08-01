import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One headline number on an admin screen.
 *
 * Extracted because `/admin` and `/admin/density` each had their own copy, and
 * a component that exists twice is a component that drifts.
 *
 * Laid out VERTICALLY on purpose. The old tile put a 44px icon badge beside the
 * number, which needed the full width of a phone, so three or four of them
 * stacked into a column and the admin scrolled past a screen and a half of
 * statistics before reaching anything actionable. Stacked, they fit three or
 * four across at 390px and the screen opens on its content.
 */
export function StatTile({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  accent?: "primary" | "danger";
}) {
  return (
    <div className="rounded-xl border bg-card px-3 py-3">
      <div
        className={cn(
          "font-heading text-2xl leading-none tracking-tight tabular-nums",
          accent === "danger" && "text-red-600",
          accent === "primary" && "text-brand",
        )}
      >
        {value}
      </div>
      {/* The icon rides with the label rather than in a box of its own: at this
          size a filled 44px badge is the loudest thing in the tile, which is
          backwards when the tile exists to show a number. */}
      <div className="mt-1.5 flex items-start gap-1 text-[11px] leading-tight text-muted-foreground">
        <Icon className="mt-px size-3 shrink-0" />
        <span className="min-w-0">{label}</span>
      </div>
    </div>
  );
}
