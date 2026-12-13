import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { PaymentMarks } from "@/components/landing/PaymentMarks";
import { landing } from "@/app/landing-content";
import { ENTITY } from "@/lib/legal";

/**
 * Shared marketing footer: a quiet plate at the bottom of the door.
 *
 * No top rule. `border-border` is a light hairline and the page above it is
 * near white, so the border drew nothing at all. The tone change is the edge.
 *
 * ⚠️ This was `bg-foreground text-background`, which was correct while the
 * site was light: an ink slab closing a white page. Under the inversion that
 * same pair renders a full WHITE footer at the bottom of a near-black site,
 * which is the one thing the flip genuinely breaks.
 *
 * It sits on `--deep` instead, one step BELOW the page rather than inverted
 * against it, with a hairline to mark the join. The footer should be the
 * quietest thing on the site, not the loudest.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-deep text-foreground">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-6 py-14 md:flex-row md:items-end md:justify-between">
        <Wordmark withTagline />
        <div className="flex flex-col gap-5 md:items-end">
          <nav className="flex flex-wrap gap-x-8 gap-y-3 font-plate text-[0.65rem] tracking-[0.22em] text-muted-foreground">
            <Link
              href="/how-it-works"
              className="transition-colors hover:text-foreground"
            >
              {landing.hero.ctaSecondary}
            </Link>
            <Link href="/terms" className="transition-colors hover:text-foreground">
              {landing.footer.terms}
            </Link>
            <Link
              href="/privacy"
              className="transition-colors hover:text-foreground"
            >
              {landing.footer.privacy}
            </Link>
            <Link
              href="/refund-policy"
              className="transition-colors hover:text-foreground"
            >
              {landing.footer.refund}
            </Link>
          </nav>
          {/* ⚠️ ტელეფონი და ელფოსტა აქ ბანკის მოთხოვნაა და არა დეკორაცია:
              საიტზე ხილულად უნდა ეწეროს, როგორ დაუკავშირდეს კლიენტი გადახდის
              შესახებ კითხვისთვის. /terms-ზე ისინი ადრეც იყო, მაგრამ დოკუმენტის
              შიგნით და არა თვალსაჩინოდ. */}
          <div className="flex flex-wrap gap-x-6 gap-y-2 font-plate text-[0.65rem] tracking-[0.22em] text-muted-foreground">
            <a
              href={`tel:${ENTITY.phoneHref}`}
              className="transition-colors hover:text-foreground"
            >
              {ENTITY.phone}
            </a>
            <a
              href={`mailto:${ENTITY.email}`}
              className="tracking-[0.12em] transition-colors hover:text-foreground"
            >
              {ENTITY.email}
            </a>
            <span>{ENTITY.address}</span>
          </div>
          <PaymentMarks />
          <span className="font-num text-[0.7rem] tracking-wide text-muted-foreground tabular-nums">
            © {new Date().getFullYear()} Clean Door
          </span>
        </div>
      </div>
    </footer>
  );
}
