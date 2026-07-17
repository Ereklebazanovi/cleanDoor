import Link from "next/link";
import { Sparkles } from "lucide-react";
import { LandingCTA } from "./LandingCTA";
import { landing } from "@/app/landing-content";

/** Reusable brand wordmark. Clickable → routes home. */
export function Wordmark({
  className = "",
  withTagline = false,
}: {
  className?: string;
  withTagline?: boolean;
}) {
  return (
    <Link
      href="/"
      aria-label="Clean Door — მთავარი გვერდი"
      className={`group inline-flex items-center gap-2.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${className}`}
    >
      <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm ring-1 ring-primary/20 transition-transform duration-300 ease-out group-hover:-rotate-6 group-hover:scale-105">
        <Sparkles className="size-4.5" strokeWidth={2.25} />
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-wordmark text-[1.2rem] font-semibold leading-none tracking-tight text-foreground">
          Clean Door
        </span>
        {withTagline && (
          <span className="mt-1 hidden text-[0.58rem] font-medium uppercase leading-none tracking-[0.28em] text-muted-foreground sm:block">
            Vake · Saburtalo
          </span>
        )}
      </span>
    </Link>
  );
}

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
