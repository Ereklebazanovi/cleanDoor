/**
 * The engraved caption that opens a section.
 *
 * This existed three times, copy-pasted into `/`, `/how-it-works` and `/join`,
 * which is exactly how the three pages drifted apart. One definition now, so
 * a change to the device lands everywhere at once.
 *
 * The rule is ink at low opacity, not brass. The page runs a single accent and
 * it means one thing (see `--brand` in `globals.css`); a second warm colour
 * used decoratively on every section heading is what made the colours look
 * scattered down the page.
 */
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-3 font-plate text-[0.68rem] tracking-[0.26em] text-muted-foreground">
      <span aria-hidden className="h-px w-6 bg-foreground/30" />
      {children}
    </span>
  );
}
