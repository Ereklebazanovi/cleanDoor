import type { Metadata } from "next";
import { CheckCircle2 } from "lucide-react";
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
        {/* ── Early access ── */}
        <section className="bg-foreground py-20 text-background md:py-28">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 md:grid-cols-2">
            <div>
              <h2 className="font-heading text-3xl leading-snug tracking-tight md:text-4xl">
                {landing.earlyAccess.titleA}{" "}
                <span className="text-brass-ink">
                  {landing.earlyAccess.titleB}
                </span>
              </h2>
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-background/60">
                {landing.earlyAccess.body}
              </p>
              <ul className="mt-6 grid gap-2 text-sm text-background/70">
                {landing.earlyAccess.bullets.map((b) => (
                  <li key={b} className="flex items-center gap-2">
                    <CheckCircle2 className="size-4 text-brass-ink" />
                    {b}
                  </li>
                ))}
              </ul>
            </div>
            <EarlyAccessForm />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
