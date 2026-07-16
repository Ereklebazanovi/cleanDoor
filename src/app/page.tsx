import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  Bell,
  Camera,
  CheckCircle2,
  MapPin,
  Sparkles,
} from "lucide-react";
import { LandingCTA } from "@/components/landing/LandingCTA";
import { EarlyAccessForm } from "@/components/landing/EarlyAccessForm";

export const metadata: Metadata = {
  title: "Clean Door | პრემიუმ საყოფაცხოვრებო კონსიერჟი",
  description:
    "დადგი პაკეტი კართან, ჩვენ წავიღებთ. ყოველ საღამოს, ზუსტ დროს, ფოტო-დასტურით. ვაკე და საბურთალო.",
};

const TICKER_ITEMS = [
  "ყოველ საღამოს",
  "ზუსტი დრო",
  "ფოტო-დასტური",
  "პაკეტები ჩვენგან",
  "პაუზა ერთი ღილაკით",
  "ვაკე · საბურთალო",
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

/** Section label in the editorial style: number, hairline, kicker. */
function SectionKicker({ n, label }: { n: string; label: string }) {
  return (
    <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-[0.25em] text-muted-foreground">
      <span className="font-heading text-sm tracking-widest text-foreground">
        {n}
      </span>
      <span className="h-px w-8 bg-foreground/30" />
      {label}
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
            ფოტო ატვირთულია. ხვალ ისევ მოვალთ.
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
              ვაკე · საბურთალო · კორპუსების მიხედვით
            </p>
            <h1 className="mt-6 font-heading text-[2.6rem] leading-[1.15] tracking-wide md:text-6xl">
              უკონტაქთო სერვისი.
              <br />
              <span className="inline-block -rotate-1 rounded-xl bg-primary px-3 text-primary-foreground">
                ყოველდღიური კომფორტი.
              </span>
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-muted-foreground">
              დადგი პაკეტი კართან და დაივიწყე. საღამოს ჩვენი კონსიერჟი წაიღებს
              მას, შენ კი ტელეფონში მოგივა ფოტო და ზუსტი დრო. არც ზარი, არც
              კაკუნი, არც ლოდინი.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href="#early-access"
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-foreground px-7 text-sm font-semibold text-background transition-transform hover:-translate-y-0.5"
              >
                დაიკავე ადგილი
                <ArrowRight className="size-4" />
              </a>
              <a
                href="#how"
                className="inline-flex h-12 items-center rounded-xl border px-7 text-sm font-medium transition-colors hover:bg-muted"
              >
                როგორ მუშაობს
              </a>
            </div>
            <p className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="relative flex size-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-primary" />
              </span>
              ადგილები კორპუსების მიხედვით ივსება · პირველი 100 იღებს პირველ
              თვეს ფასდაკლებით
            </p>
          </div>
          <PhoneMock />
        </section>

        {/* ── Ticker ── */}
        <Ticker />

        {/* ── 01 · ერთი საღამოს ანატომია ── */}
        <section className="mx-auto w-full max-w-6xl px-4 py-24">
          <div className="grid gap-12 md:grid-cols-[1fr_1.3fr]">
            <div className="md:sticky md:top-24 md:self-start">
              <SectionKicker n="01" label="როგორ მუშაობს" />
              <h2 className="mt-4 font-heading text-3xl leading-snug tracking-wide md:text-4xl">
                ასე მუშაობს,
                <br />
                წუთობრივად
              </h2>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
                ჩვეულებრივი საღამო Clean Door-თან: შენგან ერთი მოძრაობა,
                დანარჩენი ჩვენგან.
              </p>
            </div>

            <div className="relative pl-8">
              {/* timeline hairline */}
              <span
                aria-hidden
                className="absolute left-[7px] top-3 h-[calc(100%-24px)] w-px bg-border"
              />
              <div className="grid gap-6">
                {/* 19:00 */}
                <div className="relative">
                  <span className="absolute -left-8 top-1.5 size-[15px] rounded-full border-2 border-border bg-background" />
                  <p className="font-heading text-lg tracking-wide tabular-nums">
                    19:00
                  </p>
                  <div className="mt-2 rounded-2xl border bg-card p-5">
                    <p className="text-sm font-semibold">
                      შენ: პაკეტი კართან დგას
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      ბრენდირებული პაკეტი ჩვენგან გაქვს. დადგი კართან და მორჩა,
                      შენი საქმე დასრულდა.
                    </p>
                  </div>
                </div>

                {/* 19:42 — the hero moment */}
                <div className="relative">
                  <span className="absolute -left-8 top-1.5 grid size-[15px] place-items-center rounded-full bg-primary">
                    <span className="size-1.5 rounded-full bg-primary-foreground" />
                  </span>
                  <p className="font-heading text-lg tracking-wide tabular-nums">
                    19:42
                  </p>
                  <div className="mt-2 rounded-2xl bg-foreground p-5 text-background">
                    <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-background/60">
                      <CheckCircle2 className="size-4 text-primary" />
                      ჩვენ: ვიზიტი შესრულდა
                    </p>
                    <p className="mt-2 text-sm text-background/70">
                      კონსიერჟი იღებს პაკეტს და კადრით აფიქსირებს, რომ კართან
                      წესრიგია.
                    </p>
                  </div>
                </div>

                {/* 19:43 */}
                <div className="relative">
                  <span className="absolute -left-8 top-1.5 size-[15px] rounded-full border-2 border-primary bg-background" />
                  <p className="font-heading text-lg tracking-wide tabular-nums">
                    19:43
                  </p>
                  <div className="mt-2 flex items-start gap-3 rounded-2xl border bg-card p-5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                      <Bell className="size-4" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold">
                        შენს ტელეფონში: ფოტო და ზუსტი დრო
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        „ვიზიტი შესრულებულია 19:42-ზე ✅“. ისტორიაში ყველა
                        ვიზიტი ინახება, ფოტოებით.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Stats strip ── */}
        <section className="border-y bg-muted/30">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-3 divide-x px-4">
            {[
              { big: "7/7", small: "კვირაში შვიდივე საღამო, უქმეების გარეშე" },
              { big: "19-22", small: "ერთი და იგივე ფანჯარა, ყოველ საღამოს" },
              { big: "100%", small: "ყველა ვიზიტი დასტურდება ფოტოთი" },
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

        {/* ── 02 · გზა სერვისამდე (waitlist) ── */}
        <section id="how" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-24">
          <SectionKicker n="02" label="გზა სერვისამდე" />
          <h2 className="mt-4 font-heading text-3xl tracking-wide md:text-4xl">
            ჯერ ადგილი, მერე სერვისი
          </h2>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            კონსიერჟი კორპუსს მთლიანად ემსახურება, ამიტომ სერვისს კორპუსების
            მიხედვით ვხსნით.
          </p>
          <div className="mt-12 grid gap-10 md:grid-cols-3">
            <div className="group relative">
              <span className="font-heading text-6xl leading-none text-foreground/10 transition-colors group-hover:text-primary">
                01
              </span>
              <h3 className="mt-4 font-heading text-xl tracking-wide">
                დაიკავე ადგილი
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                აირჩიე შენი კორპუსი და დარეგისტრირდი. უფასოა: არც ბარათი
                გჭირდება, არც ვალდებულება.
              </p>
            </div>
            <div className="group relative">
              <span className="font-heading text-6xl leading-none text-foreground/10 transition-colors group-hover:text-primary">
                02
              </span>
              <h3 className="mt-4 font-heading text-xl tracking-wide">
                კორპუსი ივსება
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                მეზობლები ემატებიან. საკმარისი რომ შეიკრიბება, კორპუსს ვხსნით
                და პირველი შენ გაიგებ.
              </p>
              {/* fill-bar UI snippet */}
              <div className="mt-4 rounded-xl border bg-card p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">შენი კორპუსი</span>
                  <span className="text-muted-foreground tabular-nums">4/6</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full w-2/3 rounded-full bg-primary" />
                </div>
              </div>
            </div>
            <div className="group relative">
              <span className="font-heading text-6xl leading-none text-foreground/10 transition-colors group-hover:text-primary">
                03
              </span>
              <h3 className="mt-4 font-heading text-xl tracking-wide">
                ვიწყებთ სიარულს
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                რთავ გამოწერას და ამ საღამოდან კონსიერჟი ყოველდღე მოდის.
                მიემგზავრები? დააჭირე პაუზას.
              </p>
            </div>
          </div>
        </section>

        {/* ── Manifesto band ── */}
        <section className="bg-foreground py-24 text-background">
          <div className="mx-auto w-full max-w-6xl px-4 text-center">
            <p className="text-xs font-medium uppercase tracking-[0.3em] text-background/50">
              Clean Door
            </p>
            <h2 className="mx-auto mt-6 max-w-3xl font-heading text-3xl leading-snug tracking-wide md:text-5xl">
              საუკეთესო სერვისი ის არის,
              <br />
              <span className="text-primary">რომელსაც ვერ ამჩნევ</span>
            </h2>
            <p className="mx-auto mt-6 max-w-md text-sm leading-relaxed text-background/60">
              სასტუმროში ამას არავინ გიხსნის: დილით ოთახი უბრალოდ წესრიგშია.
              ჩვენ იგივეს ვაკეთებთ შენს კართან, ყოველ საღამოს.
            </p>
          </div>
        </section>

        {/* ── 03 · რას იღებ ── */}
        <section className="mx-auto w-full max-w-6xl px-4 py-24">
          <SectionKicker n="03" label="რას იღებ" />
          <h2 className="mt-4 max-w-md font-heading text-3xl tracking-wide md:text-4xl">
            კონტროლი შენს ხელშია
          </h2>
          <div className="mt-10 grid gap-0">
            {[
              {
                n: "01",
                title: "ფოტო ყოველ ვიზიტზე",
                text: "შესრულება მტკიცდება კადრით. ისტორიაში ყველა ვიზიტი ინახება, ფოტოებით: შენი პირადი დასტურის არქივი.",
              },
              {
                n: "02",
                title: "ზუსტი დრო, ცოცხლად",
                text: "„შესრულებულია 19:42-ზე“. ეკრანი მაშინვე ახლდება, კითხვა და ლოდინი არ გჭირდება.",
              },
              {
                n: "03",
                title: "პაუზა ერთი ღილაკით",
                text: "მიემგზავრები? გააჩერე სერვისი ერთი კლიკით, ზარებისა და ახსნა-განმარტების გარეშე. დღეები ინახება.",
              },
              {
                n: "04",
                title: "პაკეტები ჩვენგან",
                text: "ბრენდირებულ პაკეტებს ჩვენ გაწვდით და მარაგსაც ჩვენვე ვაკვირდებით. შენ არასდროს გითავდება.",
              },
            ].map((f) => (
              <div
                key={f.n}
                className="group grid gap-2 border-t py-6 transition-colors last:border-b hover:bg-muted/30 md:grid-cols-[80px_240px_1fr] md:items-baseline md:gap-6 md:px-2"
              >
                <span className="font-heading text-2xl text-foreground/15 transition-colors group-hover:text-primary tabular-nums">
                  {f.n}
                </span>
                <h3 className="font-heading text-lg tracking-wide">{f.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {f.text}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ── 04 · FAQ ── */}
        <section className="border-t bg-muted/30">
          <div className="mx-auto w-full max-w-3xl px-4 py-24">
            <SectionKicker n="04" label="ხშირი კითხვები" />
            <h2 className="mt-4 font-heading text-3xl tracking-wide">
              კითხვები
            </h2>
            <div className="mt-10 grid gap-3">
              {[
                {
                  q: "რამდენი ღირს?",
                  a: "ტარიფს გაშვებისას გამოვაცხადებთ: ერთი ყოველთვიური ფასი, ფარული პირობების გარეშე. ადრეული წვდომის პირველი 100 მომხმარებელი პირველ თვეს ფასდაკლებით მიიღებს.",
                },
                {
                  q: "რატომ ვერ ვიწყებ ახლავე?",
                  a: "კონსიერჟი მთელ კორპუსს ერთ მარშრუტზე ემსახურება. სანამ საკმარისი მეზობელი არ შეიკრიბება, ვიზიტებს ვერ დავიწყებთ. ამიტომ ჯერ ადგილს იკავებ და გახსნისას პირველი გაიგებ.",
                },
                {
                  q: "როდის მოდის კონსიერჟი?",
                  a: "ყოველ საღამოს, ფიქსირებულ ფანჯარაში. ვიზიტისთანავე აპში ხედავ ზუსტ დროსა და ფოტოს.",
                },
                {
                  q: "პაკეტები სად ვიშოვო?",
                  a: "არსად. ბრენდირებულ პაკეტებს ჩვენ მოგაწვდით, მარაგს ჩვენვე ვაკვირდებით და ახალს დროულად მოგიტანთ.",
                },
                {
                  q: "რა ხდება, თუ ვიზიტი ვერ შესრულდა?",
                  a: "აპში ხედავ კონკრეტულ მიზეზს (მაგ. სადარბაზო ვერ გაიღო) და ხვალ ისევ მოვდივართ.",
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
                დაიკავე ადგილი <span className="text-primary">შენს კორპუსში</span>
              </h2>
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-background/60">
                რეგისტრაცია უფასოა, ბარათი არ გჭირდება. როცა შენი კორპუსი
                შეივსება, პირველი გაიგებ და პირველ თვეს ფასდაკლებით მიიღებ.
              </p>
              <ul className="mt-6 grid gap-2 text-sm text-background/70">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-primary" />
                  2 წუთი და ადგილი დაკავებულია
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-primary" />
                  პირველი 100: პირველი თვე ფასდაკლებით
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-primary" />
                  ვალდებულება არ გაქვს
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
