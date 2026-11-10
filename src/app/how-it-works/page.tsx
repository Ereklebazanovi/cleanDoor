import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { Plate, PlateNumber } from "@/components/landing/Plate";
import { SectionLabel } from "@/components/landing/SectionLabel";
import { SpecList } from "@/components/landing/SpecList";
import { landing } from "@/app/landing-content";

// Copy lives in `landing-content.ts`. Edit text THERE, not here.
export const metadata: Metadata = {
  title: `${landing.timeline.kicker} | Clean Door`,
  description: landing.timeline.subtitle,
};

export default function HowItWorksPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />
      <main className="flex-1">
        {/* ── 01 · the evening, minute by minute ── */}
        <section className="mx-auto w-full max-w-6xl px-6 pb-16 pt-14 md:pb-24 md:pt-20">
          <SectionLabel>{landing.timeline.kicker}</SectionLabel>
          <div className="mt-8 grid gap-10 md:grid-cols-12">
            <h1 className="font-heading text-[2.2rem] font-bold leading-[1.12] tracking-[-0.02em] md:col-span-7 md:text-[3.2rem]">
              {landing.timeline.titleLine1}
              <br />
              {landing.timeline.titleLine2}
            </h1>
            <p className="max-w-[42ch] text-[0.95rem] leading-[1.9] text-muted-foreground md:col-span-5 md:pt-3">
              {landing.timeline.subtitle}
            </p>
          </div>
          <div className="mt-12 grid gap-x-12 gap-y-10 md:grid-cols-3">
            {landing.timeline.steps.map((step, i) => (
              // The middle step used to be filled dark as a visual accent.
              // With the plate no longer a box there is nothing to fill, and
              // singling out step 02 said something about it that is not
              // true: the three steps are equal.
              <Plate key={step.time} n={step.time} label={`0${i + 1}`}>
                <h3 className="font-heading text-[1.05rem] font-semibold leading-snug">
                  {step.title}
                </h3>
                <p className="mt-3 text-sm leading-[1.8] text-muted-foreground">
                  {step.text}
                </p>
              </Plate>
            ))}
          </div>
        </section>


        {/* ── 02 · waitlist to service ── */}
        <section className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
          <SectionLabel>{landing.waitlist.kicker}</SectionLabel>
          <div className="mt-8 grid gap-10 md:grid-cols-12">
            <h2 className="font-heading text-[1.75rem] font-bold leading-[1.2] tracking-[-0.015em] md:col-span-6 md:text-[2.5rem]">
              {landing.waitlist.title}
            </h2>
            <p className="max-w-[42ch] text-[0.95rem] leading-[1.9] text-muted-foreground md:col-span-6 md:pt-2">
              {landing.waitlist.subtitle}
            </p>
          </div>
          <div className="mt-12 grid gap-x-12 gap-y-10 md:grid-cols-3">
            {landing.waitlist.steps.map((step) => (
              <Plate key={step.n} n={step.n}>
                <h3 className="font-heading text-[1.05rem] font-semibold leading-snug">
                  {step.title}
                </h3>
                <p className="mt-3 text-sm leading-[1.8] text-muted-foreground">
                  {step.text}
                </p>
                {"fillLabel" in step && (
                  <div className="mt-5 border-t border-border pt-3">
                    <div className="flex items-baseline justify-between">
                      <span className="font-plate text-[0.6rem] tracking-[0.2em] text-muted-foreground">
                        {step.fillLabel}
                      </span>
                      <PlateNumber className="text-sm text-foreground">
                        {step.fillValue}
                      </PlateNumber>
                    </div>
                    {/* The fill bar is ink, not brass. It reports how full a
                        building is, which is a figure, not a live event, so
                        it does not earn the accent either. */}
                    <div className="mt-2 h-[3px] w-full bg-border">
                      <span className="block h-full w-2/3 bg-foreground" />
                    </div>
                  </div>
                )}
              </Plate>
            ))}
          </div>
        </section>

        {/* ── 03 · what you get. Plain ground, like every other section. ── */}
        <section>
          <div className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
            <SectionLabel>{landing.benefits.kicker}</SectionLabel>
            <h2 className="mt-6 max-w-lg font-heading text-[1.75rem] font-bold leading-[1.2] tracking-[-0.015em] md:text-[2.5rem]">
              {landing.benefits.title}
            </h2>
            {/* Same list form as the landing page. These are the same four
                items from the same content file; rendering them one way there
                and another way here is how two pages stop feeling like one
                product. */}
            <div className="mt-12">
              <SpecList items={landing.benefits.items} />
            </div>
          </div>
        </section>

        {/* ── CTA ── */}
        <section className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
          <div className="flex flex-col items-start justify-between gap-8 border-t border-border pt-10 md:flex-row md:items-end">
            <h2 className="max-w-xl font-heading text-[1.6rem] font-bold leading-tight tracking-[-0.015em] md:text-[2.2rem]">
              {landing.earlyAccess.titleA}{" "}
              <span className="text-muted-foreground">
                {landing.earlyAccess.titleB}
              </span>
            </h2>
            <Link
              href="/register"
              className="group inline-flex h-12 shrink-0 items-center gap-3 bg-foreground px-8 font-plate text-[0.7rem] tracking-[0.2em] text-background transition-opacity hover:opacity-85"
            >
              {landing.hero.ctaPrimary}
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
