import { CloudOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * "This came off the disk, not the server."
 *
 * 📴 Firestore keeps an on-disk cache (see `@/lib/firebase`), which is what
 * lets the app open at all without signal. The cost is that a snapshot can
 * arrive already looking authoritative while being minutes or hours old, and
 * on these screens that is not a cosmetic difference: a stale
 * "ვიზიტი შესრულებულია" answers today's only real question incorrectly.
 *
 * So wherever a screen shows operational state, it shows this too whenever
 * `metadata.fromCache` is set. Small, grey, and never in the way — it is a
 * qualifier on the answer above it, not an error.
 */
export function OfflineNotice({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex items-start gap-2 text-xs leading-relaxed text-muted-foreground",
        className,
      )}
    >
      <CloudOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
