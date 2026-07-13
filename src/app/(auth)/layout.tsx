import Link from "next/link";
import { CheckCircle2, Sparkles } from "lucide-react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-dvh md:grid-cols-2">
      {/* Brand panel (desktop) */}
      <aside className="hidden flex-col justify-between bg-foreground p-10 text-background md:flex">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="size-4" />
          </span>
          <span className="font-heading text-xl tracking-wide">Clean Door</span>
        </Link>

        <div>
          <h1 className="max-w-sm font-heading text-4xl leading-snug tracking-wide">
            საღამო შენია.
            <br />
            <span className="text-primary">რუტინა ჩვენი.</span>
          </h1>
          <ul className="mt-8 grid gap-3 text-sm text-background/70">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-primary" />
              ყოველ საღამოს, ზუსტ დროს
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-primary" />
              ვიზიტი დასტურდება ფოტოთი
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-primary" />
              პაუზა ერთი ღილაკით
            </li>
          </ul>
        </div>

        <p className="text-xs text-background/40">
          © {new Date().getFullYear()} Clean Door · სასტუმროს სტანდარტი შენს
          კარებთან
        </p>
      </aside>

      {/* Form side */}
      <main className="relative flex items-center justify-center p-4 py-16">
        <Link
          href="/"
          className="absolute left-4 top-4 flex items-center gap-2 md:hidden"
        >
          <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="size-4" />
          </span>
          <span className="font-heading tracking-wide">Clean Door</span>
        </Link>
        {children}
      </main>
    </div>
  );
}
