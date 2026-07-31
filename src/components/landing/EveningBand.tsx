import { landing } from "@/app/landing-content";
import { SectionLabel } from "./SectionLabel";

/**
 * The Evening — the service told as a sequence of times, on an actual timeline.
 *
 * This replaced a photographic band. Stock photography of foreign apartment
 * corridors read as fake and, worse, as somebody else's building; and real
 * photography does not exist yet. So the heavy moment of the page is carried
 * by type and numerals instead, which is both honest and more precise: three
 * timestamps state exactly what the service does, with no imagery to misread.
 *
 * REBUILT 2026-07-31, for two reasons the user was right about.
 *
 * 1. It read as machine-made, and the reason was structural rather than
 *    textual: three equal columns, each with a figure, a bold title and a
 *    paragraph of matching length, is the single most common section on the
 *    web. Worse, this site used that same shape THREE times (here, the
 *    benefits grid, the waitlist steps). Repetition of form is what reads as
 *    generated, not the words.
 *
 *    So this is now a real timeline: one continuous rule running across the
 *    page with a mark on it per moment. It is the only section on the site
 *    whose content is inherently temporal, and it is now the only one whose
 *    form says so. The rule is continuous because each cell draws a full
 *    width hairline and the grid closes to `gap-0` at md; the horizontal
 *    breathing room lives on the text inside, never on the cell.
 *
 * 2. The dark ground is gone. `--deep` is a warm dark grey that reads muddy
 *    brown on screen rather than as a decisive black, and it was the last
 *    surface still arguing with the near-white system the rest of the site
 *    now runs on. The weight here comes from the scale of the numerals.
 *
 * When real photographs of actual visits exist, they belong here.
 *
 * ⚠️ `landing-content.ts` still puts a green ✅ emoji inside step 03's text
 * (and in `phoneMock.toastBody`). An emoji in body copy undoes the tone this
 * page is built for. The copy is the user's to rewrite.
 */
export function EveningBand() {
  const steps = landing.timeline.steps;
  return (
    <section className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
      <SectionLabel>{landing.timeline.kicker}</SectionLabel>

      <div className="mt-12 grid gap-12 md:grid-cols-3 md:gap-0">
        {steps.map((step, i) => (
          <div key={step.time}>
            <div className="flex items-baseline gap-3 md:pr-10">
              <span className="font-num text-[2.6rem] font-semibold leading-none tracking-[-0.03em] text-foreground tabular-nums md:text-[3.1rem]">
                {step.time}
              </span>
              <span className="font-plate text-[0.6rem] tracking-[0.22em] text-muted-foreground">
                {String(i + 1).padStart(2, "0")}
              </span>
            </div>

            {/* The rail. Full cell width so the segments meet and read as one
                line; the ring punches the hairline out behind each mark. */}
            <div
              aria-hidden
              className="relative my-7 h-px w-full bg-foreground/15"
            >
              <span className="absolute left-0 top-1/2 size-[7px] -translate-y-1/2 rounded-full bg-foreground ring-4 ring-background" />
            </div>

            <div className="md:pr-10">
              <h3 className="font-heading text-[1.02rem] font-semibold leading-snug">
                {step.title}
              </h3>
              <p className="mt-3 max-w-[34ch] text-sm leading-[1.8] text-muted-foreground">
                {step.text}
              </p>
            </div>
          </div>
        ))}
      </div>

      <p className="mt-14 max-w-[52ch] text-sm leading-[1.8] text-muted-foreground">
        {landing.timeline.subtitle}
      </p>
    </section>
  );
}
