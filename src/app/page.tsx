import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Bell, Camera, CheckCircle2 } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { landing } from "@/app/landing-content";

// All copy lives in `landing-content.ts`. Edit text THERE, not here.
export const metadata: Metadata = {
  title: landing.meta.title,
  description: landing.meta.description,
};

/** Small caps label over a hairline. The page's only structural device. */
function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-3 text-[0.68rem] font-medium uppercase tracking-[0.3em] text-muted-foreground">
      <span className="h-px w-6 bg-brass" />
      {children}
    </span>
  );
}

/**
 * Product shot. Deliberately plain: no dotted backdrop, no rotated floating
 * toast, no drop shadow theatre. The screen itself is the argument.
 */
function PhoneMock() {
  const m = landing.phoneMock;
  return (
    <div className="mx-auto w-full max-w-[310px]">
      <div className="border border-foreground/15 bg-card p-3">
        {/* app header */}
        <div className="flex items-center justify-between border-b border-border px-1 pb-3">
          <span className="font-wordmark text-sm tracking-[0.02em]">
            Clean Door
          </span>
          <Bell className="size-3.5 text-muted-foreground" />
        </div>
        {/* the hero card: ink ground, brass time */}
        <div className="mt-3 bg-foreground p-5 text-background">
          <p className="flex items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.2em] text-background/55">
            <CheckCircle2 className="size-3 text-brass-ink" />
            {m.statusLabel}
          </p>
          <div className="mt-2 flex items-end justify-between">
            <span className="font-heading text-[2.75rem] leading-none tracking-tight text-brass-ink tabular-nums">
              {m.time}
            </span>
            <span className="grid size-10 place-items-center border border-background/20 text-background/60">
              <Camera className="size-4" />
            </span>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-background/55">
            {m.note}
          </p>
        </div>
        {/* week ribbon */}
        <div className="mt-3 flex justify-between px-1 pb-1">
          {m.weekDays.map((d, i) => (
            <div key={d} className="flex flex-col items-center gap-1.5">
              <span
                className={
                  i < 5
                    ? "grid size-5 place-items-center bg-foreground text-background"
                    : i === 5
                      ? "grid size-5 place-items-center border border-foreground"
                      : "grid size-5 place-items-center border border-dashed border-border"
                }
              >
                {i < 5 && <CheckCircle2 className="size-2.5" />}
              </span>
              <span className="text-[8px] uppercase tracking-wider text-muted-foreground">
                {d}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />
      <main className="flex-1">
        {/* ── Hero: type-led, asymmetric ── */}
        <section className="mx-auto w-full max-w-6xl px-6 pb-24 pt-16 md:pb-32 md:pt-24">
          <div className="grid items-end gap-16 md:grid-cols-12 md:gap-10">
            <div className="md:col-span-7">
              <Eyebrow>{landing.hero.badge}</Eyebrow>
              <h1 className="mt-7 font-heading text-[2.75rem] leading-[1.06] tracking-tight md:text-[4.25rem]">
                {landing.hero.titleLine2}
              </h1>
              <div className="mt-10 h-px w-full bg-border" />
              <p className="mt-7 max-w-[46ch] text-[0.95rem] leading-[1.85] text-muted-foreground">
                {landing.hero.body}
              </p>
              <div className="mt-10 flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:gap-9">
                <Link
                  href="/join"
                  className="group inline-flex h-12 w-full items-center justify-center gap-3 bg-foreground px-9 text-[0.8rem] font-medium uppercase tracking-[0.16em] text-background transition-opacity hover:opacity-85 sm:w-auto"
                >
                  {landing.hero.ctaPrimary}
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
                </Link>
                <Link
                  href="/how-it-works"
                  className="border-b border-foreground/25 pb-1 text-[0.8rem] font-medium uppercase tracking-[0.16em] transition-colors hover:border-foreground"
                >
                  {landing.hero.ctaSecondary}
                </Link>
              </div>
            </div>
            <div className="md:col-span-5">
              <PhoneMock />
            </div>
          </div>
          <p className="mt-16 max-w-[52ch] border-t border-border pt-5 text-xs leading-relaxed text-muted-foreground">
            {landing.hero.ribbon}
          </p>
        </section>

        {/* ── Index strip: the old marquee, now a still contents bar ── */}
        <section className="border-y border-border">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
            {landing.ticker.map((t, i) => (
              <span
                key={t}
                className={`border-border px-6 py-5 text-[0.66rem] font-medium uppercase leading-relaxed tracking-[0.18em] text-muted-foreground ${
                  i % 2 === 1 ? "border-l" : ""
                } md:border-l md:first:border-l-0 lg:[&:nth-child(4n+1)]:border-l ${
                  i >= 2 ? "border-t md:border-t-0" : ""
                }`}
              >
                {t}
              </span>
            ))}
          </div>
        </section>

        {/* ── Stats: numerals as display type ── */}
        <section className="mx-auto w-full max-w-6xl px-6 py-24 md:py-32">
          <div className="grid gap-14 md:grid-cols-3 md:gap-0">
            {landing.stats.map((s, i) => (
              <div
                key={s.big}
                className={`md:px-10 ${i > 0 ? "md:border-l md:border-border" : ""} ${i === 0 ? "md:pl-0" : ""}`}
              >
                <div className="font-heading text-[2.5rem] leading-none tracking-tight md:text-[3.25rem] tabular-nums">
                  {s.big}
                </div>
                <p className="mt-5 max-w-[26ch] text-sm leading-[1.75] text-muted-foreground">
                  {s.small}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Manifesto: a pull quote, not a black slab ── */}
        <section className="border-y border-border bg-muted/40">
          <div className="mx-auto w-full max-w-6xl px-6 py-24 md:py-36">
            <div className="max-w-3xl">
              <Eyebrow>{landing.manifesto.kicker}</Eyebrow>
              <h2 className="mt-8 font-heading text-[2rem] leading-[1.25] tracking-tight md:text-[3.1rem]">
                {landing.manifesto.titleLine1}
                <br />
                <span className="text-muted-foreground">
                  {landing.manifesto.titleLine2}
                </span>
              </h2>
              <p className="mt-9 max-w-[52ch] text-[0.95rem] leading-[1.85] text-muted-foreground">
                {landing.manifesto.body}
              </p>
            </div>
          </div>
        </section>

        {/* ── FAQ: hairline rows, no boxes ── */}
        <section className="mx-auto w-full max-w-6xl px-6 py-24 md:py-32">
          <div className="grid gap-12 md:grid-cols-12 md:gap-10">
            <div className="md:col-span-4">
              <Eyebrow>{landing.faq.kicker}</Eyebrow>
              <h2 className="mt-7 font-heading text-[1.9rem] leading-tight tracking-tight md:text-[2.4rem]">
                {landing.faq.title}
              </h2>
            </div>
            <div className="md:col-span-8">
              {landing.faq.items.map((item) => (
                <details
                  key={item.q}
                  className="group border-t border-border py-5 last:border-b"
                >
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-6 text-[0.95rem] font-medium leading-snug [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span className="mt-0.5 shrink-0 text-lg leading-none text-muted-foreground transition-transform duration-300 group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-4 max-w-[62ch] text-sm leading-[1.8] text-muted-foreground">
                    {item.a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
