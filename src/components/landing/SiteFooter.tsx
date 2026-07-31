import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { landing } from "@/app/landing-content";

/**
 * Shared marketing footer: a quiet plate at the bottom of the door.
 *
 * No top rule. `border-border` is a light hairline and the page above it is
 * near white, so the border drew nothing at all. The tone change is the edge.
 *
 * The ground is the ink, not `--deep`. `--deep` is a warm dark grey that
 * reads muddy brown rather than black, and with the evening band now light
 * this footer was its last user on the marketing pages: one dark surface on
 * the whole site, in a colour that matches nothing else on it. It is the same
 * ink as the headlines and the primary buttons now.
 */
export function SiteFooter() {
  return (
    <footer className="bg-foreground text-background">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-6 py-14 md:flex-row md:items-end md:justify-between">
        <Wordmark withTagline />
        <div className="flex flex-col gap-5 md:items-end">
          <nav className="flex flex-wrap gap-x-8 gap-y-3 font-plate text-[0.65rem] tracking-[0.22em] text-background/60">
            <Link
              href="/how-it-works"
              className="transition-colors hover:text-background"
            >
              {landing.hero.ctaSecondary}
            </Link>
            <Link href="/terms" className="transition-colors hover:text-background">
              {landing.footer.terms}
            </Link>
            <Link
              href="/privacy"
              className="transition-colors hover:text-background"
            >
              {landing.footer.privacy}
            </Link>
            <Link
              href="/refund-policy"
              className="transition-colors hover:text-background"
            >
              {landing.footer.refund}
            </Link>
          </nav>
          <span className="font-num text-[0.7rem] tracking-wide text-background/45 tabular-nums">
            © {new Date().getFullYear()} Clean Door
          </span>
        </div>
      </div>
    </footer>
  );
}
