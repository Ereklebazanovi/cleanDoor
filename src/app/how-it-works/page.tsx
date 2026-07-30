import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Bell, CheckCircle2 } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { SectionKicker } from "@/components/landing/SectionKicker";
import { SiteFooter } from "@/components/landing/SiteFooter";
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
        {/* ── 01 · timeline ── */}
        <section className="mx-auto w-full max-w-6xl px-4 pt-16 pb-24 md:pt-20">
          <div className="grid gap-12 md:grid-cols-[1fr_1.3fr]">
            <div className="md:sticky md:top-24 md:self-start">
              <SectionKicker n="01" label={landing.timeline.kicker} />
              <h2 className="mt-4 font-heading text-3xl leading-snug tracking-tight md:text-4xl">
                {landing.timeline.titleLine1}
                <br />
                {landing.timeline.titleLine2}
              </h2>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
                {landing.timeline.subtitle}
              </p>
            </div>
            <div className="relative pl-8">
              {/* timeline hairline */}
              <span
                aria-hidden
                className="absolute left-[7px] top-3 h-[calc(100%-24px)] w-px bg-border"
              />
              <div className="grid gap-6">
                {landing.timeline.steps.map((step, i) => (
                  <div key={step.time} className="relative">
                    <span
                      className={
                        i === 1
                          ? "absolute -left-8 top-1.5 grid size-[15px] place-items-center rounded-full bg-primary"
                          : i === 2
                            ? "absolute -left-8 top-1.5 size-[15px] rounded-full border-2 border-primary bg-background"
                            : "absolute -left-8 top-1.5 size-[15px] rounded-full border-2 border-border bg-background"
                      }
                    >
                      {i === 1 && (
                        <span className="size-1.5 rounded-full bg-primary-foreground" />
                      )}
                    </span>
                    <p className="font-heading text-lg tracking-tight tabular-nums">
                      {step.time}
                    </p>
                    {i === 1 ? (
                      <div className="mt-2 rounded-2xl bg-foreground p-5 text-background">
                        <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-background/60">
                          <CheckCircle2 className="size-4 text-brass-ink" />
                          {step.title}
                        </p>
                        <p className="mt-2 text-sm text-background/70">
                          {step.text}
                        </p>
                      </div>
                    ) : i === 2 ? (
                      <div className="mt-2 flex items-start gap-3 rounded-2xl border bg-card p-5">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                          <Bell className="size-4" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold">{step.title}</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {step.text}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 rounded-2xl border bg-card p-5">
                        <p className="text-sm font-semibold">{step.title}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {step.text}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
        {/* ── 02 · waitlist ── */}
        <section className="mx-auto w-full max-w-6xl border-t px-4 py-24">
          <SectionKicker n="02" label={landing.waitlist.kicker} />
          <h2 className="mt-4 font-heading text-3xl tracking-tight md:text-4xl">
            {landing.waitlist.title}
          </h2>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            {landing.waitlist.subtitle}
          </p>
          <div className="mt-12 grid gap-10 md:grid-cols-3">
            {landing.waitlist.steps.map((step) => (
              <div key={step.n} className="group relative">
                <span className="font-heading text-6xl leading-none text-foreground/10 transition-colors group-hover:text-primary">
                  {step.n}
                </span>
                <h3 className="mt-4 font-heading text-xl tracking-tight">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {step.text}
                </p>
                {"fillLabel" in step && (
                  <div className="mt-4 rounded-xl border bg-card p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{step.fillLabel}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {step.fillValue}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full w-2/3 rounded-full bg-primary" />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
        {/* ── 03 · benefits ── */}
        <section className="mx-auto w-full max-w-6xl border-t px-4 py-24">
          <SectionKicker n="03" label={landing.benefits.kicker} />
          <h2 className="mt-4 max-w-md font-heading text-3xl tracking-tight md:text-4xl">
            {landing.benefits.title}
          </h2>
          <div className="mt-10 grid gap-0">
            {landing.benefits.items.map((f) => (
              <div
                key={f.n}
                className="group grid gap-2 border-t py-6 transition-colors last:border-b hover:bg-muted/30 md:grid-cols-[80px_240px_1fr] md:items-baseline md:gap-6 md:px-2"
              >
                <span className="font-heading text-2xl text-foreground/15 transition-colors group-hover:text-primary tabular-nums">
                  {f.n}
                </span>
                <h3 className="font-heading text-lg tracking-tight">{f.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {f.text}
                </p>
              </div>
            ))}
          </div>
        </section>
        {/* ── CTA → /join ── */}
        <section className="border-t bg-foreground py-20 text-background">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-6 px-4 text-center">
            <h2 className="font-heading text-3xl leading-snug tracking-tight md:text-4xl">
              {landing.earlyAccess.titleA}{" "}
              <span className="text-brass-ink">{landing.earlyAccess.titleB}</span>
            </h2>
            <Link
              href="/join"
              className="inline-flex h-12 items-center gap-2 rounded-xl bg-background px-7 text-sm font-semibold text-foreground transition-transform hover:-translate-y-0.5"
            >
              {landing.hero.ctaPrimary}
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
