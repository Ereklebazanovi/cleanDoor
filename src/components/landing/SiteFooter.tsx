import Link from "next/link";
import { Wordmark } from "@/components/landing/Navbar";
import { landing } from "@/app/landing-content";

/** Shared marketing footer (landing + sub-pages). */
export function SiteFooter() {
  return (
    <footer className="overflow-hidden border-t">
      <div className="mx-auto w-full max-w-6xl px-4 pt-10">
        <div className="flex flex-col items-center justify-between gap-6 md:flex-row">
          <Wordmark />
          <nav className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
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
          <span className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} Clean Door
          </span>
        </div>
        {/* giant watermark wordmark */}
        <div
          aria-hidden
          className="pointer-events-none -mb-6 mt-8 select-none text-center font-wordmark text-[19vw] font-semibold leading-[0.8] tracking-tight text-foreground/5 md:text-[13rem]"
        >
          CLEAN DOOR
        </div>
      </div>
    </footer>
  );
}
