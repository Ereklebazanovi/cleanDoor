import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { LandingCTA } from "./LandingCTA";
import { landing } from "@/app/landing-content";

/** Sticky marketing header: wordmark, small-caps nav, auth CTA. */
export function Navbar() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-xl">
      <div className="mx-auto flex h-20 w-full max-w-6xl items-center justify-between gap-6 px-6">
        <Wordmark withTagline />
        <nav className="hidden items-center gap-9 text-[0.7rem] font-medium uppercase tracking-[0.2em] text-muted-foreground sm:flex">
          <Link
            href="/how-it-works"
            className="transition-colors hover:text-foreground"
          >
            {landing.hero.ctaSecondary}
          </Link>
          <Link href="/join" className="transition-colors hover:text-foreground">
            {landing.hero.ctaPrimary}
          </Link>
        </nav>
        <LandingCTA />
      </div>
    </header>
  );
}
