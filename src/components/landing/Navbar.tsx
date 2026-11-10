import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { LandingCTA } from "./LandingCTA";
import { landing } from "@/app/landing-content";

/**
 * Sticky header. Nav items are engraved plate labels, not app buttons.
 *
 * No bottom rule. With the header and the page now on one ground, the border
 * was the only thing drawing a line across the top of the hero, and a line
 * there is what made the header read as a separate beige bar sitting on top
 * of the page. The blur alone keeps text legible when content scrolls under.
 */
export function Navbar() {
  return (
    <header className="sticky top-0 z-30 bg-background/85 backdrop-blur-xl">
      <div className="mx-auto flex h-18 w-full max-w-6xl items-center justify-between gap-3 px-6 sm:gap-6">
        <Wordmark withTagline />
        <nav className="hidden items-center gap-8 font-plate text-[0.68rem] tracking-[0.24em] text-muted-foreground sm:flex">
          <Link
            href="/how-it-works"
            className="transition-colors hover:text-foreground"
          >
            {landing.hero.ctaSecondary}
          </Link>
          <Link href="/register" className="transition-colors hover:text-foreground">
            {landing.hero.ctaPrimary}
          </Link>
        </nav>
        <LandingCTA />
      </div>
    </header>
  );
}
