import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  Bell,
  Camera,
  CheckCircle2,
  MapPin,
  Sparkles,
} from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { SectionKicker } from "@/components/landing/SectionKicker";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { landing } from "@/app/landing-content";

// All copy lives in `landing-content.ts`. Edit text THERE, not here.
export const metadata: Metadata = {
  title: landing.meta.title,
  description: landing.meta.description,
};

function Ticker() {
  const row = (
    <span className="flex shrink-0 items-center">
      {landing.ticker.map((t) => (
        <span key={t} className="flex items-center">
          <span className="px-6 font-heading text-sm tracking-widest">{t}</span>
          <Sparkles className="size-3.5 opacity-60" />
        </span>
      ))}
    </span>
  );
  return (
    <div className="overflow-hidden border-y bg-primary py-3 text-primary-foreground">
      <div className="cd-marquee flex w-max">
        {row}
        {row}
      </div>
    </div>
  );
}

function PhoneMock() {
  const m = landing.phoneMock;
  return (
    <div className="relative mx-auto w-full max-w-[340px]">
      {/* dotted texture behind */}
      <div
        aria-hidden
        className="absolute -inset-10 -z-10"
        style={{
          backgroundImage:
            "radial-gradient(circle, color-mix(in oklab, var(--foreground) 10%, transparent) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
          maskImage:
            "radial-gradient(ellipse 70% 70% at 50% 50%, black, transparent)",
          WebkitMaskImage:
            "radial-gradient(ellipse 70% 70% at 50% 50%, black, transparent)",
        }}
      />
      {/* phone frame */}
      <div className="rounded-[2.6rem] border-[6px] border-foreground bg-background p-3 shadow-2xl">
        <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-foreground/15" />
        {/* app header */}
        <div className="flex items-center justify-between px-1 pb-3">
          <span className="flex items-center gap-1.5">
            <span className="grid size-5 place-items-center rounded-md bg-primary text-primary-foreground">
              <Sparkles className="size-3" />
            </span>
            <span className="font-wordmark text-sm font-semibold tracking-tight">
              Clean Door
            </span>
          </span>
          <Bell className="size-4 text-muted-foreground" />
        </div>
        {/* the real hero card: midnight ink + brass time */}
        <div className="rounded-2xl bg-foreground p-5 text-background">
          <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-background/60">
            <CheckCircle2 className="size-3.5 text-brass-ink" />
            {m.statusLabel}
          </p>
          <div className="mt-1 flex items-end justify-between">
            <span className="font-heading text-4xl text-brass-ink tabular-nums">
              {m.time}
            </span>
            <span className="grid size-11 place-items-center rounded-lg border border-background/20 text-background/70">
              <Camera className="size-4" />
            </span>
          </div>
          <p className="mt-2 text-[11px] text-background/60">{m.note}</p>
        </div>
        {/* week ribbon mini */}
        <div className="mt-3 flex justify-between rounded-xl bg-muted/70 px-3 py-2.5">
          {m.weekDays.map((d, i) => (
            <div key={d} className="flex flex-col items-center gap-1">
              <span
                className={
                  i < 5
                    ? "grid size-5 place-items-center rounded-full bg-foreground text-background"
                    : i === 5
                      ? "grid size-5 place-items-center rounded-full border-2 border-primary"
                      : "grid size-5 place-items-center rounded-full border border-dashed border-border"
                }
              >
                {i < 5 && <CheckCircle2 className="size-2.5" />}
              </span>
              <span className="text-[8px] text-muted-foreground">{d}</span>
            </div>
          ))}
        </div>
      </div>
      {/* floating notification toast */}
      <div className="absolute -right-4 top-16 w-56 rotate-2 rounded-xl border bg-card p-3 shadow-lg md:-right-10">
        <p className="flex items-start gap-2 text-xs">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
            <Bell className="size-3" />
          </span>
          <span>
            <span className="font-semibold">{m.toastName}</span>
            <br />
            <span className="text-muted-foreground">{m.toastBody}</span>
          </span>
        </p>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* ── Header ── */}
      <Navbar />
      <main className="flex-1">
        {/* ── Hero ── */}
        <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-4 pb-20 pt-14 md:grid-cols-2 md:pt-20">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
              <MapPin className="size-3.5" />
              {landing.hero.badge}
            </p>
            <h1 className="font-heading text-[2.6rem] leading-[1.15] tracking-tight md:text-6xl">
              {/* {landing.hero.titleLine1} */}
              <br />
              <span className="inline-block -rotate-1 rounded-xl bg-primary px-3 text-primary-foreground">
                {landing.hero.titleLine2}
              </span>
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-muted-foreground">
              {landing.hero.body}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/join"
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-foreground px-7 text-sm font-semibold text-background transition-transform hover:-translate-y-0.5 sm:w-auto"
              >
                {landing.hero.ctaPrimary}
                <ArrowRight className="size-4" />
              </Link>
              <Link
                href="/how-it-works"
                className="inline-flex h-12 w-full items-center justify-center rounded-xl border px-7 text-sm font-medium transition-colors hover:bg-muted sm:w-auto"
              >
                {landing.hero.ctaSecondary}
              </Link>
            </div>
            <p className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="relative flex size-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-primary" />
              </span>
              {landing.hero.ribbon}
            </p>
          </div>
          <PhoneMock />
        </section>
        {/* ── Ticker ── */}
        <Ticker />
        {/* ── Stats strip ── */}
        <section className="border-b bg-muted/30">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 divide-y px-4 md:grid-cols-3 md:divide-x md:divide-y-0">
            {landing.stats.map((s) => (
              <div key={s.big} className="px-4 py-10 text-center md:px-8">
                <div className="font-heading text-3xl tracking-tight md:text-5xl tabular-nums">
                  {s.big}
                </div>
                <p className="mx-auto mt-2 max-w-40 text-xs leading-snug text-muted-foreground md:text-sm">
                  {s.small}
                </p>
              </div>
            ))}
          </div>
        </section>
        {/* ── Manifesto band ── */}
        <section className="border-y bg-primary/5 py-24 md:py-28">
          <div className="mx-auto w-full max-w-6xl px-4 text-center">
            <p className="text-xs font-medium uppercase tracking-[0.3em] text-muted-foreground">
              {landing.manifesto.kicker}
            </p>
            <h2 className="mx-auto mt-6 max-w-3xl font-heading text-3xl leading-snug tracking-tight text-foreground md:text-5xl">
              {landing.manifesto.titleLine1}
              <br />
              <span className="text-foreground/55">{landing.manifesto.titleLine2}</span>
            </h2>
            <p className="mx-auto mt-6 max-w-md text-sm leading-relaxed text-muted-foreground">
              {landing.manifesto.body}
            </p>
          </div>
        </section>
        {/* ── FAQ ── */}
        <section className="border-t bg-muted/30">
          <div className="mx-auto w-full max-w-3xl px-4 py-24">
            <SectionKicker n="01" label={landing.faq.kicker} />
            <h2 className="mt-4 font-heading text-3xl tracking-tight">
              {landing.faq.title}
            </h2>
            <div className="mt-10 grid gap-3">
              {landing.faq.items.map((item) => (
                <details
                  key={item.q}
                  className="group rounded-xl border bg-card px-5 py-4 transition-colors open:border-foreground/25"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span className="ml-4 grid size-6 shrink-0 place-items-center rounded-full border text-muted-foreground transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {item.a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      {/* ── Footer ── */}
      <SiteFooter />
    </div>
  );
}
