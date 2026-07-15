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
  title: "Clean Door | პრემიუმ საყოფაცხოვრებო კონსიერჟი",
  description:
    "სასტუმროს სტანდარტი შენს სახლში: ყოველ საღამოს, ზუსტ დროს, უხილავი სერვისი ვაკესა და საბურთალოზე. ფოტო დასტური და სრული სიმშვიდე.",
};

const TICKER_ITEMS = [
  "ყოველ დღე",
  "უხილავი სერვისი",
  "ფოტო დასტური",
  "ზუსტი დრო",
  "პაკეტები ჩვენგან",
  "პაუზა ერთი ღილაკით",
];

function Ticker() {
  const row = (
    <span className="flex shrink-0 items-center">
      {TICKER_ITEMS.map((t) => (
        <span key={t} className="flex items-center">
          <span className="px-6 font-heading text-sm tracking-widest">{t}</span>
          <Sparkles className="size-3.5 opacity-60" />
        </span>
      ))}
    </span>
  );
  return (
    <div className="overflow-hidden border-y bg-primary py-3 text-primary-foreground">
      <div className="cd-marquee flex w-max">
        {row}
        {row}
      </div>
    </div>
  );
}

function PhoneMock() {
  return (
    <div className="relative mx-auto w-full max-w-[340px]">
      {/* dotted texture behind */}
      <div
        aria-hidden
        className="absolute -inset-10 -z-10 bg-[radial-gradient(circle,--theme(--color-foreground/10%)_1px,transparent_1px)] bg-[size:22px_22px] [mask-image:radial-gradient(ellipse_70%_70%_at_50%_50%,black,transparent)]"
      />
      {/* phone frame */}
      <div className="rounded-[2.6rem] border-[6px] border-foreground bg-background p-3 shadow-2xl">
        <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-foreground/15" />
        {/* app header */}
        <div className="flex items-center justify-between px-1 pb-3">
          <span className="flex items-center gap-1.5">
            <span className="grid size-5 place-items-center rounded-md bg-primary text-primary-foreground">
              <Sparkles className="size-3" />
            </span>
            <span className="font-heading text-sm tracking-wide">
              Clean Door
            </span>
          </span>
          <Bell className="size-4 text-muted-foreground" />
        </div>
        {/* the real hero card: ink + lime time */}
        <div className="rounded-2xl bg-foreground p-5 text-background">
          <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-background/60">
            <CheckCircle2 className="size-3.5 text-primary" />
            ვიზიტი შესრულებულია
          </p>
          <div className="mt-1 flex items-end justify-between">
            <span className="font-heading text-4xl text-primary tabular-nums">
              19:42
            </span>
            <span className="grid size-11 place-items-center rounded-lg border border-background/20 text-background/70">
              <Camera className="size-4" />
            </span>
          </div>
          <p className="mt-2 text-[11px] text-background/60">
            დასტური ფოტოზეა. ხვალ ისევ მოვალთ.
          </p>
        </div>
        {/* week ribbon mini */}
        <div className="mt-3 flex justify-between rounded-xl bg-muted/70 px-3 py-2.5">
          {["ორ", "სა", "ოთ", "ხუ", "პა", "შა", "კვ"].map((d, i) => (
            <div key={d} className="flex flex-col items-center gap-1">
              <span
                className={
                  i < 5
                    ? "grid size-5 place-items-center rounded-full bg-foreground text-background"
                    : i === 5
                      ? "grid size-5 place-items-center rounded-full border-2 border-primary"
                      : "grid size-5 place-items-center rounded-full border border-dashed border-border"
                }
              >
                {i < 5 && <CheckCircle2 className="size-2.5" />}
              </span>
              <span className="text-[8px] text-muted-foreground">{d}</span>
            </div>
          ))}
        </div>
      </div>
      {/* floating notification toast */}
      <div className="absolute -right-4 top-16 w-56 rotate-2 rounded-xl border bg-card p-3 shadow-lg md:-right-10">
        <p className="flex items-start gap-2 text-xs">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
            <Bell className="size-3" />
          </span>
          <span>
            <span className="font-semibold">Clean Door</span>
            <br />
            <span className="text-muted-foreground">
              ვიზიტი შესრულებულია 19:42-ზე ✅
            </span>
          </span>
        </p>
      </div>
    </div>
  );
}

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
        <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-4 pb-20 pt-14 md:grid-cols-2 md:pt-20">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
              <MapPin className="size-3.5" />
              ვაკე · საბურთალო
            </p>
            <h1 className="mt-6 font-heading text-[2.6rem] leading-[1.15] tracking-wide md:text-6xl">
              საღამო შენია.
              <br />
              <span className="inline-block -rotate-1 rounded-xl bg-primary px-3 text-primary-foreground">
                რუტინა ჩვენი.
              </span>
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-muted-foreground">
              Clean Door არის შენი პირადი კონსიერჟი: ყოველ საღამოს, ზუსტ
              დროს, ჩუმად მოაწესრიგებს საყოფაცხოვრებო რუტინას. შენ მხოლოდ
              პაკეტს დგამ კართან. დანარჩენს ვერც შეამჩნევ: მხოლოდ ზუსტი დრო
              და ფოტო, პირდაპირ ტელეფონში.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href="#early-access"
                className="inline-flex h-12 items-center rounded-xl bg-foreground px-7 text-sm font-semibold text-background transition-transform hover:-translate-y-0.5"
              >
                ადრეული წვდომა
              </a>
              <a
                href="#how"
                className="inline-flex h-12 items-center rounded-xl border px-7 text-sm font-medium transition-colors hover:bg-muted"
              >
                როგორ მუშაობს
              </a>
            </div>
          </div>
          <PhoneMock />
        </section>

        {/* ── Ticker ── */}
        <Ticker />

        {/* ── Stats strip ── */}
        <section className="border-b">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-3 divide-x px-4">
            {[
              { big: "7/7", small: "დღე კვირაში, უქმეების გარეშე" },
              { big: "19-22", small: "საღამოს ფანჯარა, ყოველთვის ერთ დროს" },
              { big: "100%", small: "ვიზიტი დასტურდება ფოტოთი" },
            ].map((s) => (
              <div key={s.big} className="px-4 py-10 text-center md:px-8">
                <div className="font-heading text-3xl tracking-wide md:text-5xl tabular-nums">
                  {s.big}
                </div>
                <p className="mx-auto mt-2 max-w-40 text-xs leading-snug text-muted-foreground md:text-sm">
                  {s.small}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ── How it works ── */}
        <section id="how" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-24">
          <h2 className="font-heading text-3xl tracking-wide md:text-4xl">
            სამი ნაბიჯი
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            მესამეს შემდეგ ეს ჩვევად იქცევა.
          </p>
          <div className="mt-12 grid gap-10 md:grid-cols-3">
            {[
              {
                n: "01",
                title: "დაიკავე ადგილი",
                text: "აირჩიე შენი კორპუსი და დაიკავე ადგილი, გადახდის გარეშე. როცა კორპუსში საკმარისი მეზობელი შეიკრიბება, სერვისს გავხსნით და პირველი შენ შეიტყობ.",
              },
              {
                n: "02",
                title: "დადგი კართან",
                text: "ბრენდირებულ პაკეტებს ჩვენ მოგაწვდით. საღამოს უბრალოდ დადგი კარებთან. ზარი, SMS, ლოდინი: არაფერი ამის.",
              },
              {
                n: "03",
                title: "ნახე დასტური",
                text: "კონსიერჟი ვიზიტს ჩუმად შეასრულებს, შენ კი მიიღებ შეტყობინებას ზუსტი დროით და ფოტოთი. შეფერხების შემთხვევაშიც ზუსტად იცი რა მოხდა.",
              },
            ].map((s, i) => (
              <div key={s.n} className="group relative">
                <div className="flex items-baseline gap-3">
                  <span className="font-heading text-6xl leading-none text-foreground/10 transition-colors group-hover:text-primary">
                    {s.n}
                  </span>
                  {i < 2 && (
                    <span className="hidden h-px flex-1 bg-border md:block" />
                  )}
                </div>
                <h3 className="mt-4 font-heading text-xl tracking-wide">
                  {s.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {s.text}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Manifesto band ── */}
        <section className="bg-foreground py-24 text-background">
          <div className="mx-auto w-full max-w-6xl px-4 text-center">
            <p className="text-xs font-medium uppercase tracking-[0.3em] text-background/50">
              Clean Door
            </p>
            <h2 className="mx-auto mt-6 max-w-3xl font-heading text-3xl leading-snug tracking-wide md:text-5xl">
              სასტუმროს სტანდარტი
              <br />
              <span className="text-primary">შენს კარებთან</span>
            </h2>
            <p className="mx-auto mt-6 max-w-md text-sm leading-relaxed text-background/60">
              საუკეთესო სერვისი ის არის, რომელსაც ვერ ამჩნევ. ჩვენ ვმუშაობთ
              მაშინ, როცა შენ ისვენებ.
            </p>
          </div>
        </section>

        {/* ── Features ── */}
        <section className="mx-auto w-full max-w-6xl px-4 py-24">
          <div className="grid items-start gap-12 md:grid-cols-[1fr_1.2fr]">
            <div className="md:sticky md:top-24">
              <h2 className="font-heading text-3xl tracking-wide md:text-4xl">
                კონტროლი
                <br />
                შენს ხელშია
              </h2>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
                პრემიუმ სერვისი დაპირებებზე არ დგას. ყველაფერი, რასაც
                გპირდებით, შენს ეკრანზე მტკიცდება.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                {
                  icon: Camera,
                  title: "ფოტო ყოველ ვიზიტზე",
                  text: "შესრულება მტკიცდება კადრით. ისტორიაში ყველა ფოტო ინახება.",
                },
                {
                  icon: Bell,
                  title: "ზუსტი დრო, ცოცხლად",
                  text: "„შესრულებულია 19:42-ზე\". ეკრანი თავად განახლდება, ლოდინი არ გჭირდება.",
                },
                {
                  icon: PauseCircle,
                  title: "პაუზა ერთი ღილაკით",
                  text: "მიემგზავრები? სერვისი და გადახდა ჩერდება შენით, ზარების გარეშე.",
                },
                {
                  icon: ShoppingBag,
                  title: "პაკეტები ჩვენგან",
                  text: "მარაგს ვაკვირდებით და ახალს დროულად მოგაწვდით.",
                },
              ].map((f) => (
                <div
                  key={f.title}
                  className="group rounded-2xl border bg-card p-6 transition-all hover:-translate-y-1 hover:border-foreground/25 hover:shadow-md"
                >
                  <span className="grid size-10 place-items-center rounded-xl bg-muted text-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                    <f.icon className="size-4.5" />
                  </span>
                  <h3 className="mt-4 text-sm font-semibold">{f.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {f.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── FAQ ── */}
        <section className="border-t bg-muted/30">
          <div className="mx-auto w-full max-w-3xl px-4 py-24">
            <h2 className="text-center font-heading text-3xl tracking-wide">
              კითხვები
            </h2>
            <div className="mt-10 grid gap-3">
              {[
                {
                  q: "რამდენი ღირს?",
                  a: "ტარიფს გაშვებისას გამოვაცხადებთ. ადრეული წვდომის პირველი 100 მომხმარებელი პირველ თვეს ფასდაკლებით მიიღებს.",
                },
                {
                  q: "რომელ უბნებში მუშაობთ?",
                  a: "ვიწყებთ ვაკიდან და საბურთალოდან, კონკრეტული კორპუსების მიხედვით. დატოვე მისამართი ფორმაში და როცა შენს კორპუსს დავფარავთ, პირველი შეიტყობ.",
                },
                {
                  q: "როდის მოდის კონსიერჟი?",
                  a: "ყოველ საღამოს, ფიქსირებულ ფანჯარაში. ვიზიტისთანავე აპში ხედავ ზუსტ დროს და ფოტოს.",
                },
                {
                  q: "პაკეტები სად ვიშოვო?",
                  a: "არსად. ბრენდირებულ პაკეტებს ჩვენ მოგაწვდით და მარაგსაც ჩვენვე ვაკვირდებით.",
                },
                {
                  q: "რა ხდება, თუ ვიზიტი ვერ შესრულდა?",
                  a: "აპშივე ხედავ მიზეზს და ჩვენს გეგმას. ხვალ ისევ მოვდივართ. გამჭვირვალობა ჩვენი მთავარი წესია.",
                },
              ].map((item) => (
                <details
                  key={item.q}
                  className="group rounded-xl border bg-card px-5 py-4 transition-colors open:border-foreground/25"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span className="ml-4 grid size-6 shrink-0 place-items-center rounded-full border text-muted-foreground transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {item.a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ── Early access ── */}
        <section
          id="early-access"
          className="scroll-mt-20 bg-foreground py-24 text-background"
        >
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 md:grid-cols-2">
            <div>
              <h2 className="font-heading text-3xl leading-snug tracking-wide md:text-4xl">
                იყავი <span className="text-primary">პირველებში</span>
              </h2>
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-background/60">
                ადგილები კორპუსების მიხედვით ივსება. დატოვე კონტაქტი: როცა
                შენს კორპუსამდე მოვალთ, პირველი შეიტყობ და პირველ თვეს
                ფასდაკლებით მიიღებ.
              </p>
              <ul className="mt-6 grid gap-2 text-sm text-background/70">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-primary" />
                  ვალდებულების გარეშე
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-primary" />
                  პირველი თვე ფასდაკლებით
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-primary" />
                  პრიორიტეტი შენს კორპუსზე
                </li>
              </ul>
            </div>
            <EarlyAccessForm />
          </div>
        </section>
      </main>

      {/* ── Footer ── */}
      <footer className="overflow-hidden border-t">
        <div className="mx-auto w-full max-w-6xl px-4 pt-10">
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
            <span className="text-xs text-muted-foreground">
              © {new Date().getFullYear()} Clean Door
            </span>
          </div>
          {/* giant watermark wordmark */}
          <div
            aria-hidden
            className="pointer-events-none -mb-6 mt-8 select-none text-center font-heading text-[19vw] leading-[0.8] tracking-wide text-foreground/5 md:text-[13rem]"
          >
            CLEAN DOOR
          </div>
        </div>
      </footer>
    </div>
  );
}
