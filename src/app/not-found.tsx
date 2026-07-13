import Link from "next/link";
import { Sparkles } from "lucide-react";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-primary text-primary-foreground">
          <Sparkles className="size-5" />
        </span>
        <p className="mt-8 font-heading text-7xl tracking-wide text-foreground/15">
          404
        </p>
        <h1 className="mt-2 font-heading text-2xl tracking-wide">
          ეს გვერდი ვერ მოიძებნა
        </h1>
        <p className="mx-auto mt-2 max-w-xs text-sm text-muted-foreground">
          მისამართი შეიცვალა ან არასდროს არსებობდა. სამაგიეროდ, სახლი
          ყოველთვის ადგილზეა.
        </p>
        <Link
          href="/"
          className="mt-8 inline-flex h-11 items-center rounded-xl bg-foreground px-6 text-sm font-semibold text-background transition-transform hover:-translate-y-0.5"
        >
          მთავარზე დაბრუნება
        </Link>
      </div>
    </main>
  );
}
