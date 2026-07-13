import Link from "next/link";
import { Sparkles } from "lucide-react";

export default function LegalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Sparkles className="size-4" />
            </span>
            Clean Door
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <article className="prose-sm space-y-4 [&_h1]:font-heading [&_h1]:text-3xl [&_h1]:tracking-wide [&_h2]:mt-8 [&_h2]:font-heading [&_h2]:text-lg [&_h2]:tracking-wide [&_p]:text-sm [&_p]:leading-relaxed [&_p]:text-muted-foreground [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:text-sm [&_ul]:text-muted-foreground [&_li]:mt-1">
          {children}
        </article>
      </main>
      <footer className="border-t py-6 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Clean Door ·{" "}
        <Link href="/" className="hover:text-foreground">
          მთავარი
        </Link>
      </footer>
    </div>
  );
}
