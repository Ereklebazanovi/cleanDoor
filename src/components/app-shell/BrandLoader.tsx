import { Sparkles } from "lucide-react";

/** Branded loading state: pulsing logo tile instead of a bare spinner/text. */
export function BrandLoader({ label = "იტვირთება…" }: { label?: string }) {
  return (
    <div className="grid min-h-full flex-1 place-items-center p-10">
      <div className="flex flex-col items-center gap-3">
        <span className="grid size-11 animate-pulse place-items-center rounded-xl bg-primary text-primary-foreground">
          <Sparkles className="size-5" />
        </span>
        <span className="text-sm text-muted-foreground">{label}</span>
      </div>
    </div>
  );
}
