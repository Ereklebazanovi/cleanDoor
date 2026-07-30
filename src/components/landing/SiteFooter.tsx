import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { landing } from "@/app/landing-content";

/**
 * Shared marketing footer (landing + sub-pages). The oversized watermark
 * wordmark that used to sit here was decoration, not information, so it is
 * gone: a quiet hairline footer reads more expensive than a loud one.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-12 md:flex-row md:items-end md:justify-between">
        <Wordmark withTagline />
        <div className="flex flex-col gap-5 md:items-end">
          <nav className="flex flex-wrap gap-x-8 gap-y-3 text-[0.7rem] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            <Link href="/how-it-works" className="transition-colors hover:text-foreground">
              {landing.hero.ctaSecondary}
            </Link>
            <Link href="/terms" className="transition-colors hover:text-foreground">
              {landing.footer.terms}
            </Link>
            <Link href="/privacy" className="transition-colors hover:text-foreground">
              {landing.footer.privacy}
            </Link>
            <Link
              href="/refund-policy"
              className="transition-colors hover:text-foreground"
            >
              {landing.footer.refund}
            </Link>
          </nav>
          <span className="text-[0.7rem] tracking-wide text-muted-foreground">
            © {new Date().getFullYear()} Clean Door
          </span>
        </div>
      </div>
    </footer>
  );
}
