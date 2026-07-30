/** Section label in the editorial style: number, hairline, kicker. */
export function SectionKicker({ n, label }: { n: string; label: string }) {
  return (
    <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-[0.25em] text-muted-foreground">
      <span className="font-heading text-sm tracking-widest text-brass">
        {n}
      </span>
      <span className="h-px w-8 bg-brass/50" />
      {label}
    </div>
  );
}
