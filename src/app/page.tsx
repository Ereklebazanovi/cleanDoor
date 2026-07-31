import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { PlateNumber } from "@/components/landing/Plate";
import { SectionLabel } from "@/components/landing/SectionLabel";
import { SpecList } from "@/components/landing/SpecList";
import { EveningBand } from "@/components/landing/EveningBand";
import { ProofCard } from "@/components/landing/ProofCard";
import { landing } from "@/app/landing-content";

// All copy lives in `landing-content.ts`. Edit text THERE, not here.
export const metadata: Metadata = {
  title: landing.meta.title,
  description: landing.meta.description,
};

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />
      <main className="flex-1">
        {/* ── Hero ──────────────────────────────────────────────────────────
              Words left, a keyed-out tower right, dissolving into the page.
              An earlier version of this comment described a dusk photograph
              with a warm lit window and brass as the only warm things on
              screen; none of that is true any more. The subject is a cutout
              on near white and the page's only colour is the live dot.

              No local background. The hero used to override the page ground
              with its own white, which is exactly what produced the visible
              seam under the header. `--background` is now that near white, so
              header and hero are one surface. ─────────────────────────────── */}
        <section className="relative">
          <div className="mx-auto w-full max-w-6xl px-6 pb-16 pt-12 md:pb-24 md:pt-20">
            {/* Words left, tower right, on one row.
                The words used to sit in two columns above a full width picture,
                which was right for the old artwork: that one was a 1.83:1 crop,
                wide and shallow, and needed a wide shallow band. The subject is
                now the opposite shape, a tall tower, and in a full width band it
                could only ever occupy the middle third with the outer two
                thirds left empty. A tall subject needs a tall frame, so it gets
                its own column and the words consolidate into one. */}
            <div className="md:grid md:grid-cols-12 md:items-center md:gap-10 lg:gap-14">
              <div className="md:col-span-7">
                {/* Every grey in this column came up a step. They were tuned
                    when the page was fighting a heavy photograph; against a
                    dissolving cutout on near white they had gone limp. */}
                <span className="font-plate text-[0.58rem] tracking-[0.2em] text-foreground/55 md:text-[0.62rem]">
                  {landing.hero.badge}
                </span>

                <h1 className="mt-5 font-heading text-[2.4rem] font-semibold leading-[1.1] tracking-[-0.02em] text-foreground md:mt-6 md:text-[3.4rem] lg:text-[4rem]">
                  {landing.hero.titleLine2}
                </h1>

                {/* One rule, on the subtitle's baseline. This is the single
                    hairline the reference allows itself, and it is what stops
                    the block below the headline reading as an undifferentiated
                    stack of paragraphs. One is a device; three would be the
                    newspaper front page we already threw out. */}
                <div className="mt-5 flex items-center gap-5 md:mt-6">
                  <span
                    aria-hidden
                    className="hidden h-px w-16 shrink-0 bg-foreground/35 sm:block"
                  />
                  <p className="max-w-[32ch] text-[1.05rem] leading-[1.6] text-foreground/60 md:text-[1.2rem]">
                    {landing.manifesto.titleLine2}
                  </p>
                </div>

                <p className="mt-7 max-w-[46ch] text-[0.9rem] leading-[1.9] text-foreground/75 md:text-[0.94rem]">
                  {landing.hero.body}
                </p>

                {/* Ink, not the accent. The oxblood pill was tried here and
                    it fought the concept: this page now works the way the
                    reference does, which is white ground, black type, and
                    colour rationed down to a single small mark. A filled
                    accent shape that size cannot be the only colour on a page
                    AND be restrained. The accent survives as the live dot.

                    Ink also answers the second request, which was for more
                    bite: black on near white is the sharpest edge available. */}
                <div className="mt-8 flex flex-col items-stretch gap-3.5 sm:flex-row sm:items-center sm:gap-5">
                  <Link
                    href="/join"
                    className="group inline-flex h-[3.25rem] items-center justify-center gap-3 rounded-full bg-foreground px-9 text-[0.82rem] font-medium text-background transition-opacity hover:opacity-85 sm:w-auto"
                  >
                    {landing.hero.ctaPrimary}
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                  </Link>
                  <Link
                    href="/how-it-works"
                    className="inline-flex h-[3.25rem] items-center justify-center rounded-full border border-foreground/30 px-8 text-[0.82rem] font-medium text-foreground transition-colors hover:border-foreground hover:bg-foreground hover:text-background sm:w-auto"
                  >
                    {landing.hero.ctaSecondary}
                  </Link>
                </div>

                {/* The scarcity line, moved up out of the picture's caption.
                    It was only ever a caption because it happened to sit
                    under the photograph; it is really a footnote to the
                    buttons, and it belongs next to them. Text unchanged. */}
                <p className="mt-7 max-w-[52ch] text-[0.74rem] leading-[1.8] text-foreground/50">
                  {landing.hero.ribbon}
                </p>
              </div>

              {/* The tower, standing on the page rather than hung on it.
                  `/tower.png` is a render with its studio background keyed out
                  (flood filled inward from the border, feathered ~2px) and
                  then cropped to the subject plus a margin, 681x768. The
                  source render lives at `public/_wip/burtal.png`, which is
                  gitignored on purpose: candidates in `public/` are shipped on
                  every deploy, and the eight that were tracked here once cost
                  50MB of git history. Re-run the cutout from there if it ever
                  needs regenerating at a different crop.
                  The transparency is the whole point: it is what lets the disc
                  sit behind the building and what makes the base dissolve into
                  the page with no edge to hide.

                  In this crop the building spans x 11.5% to 88.4%, and its
                  vertical corner, where the two visible faces meet, is at
                  52.1%. The marker has to stay on one face or the other. */}
              <div className="relative mt-14 md:col-span-5 md:mt-0">
                {/* The pale disc, mostly hidden behind the building and
                    showing as a crescent either side. It is the only geometry
                    on the page, and it gives the dissolving base something to
                    dissolve into so it reads as intentional. Kept inside the
                    column: overflowing it to the right would put the page at
                    risk of scrolling sideways at exactly 1152px. */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute left-1/2 top-[-6%] aspect-square w-[98%] -translate-x-1/2 rounded-full bg-muted"
                />

                {/* No frame, no radius, no shadow, and no brightness lift:
                    with the background keyed out there is no longer a sky to
                    match to the page. Sepia only, because the render is a
                    cool grey and the page is warm. */}
                <Image
                  src="/tower.png"
                  alt=""
                  width={681}
                  height={768}
                  priority
                  sizes="(max-width: 767px) 92vw, 450px"
                  className="mask-dissolve relative h-auto w-full contrast-[1.07] sepia-[0.12]"
                />

                <div className="absolute inset-0" aria-hidden>
                  {/* One element, two behaviours. On desktop the row is right
                      aligned to end at 24%, so the dot lands on the building's
                      left face and the card overflows leftwards into the
                      column gap, off the facade. On a phone the column is too
                      narrow for that to clear the screen edge, so the row
                      reverses and the card reads inward across the building
                      instead. */}
                  <div className="absolute left-[20%] top-[34%] flex -translate-y-1/2 flex-row-reverse items-center md:left-0 md:w-[24%] md:flex-row md:justify-end">
                    {/* Card and shadow both pulled right back. The old
                        rgba(0,0,0,0.4) was sized for a dark photograph; on a
                        page that is now near white it read as a sticker. */}
                    <div className="shrink-0 rounded-[3px] bg-card px-3 py-2.5 shadow-[0_10px_30px_-16px_rgba(28,27,25,0.35)] md:px-4 md:py-3.5">
                      <div className="font-num text-[1.1rem] font-semibold leading-none text-foreground tabular-nums md:text-[1.5rem]">
                        {landing.phoneMock.time}
                      </div>
                      <div className="mt-1.5 font-plate text-[0.48rem] leading-none tracking-[0.14em] text-muted-foreground md:mt-2 md:text-[0.56rem]">
                        {landing.phoneMock.statusLabel}
                      </div>
                    </div>
                    {/* Neutral leader line. It used to be tinted, which meant
                        the accent appeared twice within one small element and
                        neither instance read as deliberate. */}
                    <span className="h-px w-4 shrink-0 bg-foreground/25 md:w-8" />
                    {/* The live dot is now the ONLY colour on the page. It is
                        the one thing in the picture that is happening right
                        now, so it is the one thing allowed to be a colour. */}
                    <span className="relative flex size-2 shrink-0 md:size-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-45" />
                      <span className="relative inline-flex size-2 rounded-full bg-brand ring-4 ring-background/70 md:size-2.5" />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── The proof, on paper.
              Every content section on this page now runs `py-20 md:py-28`.
              They used to alternate between that and `py-16 md:py-24` with no
              reason behind which got which, and uneven vertical rhythm is one
              of the things that separates a considered page from an assembled
              one. ── */}
        <section className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
          <div className="grid gap-12 md:grid-cols-12 md:gap-12">
            <div className="md:col-span-6">
              <SectionLabel>{landing.manifesto.kicker}</SectionLabel>
              <h2 className="mt-6 max-w-[18ch] font-heading text-[1.7rem] font-bold leading-tight tracking-[-0.015em] md:text-[2.4rem]">
                {landing.manifesto.titleLine1}
                <br />
                <span className="text-muted-foreground">
                  {landing.manifesto.titleLine2}
                </span>
              </h2>
              <p className="mt-6 max-w-[44ch] text-[0.95rem] leading-[1.9] text-muted-foreground">
                {landing.manifesto.body}
              </p>
            </div>
            <div className="md:col-span-6 md:pl-4">
              <ProofCard />
            </div>
          </div>
        </section>

        {/* ── The evening, stated as three timestamps on a dark ground.
              This is the page's heavy moment; it carries no photography. ── */}
        <EveningBand />

        {/* ── Figures, cut at plate scale.
              No grey panel and no vertical dividers. This section used to be
              `bg-muted/50` between two `border-border` rules, with a rule
              between each figure on top of that: six rules and a tone change
              to present three numbers. The numbers are large enough to hold
              their own columns without being fenced. ── */}
        <section className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
          <div className="grid gap-12 md:grid-cols-3 md:gap-16">
            {landing.stats.map((s) => (
              <div key={s.big}>
                {/* No rule above these, deliberately. The timeline directly
                    overhead opens every column with one, and repeating it
                    here would make two adjacent sections read as one. The
                    scale of the figure is the whole device. */}
                <PlateNumber className="block text-[2.6rem] md:text-[3.4rem]">
                  {s.big}
                </PlateNumber>
                <p className="mt-5 max-w-[24ch] text-sm leading-[1.75] text-muted-foreground">
                  {s.small}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ── What you get, as a specification list rather than a grid of
              blocks. See `SpecList` for why the form changed. ── */}
        <section className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
          <SectionLabel>{landing.benefits.kicker}</SectionLabel>
          <h2 className="mt-6 max-w-lg font-heading text-[1.75rem] font-bold leading-[1.2] tracking-[-0.015em] md:text-[2.5rem]">
            {landing.benefits.title}
          </h2>
          <div className="mt-12">
            <SpecList items={landing.benefits.items} />
          </div>
        </section>

        {/* ── FAQ. Plain ground: the grey panel it used to sit on was the
              page's fourth tone and it fenced off the one section a reader
              actually scans. ── */}
        <section>
          <div className="mx-auto w-full max-w-6xl px-6 pb-20 md:pb-28">
            <div className="grid gap-10 md:grid-cols-12 md:gap-10">
              <div className="md:col-span-4">
                <SectionLabel>{landing.faq.kicker}</SectionLabel>
                <h2 className="mt-6 font-heading text-[1.6rem] font-bold leading-tight tracking-[-0.015em] md:text-[2.1rem]">
                  {landing.faq.title}
                </h2>
              </div>
              <div className="md:col-span-8">
                {landing.faq.items.map((item, i) => (
                  <details
                    key={item.q}
                    className="group border-t border-border py-5 last:border-b"
                  >
                    <summary className="flex cursor-pointer list-none items-start gap-5 text-[0.95rem] font-medium leading-snug [&::-webkit-details-marker]:hidden">
                      <span className="font-num mt-0.5 shrink-0 text-xs font-semibold text-foreground/35 tabular-nums">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="flex-1">{item.q}</span>
                      <span className="mt-0.5 shrink-0 text-lg leading-none text-muted-foreground transition-transform duration-300 group-open:rotate-45">
                        +
                      </span>
                    </summary>
                    <p className="mt-4 max-w-[62ch] pl-9 text-sm leading-[1.8] text-muted-foreground">
                      {item.a}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
