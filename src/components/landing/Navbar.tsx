import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { LandingCTA } from "./LandingCTA";
import { landing } from "@/app/landing-content";

/** Sticky landing header: wordmark (home link) + auth CTA. */
export function Navbar() {
  return (
    <header className="sticky top-0 z-30 border-b border-border/60 bg-background/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Wordmark withTagline />
        <nav className="hidden items-center gap-6 text-sm font-medium text-muted-foreground sm:flex">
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
