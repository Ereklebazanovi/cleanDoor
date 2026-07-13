import Link from "next/link";
import type { Metadata } from "next";
import {
  Bell,
  Camera,
  CheckCircle2,
  MapPin,
  PauseCircle,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { LandingCTA } from "@/components/landing/LandingCTA";
import { EarlyAccessForm } from "@/components/landing/EarlyAccessForm";

export const metadata: Metadata = {
  title: "Clean Door | ნაგვის ყოველდღიური გატანა კარიდან",
  description:
    "პრემიუმ კონსიერჟ სერვისი ვაკესა და საბურთალოში. დადგით პარკი კართან, დანარჩენს ჩვენ ვიზამთ: ყოველ დღე, ზუსტ დროს, ფოტო დასტურით.",
};

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* ── Header ── */}
      <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4">
          <span className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Sparkles className="size-4" />
            </span>
            <span className="font-heading text-lg tracking-wide">
              Clean Door
            </span>
          </span>
          <LandingCTA />
        </div>
      </header>

      <main className="flex-1">
        {/* ── Hero ── */}
        <section className="relative overflow-hidden">
          {/* soft brand glow */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-40 h-120 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,--theme(--color-primary/12%),transparent)]"
          />
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 pb-20 pt-16 md:grid-cols-2 md:pt-24">
            <div>
              <p className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
                <MapPin className="size-3.5 text-foreground/70" />
                ვაკე · საბურთალო
              </p>
              <h1 className="mt-6 font-heading text-4xl leading-[1.2] tracking-wide md:text-5xl">
                ნაგვის გატანა
                <br />
                აღარ არის{" "}
                <span className="inline-block rounded-lg bg-primary px-2 text-primary-foreground">
                  თქვენი საქმე
                </span>
              </h1>
              <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">
                საღამოს უბრალოდ დადგით პარკი კართან. Clean Door-ის კურიერი
                ყოველ დღე, ზუსტ დროს, უკონტაქტოდ გაიტანს მას და თქვენ ამას
                ტელეფონში დაინახავთ, ფოტოსთან და ზუსტ დროსთან ერთად.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a
                  href="#early-access"
                  className="inline-flex h-11 items-center rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
                >
                  ადრეული წვდომა
                </a>
                <a
                  href="#how"
                  className="inline-flex h-11 items-center rounded-lg border px-6 text-sm font-medium transition-colors hover:bg-muted"
                >
                  როგორ მუშაობს
                </a>
              </div>
              <p className="mt-5 text-xs text-muted-foreground">
                პირველი 100 აბონენტი პირველ თვეს ფასდაკლებით მიიღებს.
              </p>
            </div>

            {/* product mock: what the subscriber actually sees */}
            <div className="relative mx-auto w-full max-w-sm">
              <div
                aria-hidden
                className="absolute -inset-6 rounded-[2rem] bg-primary/5"
              />
              <div className="relative rounded-2xl border bg-card p-4 shadow-lg">
                <div className="flex items-center justify-between border-b pb-3">
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <span className="grid size-5 place-items-center rounded-md bg-primary text-primary-foreground">
                      <Sparkles className="size-3" />
                    </span>
                    Clean Door
                  </span>
                  <span className="relative">
                    <Bell className="size-4 text-muted-foreground" />
                    <span className="absolute -right-1 -top-1 size-2 rounded-full bg-red-500" />
                  </span>
                </div>
                <div className="mt-4 flex items-center gap-3 rounded-xl bg-emerald-500/10 p-4">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                      გატანილია 19:42-ზე
                    </p>
                    <p className="text-xs text-muted-foreground">
                      დასტური ფოტოთი · ჭავჭავაძის 37
                    </p>
                  </div>
                  <span className="ml-auto grid size-11 shrink-0 place-items-center rounded-lg border bg-background text-muted-foreground">
                    <Camera className="size-4" />
                  </span>
                </div>
                <div className="mt-3 grid gap-2">
                  <div className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs">
                    <span className="text-muted-foreground">გუშინ</span>
                    <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="size-3.5" /> 19:38
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs">
                    <span className="text-muted-foreground">2 დღის წინ</span>
                    <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="size-3.5" /> 19:51
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── How it works ── */}
        <section id="how" className="border-y bg-muted/30">
          <div className="mx-auto w-full max-w-6xl px-4 py-20">
            <h2 className="text-center font-heading text-3xl tracking-wide">
              სამი ნაბიჯი
            </h2>
            <p className="mx-auto mt-2 max-w-md text-center text-sm text-muted-foreground">
              დანარჩენი ჩვენი ლოგისტიკის საზრუნავია.
            </p>
            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {[
                {
                  n: "01",
                  title: "გამოიწერეთ",
                  text: "აირჩიეთ თქვენი კორპუსი და მიაბით ბარათი ერთხელ. გადახდა ყოველთვიურად ავტომატურად სრულდება.",
                },
                {
                  n: "02",
                  title: "დადგით კართან",
                  text: "ბრენდირებულ პარკებს ჩვენვე მოგაწვდით. საღამოს უბრალოდ დადგით კარებთან, ზარის დარეკვაც არ გჭირდებათ.",
                },
                {
                  n: "03",
                  title: "მიიღეთ დასტური",
                  text: "კურიერი გაიტანს და თქვენ მიიღებთ შეტყობინებას ზუსტი დროითა და ფოტოთი. ყოველ დღე, გამონაკლისის გარეშე.",
                },
              ].map((s) => (
                <div
                  key={s.n}
                  className="rounded-2xl border bg-card p-6 shadow-sm"
                >
                  <span className="font-heading text-3xl text-foreground/15">
                    {s.n}
                  </span>
                  <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {s.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── What you get ── */}
        <section className="mx-auto w-full max-w-6xl px-4 py-20">
          <div className="grid items-center gap-12 md:grid-cols-2">
            <div>
              <h2 className="font-heading text-3xl tracking-wide">
                გამჭვირვალობა, რომელსაც ხედავთ
              </h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
                ეს არ არის დაპირება, ეს ეკრანზეა: ყოველი გატანა ფიქსირდება
                დროით და ფოტოთი. თუ რამე შეფერხდა, ზუსტად გეცოდინებათ რა და
                რატომ.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                {
                  icon: Camera,
                  title: "ფოტო ყოველ გატანაზე",
                  text: "შესრულება მტკიცდება კადრით, სიტყვები საჭირო არ არის.",
                },
                {
                  icon: Bell,
                  title: "ზუსტი დრო ეკრანზე",
                  text: "„გატანილია 19:42-ზე\" ცოცხლად, გვერდის განახლების გარეშე.",
                },
                {
                  icon: PauseCircle,
                  title: "პაუზა ერთი ღილაკით",
                  text: "მიემგზავრებით? სერვისი და გადახდა ჩერდება, სანამ დაბრუნდებით.",
                },
                {
                  icon: ShoppingBag,
                  title: "პარკები ჩვენგან",
                  text: "მარაგს ჩვენ ვაკვირდებით და დროულად შეგივსებთ.",
                },
              ].map((f) => (
                <div
                  key={f.title}
                  className="rounded-2xl border bg-card p-5 shadow-sm"
                >
                  <span className="grid size-9 place-items-center rounded-lg bg-muted text-foreground">
                    <f.icon className="size-4" />
                  </span>
                  <h3 className="mt-3 text-sm font-semibold">{f.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {f.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Early access ── */}
        <section id="early-access" className="border-t bg-muted/30">
          <div className="mx-auto w-full max-w-6xl px-4 py-20">
            <div className="mx-auto max-w-md">
              <h2 className="text-center font-heading text-3xl tracking-wide">
                იყავით პირველებში
              </h2>
              <p className="mt-3 text-center text-sm leading-relaxed text-muted-foreground">
                ვიწყებთ ვაკიდან და საბურთალოდან, კორპუსების მიხედვით. დატოვეთ
                კონტაქტი და როცა თქვენს კორპუსამდე მოვალთ, პირველები
                შეიტყობთ.
              </p>
              <div className="mt-8">
                <EarlyAccessForm />
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ── Footer ── */}
      <footer className="border-t">
        <div className="mx-auto w-full max-w-6xl px-4 py-10">
          <div className="flex flex-col items-center justify-between gap-6 md:flex-row">
            <span className="flex items-center gap-2">
              <span className="grid size-6 place-items-center rounded-md bg-primary text-primary-foreground">
                <Sparkles className="size-3.5" />
              </span>
              <span className="font-heading tracking-wide">Clean Door</span>
            </span>
            <nav className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
              <Link href="/terms" className="transition-colors hover:text-foreground">
                წესები და პირობები
              </Link>
              <Link href="/privacy" className="transition-colors hover:text-foreground">
                კონფიდენციალურობა
              </Link>
              <Link
                href="/refund-policy"
                className="transition-colors hover:text-foreground"
              >
                თანხის დაბრუნება
              </Link>
            </nav>
          </div>
          <p className="mt-6 text-center text-xs text-muted-foreground md:text-left">
            © {new Date().getFullYear()} Clean Door. ყველა უფლება დაცულია.
          </p>
        </div>
      </footer>
    </div>
  );
}
