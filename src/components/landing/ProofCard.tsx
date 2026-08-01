import { Camera } from "lucide-react";
import { landing } from "@/app/landing-content";

/**
 * The Proof — the single clearest statement of what this service is.
 *
 * Why it exists: an earlier draft leaned the whole visual language on doors,
 * and the founders rightly pushed back - a door says *where*, never *what*
 * ("is this a door shop? a locksmith?"). What identifies the service is the
 * evening visit and the evidence it leaves: a fixed time, a status, a rhythm.
 *
 * There is deliberately NO photograph here. Stock photos of foreign hallways
 * read as fake, and real ones do not exist yet; a card that states the facts
 * precisely is stronger than one that fakes evidence.
 *
 * It used to be a dark `bg-deep` box with a double border and brass numerals.
 * Two things were wrong with that. It sat in a white section immediately
 * above the evening band, so the page went dark, light, dark within one
 * screen and the band lost its status as the single heavy moment. And its
 * numerals were brass, a second accent, on a page whose accent is oxblood.
 * Light ground now, one hairline, ink numerals.
 *
 * ⚠️ The camera line and `m.note` still sell photo proof, which the founders
 * killed on 2026-07-30. The copy is the user's to rewrite; this component
 * will need the icon and that row removed at the same time.
 */
export function ProofCard() {
  const m = landing.phoneMock;
  return (
    <figure className="border border-border p-6 md:p-8">
      {/* status. The dot is the accent, and the accent means exactly one
          thing across the whole site: this is live right now. Same mark, same
          meaning, as the pulsing dot on the hero tower. */}
      <figcaption className="flex items-center gap-2.5 font-plate text-[0.62rem] tracking-[0.22em] text-muted-foreground">
        <span aria-hidden className="size-1.5 rounded-full bg-brand" />
        {m.statusLabel}
      </figcaption>

      {/* The time: the thing the customer actually buys, and the reason this
          card exists, so it should fill the card rather than sit in a corner
          of it. At 4.75rem in the old 6-column slot it covered 40% of the
          inner width; at 5.5rem in a 5-column slot it covers about 70%. */}
      <div className="mt-4 border-b border-border pb-6">
        <span className="font-num text-[4.25rem] font-semibold leading-none tracking-[-0.04em] text-foreground tabular-nums md:text-[5.5rem]">
          {m.time}
        </span>
      </div>

      {/* the rhythm: seven evenings, not a one-off */}
      <div className="mt-6 flex items-center justify-between">
        {m.weekDays.map((d, i) => (
          <div key={d} className="flex flex-col items-center gap-2.5">
            <span
              aria-hidden
              className={
                i < 5
                  ? "size-1.5 rounded-full bg-foreground"
                  : "size-1.5 rounded-full bg-foreground/20"
              }
            />
            <span className="font-plate text-[0.55rem] tracking-[0.12em] text-muted-foreground">
              {d}
            </span>
          </div>
        ))}
      </div>

      {/* the evidence, named rather than faked */}
      <p className="mt-7 flex items-center gap-2.5 border-t border-border pt-4 font-plate text-[0.58rem] tracking-[0.2em] text-muted-foreground">
        <Camera className="size-3.5 shrink-0 text-foreground/45" />
        {m.toastBody}
      </p>

      <p className="mt-3 text-[0.8rem] leading-relaxed text-muted-foreground">
        {m.note}
      </p>
    </figure>
  );
}
