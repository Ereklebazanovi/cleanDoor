import { CheckCircle2 } from "lucide-react";
import { Wordmark } from "@/components/Wordmark";
import { BodySurface } from "@/components/app-shell/BodySurface";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    /* `surface-app`: sign-in belongs to the app, not to the marketing site.
       The deciding argument is in `globals.css` itself, where `--input` had to
       be lifted to 22% white because on the night ground the /join form "read
       as four floating labels". A form is affordances, and affordances need a
       light ground. It also puts the one unavoidable dark-to-light jump at the
       moment someone CHOOSES to sign in, rather than in the half second after
       they submit a password. */
    <div className="surface-app grid min-h-dvh md:grid-cols-2">
      {/* Toasts and dialogs render outside this div. */}
      <BodySurface />
      {/* Brand panel (desktop only; the form stands alone on a phone).
          A dark slab beside a light form, which is what this screen always was.
          ⚠️ Text here is set against `--deep`, so it takes `background`-derived
          values explicitly. `text-muted-foreground` inside this panel is the
          ink-on-ink trap: on the app surface it resolves to a dark grey and
          disappears. */}
      <aside className="hidden flex-col justify-between border-r border-border bg-deep p-10 text-background md:flex">
        <Wordmark />
        <div>
          <h1 className="max-w-sm font-heading text-4xl leading-snug tracking-tight">
            საყოფაცხოვრებო ასისტენტი.
            <br />
            <span className="text-background/60">ყოველდღიური სიმშვიდე.</span>
          </h1>
          <ul className="mt-8 grid gap-3 text-sm text-background/70">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-brand-ink" />
              სტაბილური დილის გრაფიკი
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-brand-ink" />
              ვიზიტის ზუსტი დრო პორტალში
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-brand-ink" />
              გამოწერის მოქნილი მართვა
            </li>
          </ul>
        </div>
        <p className="text-xs text-background/50">
          © {new Date().getFullYear()} Clean Door · პრემიუმ სერვისი თქვენს კართან
        </p>
      </aside>
      {/* Form side */}
      <main className="relative flex items-center justify-center p-4 py-16">
        <Wordmark className="absolute left-4 top-4 md:hidden" />
        {children}
      </main>
    </div>
  );
}
