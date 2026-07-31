import type { Metadata } from "next";
import { Navbar } from "@/components/landing/Navbar";
import { EarlyAccessForm } from "@/components/landing/EarlyAccessForm";
import { SectionLabel } from "@/components/landing/SectionLabel";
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
        <section className="mx-auto w-full max-w-6xl px-6 py-16 md:py-24">
          <SectionLabel>{landing.waitlist.kicker}</SectionLabel>
          <div className="mt-8 grid gap-12 md:grid-cols-12 md:gap-12">
            <div className="md:col-span-6">
              <h1 className="font-heading text-[2.2rem] font-bold leading-[1.12] tracking-[-0.02em] md:text-[3rem]">
                {landing.earlyAccess.titleA}{" "}
                <span className="text-muted-foreground">
                  {landing.earlyAccess.titleB}
                </span>
              </h1>
              <p className="mt-7 max-w-[46ch] text-[0.95rem] leading-[1.9] text-muted-foreground">
                {landing.earlyAccess.body}
              </p>
              <ul className="mt-10 border-t border-border">
                {landing.earlyAccess.bullets.map((b, i) => (
                  <li
                    key={b}
                    className="flex items-baseline gap-5 border-b border-border py-4 text-sm"
                  >
                    <span className="font-num text-xs font-semibold text-foreground/35 tabular-nums">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {b}
                  </li>
                ))}
              </ul>
            </div>
            <div className="md:col-span-6 md:pl-4">
              <EarlyAccessForm />
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
