import { CheckCircle2 } from "lucide-react";
import { Wordmark } from "@/components/Wordmark";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-dvh md:grid-cols-2">
      {/* Brand panel (desktop) */}
      <aside className="hidden flex-col justify-between bg-foreground p-10 text-background md:flex">
        <Wordmark />
        <div>
          <h1 className="max-w-sm font-heading text-4xl leading-snug tracking-wide">
            საყოფაცხოვრებო ასისტენტი.
            <br />
            <span className="text-primary">ყოველდღიური სიმშვიდე.</span>
          </h1>
          <ul className="mt-8 grid gap-3 text-sm text-background/70">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-primary" />
              სტაბილური საღამოს გრაფიკი
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-primary" />
              ვიზიტის ფოტო-დასტური პორტალში
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-primary" />
              გამოწერის მოქნილი მართვა
            </li>
          </ul>
        </div>
        <p className="text-xs text-background/40">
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
