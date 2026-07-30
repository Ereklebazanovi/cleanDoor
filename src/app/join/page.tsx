import type { Metadata } from "next";
import { Navbar } from "@/components/landing/Navbar";
import { EarlyAccessForm } from "@/components/landing/EarlyAccessForm";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { landing } from "@/app/landing-content";

// Copy lives in `landing-content.ts`. Edit text THERE, not here.
export const metadata: Metadata = {
  title: `${landing.earlyAccess.titleA} | Clean Door`,
  description: landing.earlyAccess.body,
};

export default function JoinPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />
      <main className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
          <div className="grid gap-14 md:grid-cols-12 md:gap-12">
            <div className="md:col-span-6">
              <span className="inline-flex items-center gap-3 text-[0.68rem] font-medium uppercase tracking-[0.3em] text-muted-foreground">
                <span className="h-px w-6 bg-brass" />
                {landing.waitlist.kicker}
              </span>
              <h1 className="mt-7 font-heading text-[2.4rem] leading-[1.12] tracking-tight md:text-[3.4rem]">
                {landing.earlyAccess.titleA}{" "}
                <span className="text-muted-foreground">
                  {landing.earlyAccess.titleB}
                </span>
              </h1>
              <div className="mt-9 h-px w-full bg-border" />
              <p className="mt-7 max-w-[46ch] text-[0.95rem] leading-[1.85] text-muted-foreground">
                {landing.earlyAccess.body}
              </p>
              <ul className="mt-10 border-t border-border">
                {landing.earlyAccess.bullets.map((b) => (
                  <li
                    key={b}
                    className="flex items-baseline gap-4 border-b border-border py-4 text-sm"
                  >
                    <span className="text-xs text-brass">✓</span>
                    {b}
                  </li>
                ))}
              </ul>
            </div>
            <div className="md:col-span-6 md:pl-6">
              <EarlyAccessForm />
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
