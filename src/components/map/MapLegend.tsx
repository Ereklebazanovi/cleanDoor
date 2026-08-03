/**
 * What the circles mean.
 *
 * The map shipped without one and the first question asked of it was "what do
 * these black and white buttons mean". Fair: three states drawn in one colour
 * are only readable to whoever chose them. Shape carries the meaning here
 * because the palette is monochrome, and shape without a key is a code.
 */
const ITEMS = [
  {
    className: "bg-foreground",
    label: "მოქმედი",
    hint: "სერვისი აქ დღეს მუშაობს",
  },
  {
    className: "border-2 border-foreground",
    label: "გასახსნელად მზადაა",
    hint: "საკმარისი მეზობელი დაგროვდა",
  },
  {
    // Arbitrary width on purpose: it mirrors the 1.5px pin exactly, and
    // Tailwind has no `border-1.5` (the first attempt drew no circle at all).
    className: "border-[1.5px] border-muted-foreground",
    label: "იკრიბება",
    hint: "ჯერ ცოტა მეზობელია",
  },
];

export function MapLegend({ withDraft = false }: { withDraft?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
      {ITEMS.map((i) => (
        <li key={i.label} className="flex items-center gap-2" title={i.hint}>
          <span
            className={`inline-block size-3.5 shrink-0 rounded-full ${i.className}`}
          />
          {i.label}
        </li>
      ))}
      {withDraft && (
        <li className="flex items-center gap-2" title="ის წერტილი, რომელსაც ახლა ნიშნავთ">
          <span className="grid size-3.5 shrink-0 place-items-center rounded-full border-2 border-foreground ring-2 ring-foreground/30">
            <span className="size-1 rounded-full bg-foreground" />
          </span>
          ახალი, ჯერ შეუნახავი
        </li>
      )}
    </ul>
  );
}
