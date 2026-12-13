"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ACCESS_COPY } from "@/lib/access";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Hourglass,
  KeyRound,
  MessageCircle,
  Moon,
  PackageOpen,
  Phone,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { useAuth } from "@/context/AuthContext";
import {
  isBuildingLive,
  subscribeBuilding,
  type BuildingWithId,
} from "@/lib/buildings";
import {
  startCardPayment,
  subscribeSubscription,
  runSubscriptionAction,
  useCardPayments,
  type SubscriptionAction,
} from "@/lib/subscriptions";
import {
  daysLeft,
  effectiveStatus,
  formatPaidUntil,
  isServiceDay,
  MONTHLY_PRICE_GEL,
  resumedPaidUntil,
} from "@/lib/billing";
import { isMockPayments } from "@/lib/payments";
import { isReturnOutcome, PAY_COPY, RETURN_COPY } from "@/lib/paymentCopy";
import { useSettings } from "@/context/SettingsContext";
import {
  formatGeorgianDate,
  formatGeorgianDayKey,
  formatGeorgianDayKeyFrom,
  formatTbilisiTime,
  formatGeorgianWeekday,
  tbilisiDayKey,
} from "@/lib/date";
import {
  subscribeMyPickups,
  FAIL_REASON_LABEL,
  type PickupWithId,
} from "@/lib/pickups";
import { clientFailLabel } from "@/lib/pickupReasons";
import {
  createBagRequest,
  subscribeMyBagRequests,
} from "@/lib/bagRequests";
import { getNeighborCount } from "@/lib/waitlist";
import { fetchMyCardPayments } from "@/lib/cardPayments";
import { formatTetri } from "@/lib/billing";
import { ENTITY } from "@/lib/legal";
import { cn } from "@/lib/utils";
import type { MyCardPayment, Subscription, SubscriptionStatus } from "@/types";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  canReportVisit,
  ReportProblem,
} from "@/components/portal/ReportProblem";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Section } from "@/components/app-shell/Section";
import { InstallPrompt } from "@/components/app-shell/InstallPrompt";
import { OfflineNotice } from "@/components/app-shell/OfflineNotice";

const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  active: "აქტიური",
  paused: "შეჩერებული",
  past_due: "ვადა ამოიწურა",
  canceled: "გაუქმებული",
};

const STATUS_CLASS: Record<SubscriptionStatus, string> = {
  active: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  paused: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  past_due: "bg-red-500/15 text-red-600 dark:text-red-400",
  canceled: "bg-muted text-muted-foreground",
};

function timeOf(iso?: string): string | null {
  if (!iso) return null;
  return formatTbilisiTime(iso);
}

function dateOf(iso: string): string {
  return formatGeorgianDate(iso);
}

/** Warm, time-of-day greeting. Evening is the brand's home turf. */
function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h >= 5 && h < 11) return "დილა მშვიდობისა";
  if (h >= 11 && h < 17) return "გამარჯობა";
  if (h >= 17 && h < 23) return "საღამო მშვიდობისა";
  return "ღამე მშვიდობისა";
}

export default function PortalPage() {
  return (
    <AuthGate allow={["user"]}>
      <Portal />
    </AuthGate>
  );
}

function Portal() {
  const { firebaseUser, profile } = useAuth();
  const { renewalNoticeDays } = useSettings();
  const firstName = profile?.name?.trim().split(/\s+/)[0] ?? "";

  const [sub, setSub] = useState<Subscription | null>(null);
  const [loadingSub, setLoadingSub] = useState(true);
  const [pickups, setPickups] = useState<PickupWithId[]>([]);
  const [loadingPickups, setLoadingPickups] = useState(true);
  /** The visit status came off disk and the server has not confirmed it yet. */
  const [pickupsFromCache, setPickupsFromCache] = useState(false);
  /**
   * The client's building as last heard, tagged with the id it was heard FOR.
   * The tag is what lets a re-link to another building read as "not loaded
   * yet" instead of briefly showing the old building's state, without an
   * effect having to clear anything.
   */
  const [buildingSeen, setBuildingSeen] = useState<{
    forId: string;
    building: BuildingWithId | null;
  } | null>(null);
  const [neighbors, setNeighbors] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bagRequestOpen, setBagRequestOpen] = useState(false);
  const [requestingBags, setRequestingBags] = useState(false);

  /** 🧪 Build-time flag: is the rehearsal payment button in this build at all? */
  const mockPayments = isMockPayments();

  /** 💳 Card payments here, asked once; `null` until the answer is in. */
  const card = useCardPayments();
  /** On its way to Flitt's payment page. Never reset on success: we leave. */
  const [paying, setPaying] = useState(false);

  // 💳 Back from Flitt's payment page: `/portal?payment=paid` and the like,
  // set by `/api/payments/return` from what Flitt itself reported. Said once,
  // then taken off the address, so a refresh does not say it again. The month
  // itself arrives through the subscription listener, not through this word.
  useEffect(() => {
    const outcome = new URLSearchParams(window.location.search).get("payment");
    if (!isReturnOutcome(outcome)) return;
    const { tone, text } = RETURN_COPY[outcome];
    const show =
      tone === "success" ? toast.success : tone === "error" ? toast.error : toast.info;
    show(text, { duration: 10_000 });
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      subscribeSubscription(
        firebaseUser.uid,
        (s) => {
          setSub(s);
          setLoadingSub(false);
        },
        () => setLoadingSub(false),
      ),
      subscribeMyPickups(
        firebaseUser.uid,
        (list, fromCache) => {
          setPickups(list);
          setPickupsFromCache(fromCache);
          setLoadingPickups(false);
        },
        () => setLoadingPickups(false),
        45,
      ),
      subscribeMyBagRequests(firebaseUser.uid, (list) =>
        setBagRequestOpen(list.some((r) => r.status === "open")),
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  // Whether the user's building is open (`live`) or still forming, LIVE.
  //
  // 🏢 This was a one-shot `getBuilding` on mount. The admin opened the
  // building, the neighbours got the "your building is open" text, and a client
  // who already had the portal open kept reading "კორპუსი ჯერ არ გახსნილა",
  // with no payment option, until they happened to reload. Found in the
  // review of 2026-10-22 (F-01).
  useEffect(() => {
    const id = profile?.buildingId;
    if (!id) return;
    return subscribeBuilding(
      id,
      (b) => setBuildingSeen({ forId: id, building: b }),
      // Unreadable is not the same as missing: leave it unresolved, which the
      // screen treats as live exactly as it always has.
      () => {},
    );
  }, [profile?.buildingId]);
  /** `undefined` while loading, `null` when the document does not exist. */
  const building =
    buildingSeen && buildingSeen.forId === profile?.buildingId
      ? buildingSeen.building
      : undefined;
  const loadingBuilding = !!profile?.buildingId && building === undefined;

  // Today in Tbilisi, like the week ribbon below. A visit's `date` is stamped
  // by the 08:00 run, when the UTC and Tbilisi days agree, but "today" read in
  // UTC still showed last night's visit as today's between 00:00 and 04:00.
  const todayPickup = useMemo(() => {
    const today = tbilisiDayKey(new Date());
    return pickups.find((p) => p.date.slice(0, 10) === today) ?? null;
  }, [pickups]);

  const history = useMemo(
    () => pickups.filter((p) => p.id !== todayPickup?.id).slice(0, 14),
    [pickups, todayPickup],
  );

  // Last 7 days as a glanceable ribbon (Tbilisi day keys).
  const week = useMemo(() => {
    const byDay = new Map<string, PickupWithId["status"]>();
    for (const p of pickups) byDay.set(p.date.slice(0, 10), p.status);
    return Array.from({ length: 7 }, (_, i) => {
      const key = tbilisiDayKey(new Date(), -(6 - i));
      return {
        key,
        // UTC, because `key` is a YYYY-MM-DD string parsed at UTC midnight.
        label: formatGeorgianWeekday(key, { short: true, utc: true }),
        status: byDay.get(key) ?? null,
        // 🗓 Sunday: no visit by design, drawn faded rather than as a gap.
        rest: !isServiceDay(key),
      };
    });
  }, [pickups]);

  const monthDone = useMemo(() => {
    const monthKey = tbilisiDayKey(new Date()).slice(0, 7);
    return pickups.filter(
      (p) => p.status === "done" && p.date.startsWith(monthKey),
    ).length;
  }, [pickups]);

  /**
   * Has the service ever actually run for this person? It gates the "add to
   * home screen" ask: one delivered visit is the earliest moment the request
   * is about something they have seen rather than something we promised.
   */
  const hasCompletedVisit = useMemo(
    () => pickups.some((p) => p.status === "done"),
    [pickups],
  );

  /**
   * File a bag request. The address is snapshotted onto the request so the
   * admin list can plan a drop-off without a second read, and so a later
   * profile edit does not rewrite what was asked for.
   */
  async function onRequestBags() {
    if (!firebaseUser || !profile) return;
    setRequestingBags(true);
    try {
      await createBagRequest({
        userId: firebaseUser.uid,
        buildingId: profile.buildingId ?? "",
        addressSnapshot: profile.address ?? "",
      });
      toast.success("მოთხოვნა მიღებულია. პაკეტებს უახლოეს ვიზიტზე მოგიტანთ.");
    } catch {
      toast.error("ვერ გაიგზავნა. სცადეთ თავიდან.");
    } finally {
      setRequestingBags(false);
    }
  }

  async function payByCard() {
    setPaying(true);
    try {
      window.location.assign(await startCardPayment());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : PAY_COPY.checkoutFailed);
      setPaying(false);
    }
  }

  /**
   * 💳 The card button. On Flitt's test merchant it says so in its own label
   * and wears the dashed outline of the old rehearsal button: a test payment
   * that looks like a real one is how a screenshot ends up read as a receipt.
   */
  function payButton(first: boolean, className = "") {
    const sandbox = card?.sandbox === true;
    return (
      <Button
        variant={sandbox ? "outline" : "default"}
        className={`h-11 ${sandbox ? "border-dashed" : ""} ${className}`}
        disabled={paying}
        onClick={payByCard}
      >
        {paying
          ? "…"
          : sandbox
            ? PAY_COPY.sandbox
            : first
              ? PAY_COPY.payFirst
              : PAY_COPY.renew}
      </Button>
    );
  }

  async function act(action: SubscriptionAction) {
    setBusy(true);
    setError(null);

    // Optimistic UI: flip the card immediately, revert if the server refuses.
    const prev = sub;
    if (sub && action === "pause") setSub({ ...sub, status: "paused" });
    if (sub && action === "resume") setSub({ ...sub, status: "active" });

    try {
      const updated = await runSubscriptionAction(action);
      toast.success(
        action === "pause"
          ? "სერვისი შეჩერდა. კარგი დასვენება!"
          : action === "resume"
            ? updated.status === "active" && updated.startsOn
              ? `სერვისი გაგრძელდა. ${formatGeorgianDayKeyFrom(updated.startsOn)} ისევ მოვალთ.`
              : "სერვისი გაგრძელდა."
            : action === "renew"
              ? `თვე განახლდა. ვადა: ${updated.paidUntil ? formatPaidUntil(updated.paidUntil) : "-"}.`
              : action === "cancel"
                ? subStatus === "paused"
                  ? "გამოწერა აღარ განახლდება."
                  : "გამოწერა აღარ განახლდება. ვადის ბოლომდე ყველაფერი ჩვეულებრივად გრძელდება."
                : action === "uncancel"
                  ? "გამოწერა გრძელდება."
                  : "გამოწერა გააქტიურდა.",
      );
    } catch (e) {
      setSub(prev);
      toast.error(e instanceof Error ? e.message : "შეცდომა. სცადეთ თავიდან.");
    } finally {
      setBusy(false);
    }
  }

  // Waitlist: building not yet opened and no active subscription.
  /**
   * A user with no `buildingId` at all asked for a building that does not
   * exist yet; an admin still has to create it. That is emphatically NOT a
   * live building, and treating it as one is what the old `: true` fallback
   * did - it showed the full service UI to someone we cannot serve.
   *
   * The `: true` that remains is for a building still LOADING. Nothing acts
   * on it: the status card and the subscription section stay on their
   * skeletons until the building arrives (`loadingBuilding`), so a waitlisted
   * client no longer sees the live screen flash first.
   *
   * 🏚 A building that loaded and does NOT EXIST is pending, not live. It used
   * to fall into the same "assume live" branch as loading, so a client whose
   * building had been deleted was offered a payment the server then refused
   * (`building_forming`). Their address needs an admin, which is exactly what
   * the pending state says. (Review of 2026-10-22, F-01.)
   */
  const pendingBuilding =
    !!profile && (!profile.buildingId || building === null);
  const buildingLive = pendingBuilding
    ? false
    : building
      ? isBuildingLive(building)
      : true;

  /**
   * 💳 The billing month, derived rather than read.
   *
   * `sub.status` is written by the server and nothing runs at the instant a
   * paid month ends, so a lapsed subscription still says "active" until the
   * next generator run repairs it. Every decision below therefore asks
   * `effectiveStatus`, which compares `paidUntil` to right now.
   */
  const subStatus = sub ? effectiveStatus(sub) : null;
  const left = sub ? daysLeft(sub) : null;
  const endingSoon =
    subStatus === "active" && left !== null && left <= renewalNoticeDays;

  /**
   * "7 სექტემბრიდან", while the paid service has not begun yet.
   *
   * 🗓 The gap between paying and the first visit, which is normally a few
   * hours and never more than a day: the courier's round is built at 08:00 and
   * walked by noon, so a payment recorded after that starts tomorrow. The
   * client was told the date by SMS and this is where they come to check it.
   *
   * `null` once the day arrives, and for every subscription made before
   * 2026-09-06, which never had a start date and does not need one.
   */
  const startsOnLabel =
    sub?.startsOn && sub.startsOn > tbilisiDayKey(new Date())
      ? formatGeorgianDayKeyFrom(sub.startsOn)
      : null;

  // 🗓 Sunday is the rest day: no visit today is the plan, not a fault. And
  // the next visit is "tomorrow" only when tomorrow is not a Sunday.
  const restDay = !isServiceDay(tbilisiDayKey(new Date()));
  const nextVisitWord = isServiceDay(tbilisiDayKey(new Date(), 1)) ? "ხვალ" : "ორშაბათს";

  const waitlisted = !buildingLive && !(subStatus === "active");

  /**
   * 💳 Is a card payment the next thing this client needs?
   *
   * When the month is ending or has ended, when they left and may come back,
   * and when they are paused with little paid time left. The pause case asks
   * about the CREDITED balance: a client paused with twenty days owed must not
   * be nudged to buy a month they do not need yet, while one whose month ran
   * out before the pause will be overdue the moment they resume.
   *
   * Only for an open building: the server refuses a payment for any other,
   * and a button that can only fail is worse than none.
   */
  const cardOn = card?.enabled === true;
  const owedLeft =
    sub && subStatus === "paused"
      ? daysLeft({ ...sub, paidUntil: resumedPaidUntil(sub) })
      : left;
  const renewDue =
    cardOn &&
    buildingLive &&
    (endingSoon ||
      subStatus === "past_due" ||
      subStatus === "canceled" ||
      (subStatus === "paused" &&
        (owedLeft === null || owedLeft <= renewalNoticeDays)));

  // Social proof: once we know the user is on a waitlist, fetch how many
  // neighbours have registered to the same building (server-computed, since
  // Security Rules forbid a client from counting other users).
  useEffect(() => {
    if (!waitlisted) return;
    let active = true;
    getNeighborCount().then((n) => active && setNeighbors(n));
    return () => {
      active = false;
    };
  }, [waitlisted]);

  /**
   * 💳 "გადახდები": this client's card payments, from `/api/payments/mine`
   * (the ledger is not readable from a browser). Asked again whenever the
   * subscription's last payment or end date moves, which is what a new
   * payment or a refund does.
   */
  const [myPayments, setMyPayments] = useState<MyCardPayment[] | null>(null);
  const lastPaymentAt = sub?.lastPaymentAt;
  const paidUntil = sub?.paidUntil;
  useEffect(() => {
    let active = true;
    fetchMyCardPayments().then((p) => active && setMyPayments(p));
    return () => {
      active = false;
    };
  }, [firebaseUser, lastPaymentAt, paidUntil]);

  return (
    <div className="mx-auto w-full max-w-lg p-4 md:p-8">
      <div className="mb-6">
        <h1 className="font-heading text-2xl tracking-tight">
          {greeting()}
          {firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          მართეთ თქვენი ყოველდღიური კომფორტი აქედან.
        </p>
      </div>

      {/* დღევანდელი სტატუსი: პროდუქტის გული. ოთხი "კოსტიუმი". */}
      <div className="overflow-hidden rounded-2xl border shadow-sm transition-colors duration-500">
        {loadingPickups || loadingSub || loadingBuilding ? (
          <div className="animate-pulse space-y-3 bg-card p-7">
            <div className="h-4 w-24 rounded bg-muted" />
            <div className="h-9 w-40 rounded bg-muted" />
            <div className="h-3 w-56 rounded bg-muted" />
          </div>
        ) : todayPickup?.status === "done" ? (
          /* შესრულდა: მელნის ბარათი, ლაიმის აქცენტი, დრო არის გმირი */
          <div className="bg-foreground p-7 text-background">
            <p className="flex items-center gap-2 text-sm font-medium text-background/60">
              <CheckCircle2 className="size-4 text-brass-ink" />
              ვიზიტი შესრულებულია
            </p>
            {/* The time is the whole proof now. Photo proof was killed on
                2026-07-30, so there is no thumbnail to sit beside it. */}
            <div className="mt-2">
              <span className="font-heading text-5xl text-brass-ink tabular-nums">
                {timeOf(todayPickup.completedAt) ?? "✓"}
              </span>
            </div>
            <p className="mt-3 text-sm text-background/70">
              სივრცე მოწესრიგებულია.
            </p>
            <ReportProblem
              pickupId={todayPickup.id}
              className="mt-3 h-9 border-background/25 bg-transparent text-background hover:bg-background/10 hover:text-background dark:border-background/25 dark:bg-transparent dark:hover:bg-background/10"
            />
          </div>
        ) : todayPickup?.status === "failed" ? (
          /* ვერ შესრულდა: პრობლემა + გეგმა, არა განგაში */
          <div className="border-l-4 border-l-red-500 bg-card p-7">
            <p className="flex items-center gap-2 text-sm font-medium text-red-600 dark:text-red-400">
              <XCircle className="size-4" />
              დღეს ვიზიტი ვერ შესრულდა
            </p>
            <p className="mt-3 text-base font-semibold">
              {todayPickup.failReason
                ? FAIL_REASON_LABEL[todayPickup.failReason]
                : "მიზეზი დაზუსტდება"}
            </p>
            {todayPickup.note && (
              <p className="mt-1 text-sm text-muted-foreground">
                ასისტენტის შენიშვნა: „{todayPickup.note}“
              </p>
            )}
            <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              ვიზიტი მომდევნო დღეს განახლდება. შეკითხვების შემთხვევაში, დაგვიკავშირდით.
            </p>
            {/* 🗣 The sentence above, made into something to press. */}
            <ReportProblem pickupId={todayPickup.id} className="mt-3 h-9" />
          </div>
        ) : todayPickup ? (
          /* მოლოდინში: მშვიდი + ცოცხალი პულსი */
          <div className="bg-card p-7">
            <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
              </span>
              დღევანდელი ვიზიტი
            </p>
            <p className="mt-3 font-heading text-2xl tracking-tight">
              დატოვეთ პაკეტი კართან
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {/* ⏸ Paused after 08:00: the route was already built and the
                  day was not credited back, so the visit still happens and
                  the pause starts tomorrow. Saying only "paused" under a
                  card that says "leave the bag" was the contradiction the
                  audit found (F-03). */}
              {subStatus === "paused"
                ? "სერვისი ხვალიდან შეჩერდება. დღევანდელი ვიზიტი ჩვეულებრივ შედგება."
                : "ასისტენტი მალე მოგემსახურებათ. ვიზიტის დასრულებისთანავე, აქ აისახება ზუსტი დრო."}
            </p>
          </div>
        ) : subStatus === "paused" ? (
          <div className="bg-card p-7">
            <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Moon className="size-4" />
              პაუზა
            </p>
            <p className="mt-3 font-heading text-2xl tracking-tight">
              სერვისი დროებით შეჩერებულია
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              სერვისის გაგრძელება შეგიძლიათ ნებისმიერ დროს, ერთი ღილაკის დაჭერით.
              პაუზის დღეები გამოწერის ვადას დაემატება.
            </p>
          </div>
        ) : subStatus === "past_due" ? (
          /* ვადა ამოიწურა: ფაქტი და ერთი გამოსავალი, არა საყვედური */
          <div className="bg-card p-7">
            <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <CalendarClock className="size-4" />
              გამოწერის ვადა
            </p>
            <p className="mt-3 font-heading text-2xl tracking-tight">
              ვადა ამოიწურა
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {sub?.paidUntil
                ? `სერვისი აქტიური იყო ${formatPaidUntil(sub.paidUntil, "until")}. განაახლეთ თვე და ვიზიტები მომდევნო დღიდან გაგრძელდება.`
                : "განაახლეთ თვე და ვიზიტები მომდევნო დღიდან გაგრძელდება."}
            </p>
            {/* 💳 The renewal is a card payment where cards are on. Where they
                are not (no keys yet), the old line stays: a renewal button
                that granted a month without charging was removed on purpose,
                see the note in /api/subscription. */}
            {card === null ? null : renewDue ? (
              payButton(false, "mt-4 w-full")
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                განახლებისთვის დაგვიკავშირდით. ბარათით გადახდა მალე ჩაირთვება.
              </p>
            )}
          </div>
        ) : waitlisted ? (
          /* მოლოდინის სია: კორპუსი ჯერ არ გახსნილა */
          <div className="bg-card p-7">
            <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Hourglass className="size-4 text-primary" />
              მოლოდინის სია
            </p>
            <p className="mt-3 font-heading text-2xl tracking-tight">
              {pendingBuilding ? "მისამართი მოწმდება" : "კორპუსი ჯერ არ გახსნილა"}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {pendingBuilding
                ? "თქვენი კორპუსი სიაში არ იყო. მისამართს ვამოწმებთ და დამატებისთანავე მიიღებთ შეტყობინებას."
                : "თქვენი მოთხოვნა დაფიქსირებულია. სერვისის გააქტიურებისთანავე მიიღებთ შეტყობინებას."}
            </p>
            {/* Social proof: neighbour count (server-computed). Shown only when
                there is at least one OTHER registrant (count includes self).
                Meaningless before the building exists, so it waits. */}
            {!pendingBuilding && neighbors !== null && neighbors >= 2 && (
              <div className="mt-4 rounded-xl bg-primary/10 px-4 py-3 text-sm text-muted-foreground">
                <span className="font-heading text-4xl tracking-tight text-primary tabular-nums">
                  {neighbors}
                </span>
                <br />
                მსურველი ელოდება ამ კორპუსში სერვისის გააქტიურებას.
              </div>
            )}
          </div>
        ) : sub && subStatus === "active" && restDay && !startsOnLabel ? (
          /* კვირა: დასვენების დღე, ვიზიტი არ არის და არც უნდა იყოს */
          <div className="bg-card p-7">
            <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Moon className="size-4" />
              დასვენების დღე
            </p>
            <p className="mt-3 font-heading text-2xl tracking-tight">
              დღეს კვირაა
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              კვირა დასვენების დღეა. შემდეგი ვიზიტი ორშაბათს, 10:00-12:00.
            </p>
          </div>
        ) : (
          <div className="bg-card p-7">
            <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <PackageOpen className="size-4" />
              {sub ? "დღევანდელი განრიგი" : "სტატუსი"}
            </p>
            {/* 🗓 A subscriber whose service has not started yet is told the
                day, not "soon". They were given that date by SMS a minute ago
                and this is the first screen they open to check it; a generic
                "visits are planned in the morning" would read as though we had
                lost track of them. */}
            <p className="mt-3 font-heading text-2xl tracking-tight">
              {!sub
                ? "სერვისი ჯერ არ დაწყებულა"
                : startsOnLabel
                  ? "მომსახურება მალე იწყება"
                  : "ვიზიტი მზადდება"}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {!sub
                ? "დაიწყეთ გამოწერა და ვიზიტები მომდევნო დღიდან დაიწყება."
                : startsOnLabel
                  ? `პირველი ვიზიტი ${startsOnLabel}, 10:00-12:00.`
                  : "დღის ვიზიტები დილით იგეგმება და აქ გამოჩნდება."}
            </p>
          </div>
        )}
      </div>

      {/* შემდეგი ვიზიტი: ჩნდება მხოლოდ დღევანდელის შესრულების შემდეგ, რომ
          რიტმის განცდა დაიხუროს („მოწესრიგდა, ხვალ ისევ"). */}
      {/* A quiet line, not a second card. This exists only to close the rhythm
          ("done, and again tomorrow"); as a bordered panel with its own icon
          tile it competed with the status card directly above it. */}
      {/* 📴 Qualifies the status card directly above: with no signal the answer
          is the last one we heard, which on this screen is exactly the thing
          the client must not mistake for today's. */}
      {pickupsFromCache && !loadingPickups && (
        <OfflineNotice className="mt-3 px-1">
          კავშირი არ არის. ნაჩვენებია ბოლო ცნობილი მდგომარეობა, რომელიც
          შეიძლება დღევანდელს არ ემთხვეოდეს.
        </OfflineNotice>
      )}

      {todayPickup?.status === "done" && subStatus === "active" && (
        <p className="mt-3 flex items-center gap-2 px-1 text-sm text-muted-foreground">
          <CalendarClock className="size-4 shrink-0" />
          შემდეგი ვიზიტი: <span className="font-medium text-foreground">{nextVisitWord}, დილით</span>
        </p>
      )}

      {/* 📱 The ask to install, and only after the service has proved itself
          once. Offering it at registration is asking someone to keep a shortcut
          to a promise; offering it after a visit they have actually seen is
          asking about something that already works. It shows once and never
          returns after it is closed (see InstallPrompt). */}
      {hasCompletedVisit && <InstallPrompt />}

      {/* 🔑 A profile saved before the entrance question existed. Above the
          subscription, because without it the visits it pays for may never
          get past the front door. Gone the moment it is answered. */}
      {profile?.role === "user" && !profile.access && (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-500/5 px-4 py-3">
          <KeyRound className="size-5 shrink-0 text-amber-700 dark:text-amber-300" />
          <p className="min-w-0 flex-1 text-sm">{ACCESS_COPY.nudge}</p>
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href="/account#access" />}
          >
            {ACCESS_COPY.nudgeAction}
          </Button>
        </div>
      )}

      {/* ── გამოწერა ── */}
      <Section title="გამოწერა">
        <div className="grid gap-4">
          {loadingSub || loadingBuilding ? (
            <div className="grid gap-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : sub && subStatus ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASS[subStatus]}`}
                >
                  {STATUS_LABEL[subStatus]}
                </span>
                {/* 🧾 "გადახდილი: 4 თვე" stood here and was deleted on
                    2026-09-06. It counted, at somebody, how much money they
                    have handed over. That is a ledger line, and nobody opens
                    their own account to be told the total. The same line was
                    removed from `/account` on 2026-09-05 and this copy was
                    missed. */}
              </div>

              {/* 💳 ვადა: თარიღი და დარჩენილი დღეები.
                  Prepaid month, renewed by hand, so the date is not trivia:
                  it is the only thing telling the client when to act. */}
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t pt-3">
                {/* Just "ვადა". An earlier version labelled this row by status
                    and printed "აქტიურია" next to a past_due badge, which is a
                    screen contradicting itself. The badge states the status;
                    this row states the date, and they cannot disagree. */}
                <span className="text-sm text-muted-foreground">ვადა</span>
                <span className="text-sm font-medium tabular-nums">
                  {sub.paidUntil
                    ? formatPaidUntil(
                        subStatus === "paused"
                          ? (resumedPaidUntil(sub) ?? sub.paidUntil)
                          : sub.paidUntil,
                      )
                    : "-"}
                  {subStatus === "active" && left !== null && left > 0 && (
                    <span className="ml-2 font-normal text-muted-foreground">
                      {left} დღე
                    </span>
                  )}
                </span>
              </div>

              {endingSoon && (
                <p className="text-sm text-muted-foreground">
                  თვე იწურება. განაახლეთ ახლა და დარჩენილი დღეები ახალ თვეს
                  დაემატება.
                </p>
              )}

              {/* 💳 Expired is left out: the status card at the top already
                  carries the button, and two of them read as two payments. */}
              {renewDue && subStatus !== "past_due" && payButton(false)}



              {/* Bags: a button, not a balance.
                  Exact counting was cancelled on 2026-07-19 because the number
                  drifted from reality as soon as a bag tore or two were used at
                  once, and a wrong number is worse than none. The client asks
                  when they are running out. */}
              {subStatus === "active" &&
                (bagRequestOpen ? (
                  <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                    პაკეტების მოთხოვნა მიღებულია. ასისტენტი უახლოეს ვიზიტზე
                    მოგიტანთ.
                  </p>
                ) : (
                  /* 📦 Asked before it is sent. One stray tap used to put a
                     courier on the stairs with a roll nobody wanted (the user,
                     2026-10-24). Wording agreed with the user the same day. */
                  <AlertDialog>
                    <AlertDialogTrigger
                      render={
                        <Button variant="outline" disabled={requestingBags}>
                          {requestingBags ? "…" : "პაკეტების მოთხოვნა"}
                        </Button>
                      }
                    />
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>პაკეტების მოთხოვნა</AlertDialogTitle>
                        <AlertDialogDescription>
                          მოვითხოვოთ ახალი პაკეტები? ასისტენტი უახლოეს ვიზიტზე
                          მოგიტანთ.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                        <AlertDialogAction onClick={onRequestBags}>
                          მოთხოვნა
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                ))}
              {subStatus === "active" && !sub.cancelAtPeriodEnd && (
                <Button variant="outline" disabled={busy} onClick={() => act("pause")}>
                  {busy ? "…" : "დროებით შეჩერება"}
                </Button>
              )}
              {subStatus === "paused" && (
                <Button disabled={busy} onClick={() => act("resume")}>
                  {busy ? "…" : "სერვისის გაგრძელება"}
                </Button>
              )}


              {/* Leaving.
                  A product that hides the exit is not premium, it is sticky,
                  and the two read very differently to the person paying. This
                  is deliberately the quietest control on the screen, but it is
                  on the screen: `canceled` existed as a status with nothing in
                  the app able to set it, so the only way out was to stop paying
                  and wait to be marked overdue. */}
              {sub.cancelAtPeriodEnd ? (
                <div className="rounded-lg bg-muted px-3 py-2.5 text-sm">
                  <p className="text-muted-foreground">
                    გამოწერა აღარ განახლდება.
                    {/* ⏸ While paused nothing "continues as usual", and the
                        stored `paidUntil` is not the date they will get: the
                        credited one is (audit F-02, C-01). */}
                    {sub.paidUntil && subStatus === "paused" ? (
                      <>
                        {" "}
                        სერვისის გაგრძელების შემდეგ ვიზიტები{" "}
                        <span className="font-medium text-foreground">
                          {formatPaidUntil(
                            resumedPaidUntil(sub) ?? sub.paidUntil,
                            "until",
                          )}
                        </span>{" "}
                        შესრულდება.
                      </>
                    ) : sub.paidUntil ? (
                      <>
                        {" "}
                        ვიზიტები{" "}
                        <span className="font-medium text-foreground">
                          {formatPaidUntil(sub.paidUntil, "until")}
                        </span>{" "}
                        ჩვეულებრივ გაგრძელდება.
                      </>
                    ) : null}
                  </p>
                  <Button
                    variant="outline"
                    className="mt-2.5 h-10"
                    disabled={busy}
                    onClick={() => act("uncancel")}
                  >
                    {/* Paused, the card already has "სერვისის გაგრძელება";
                        two "გაგრძელება" buttons side by side read as one. */}
                    {busy
                      ? "…"
                      : subStatus === "paused"
                        ? "გაუქმების მოხსნა"
                        : "გამოწერის გაგრძელება"}
                  </Button>
                </div>
              ) : (
                (subStatus === "active" || subStatus === "paused") && (
                  <AlertDialog>
                    <AlertDialogTrigger
                      render={
                        <button
                          type="button"
                          disabled={busy}
                          className="justify-self-start text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                        >
                          გამოწერის გაუქმება
                        </button>
                      }
                    />
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>გამოწერის გაუქმება</AlertDialogTitle>
                        <AlertDialogDescription>
                          {subStatus === "paused" ? (
                            "გამოწერა აღარ განახლდება. სერვისის გაგრძელების შემდეგ ვიზიტები ვადის ბოლომდე ჩვეულებრივ შესრულდება. გადახდილი თანხა არ ბრუნდება."
                          ) : (
                            <>
                              გამოწერა აღარ განახლდება. ვიზიტები{" "}
                              {sub.paidUntil &&
                                formatPaidUntil(sub.paidUntil, "until")}{" "}
                              ჩვეულებრივ გაგრძელდება. გადახდილი თანხა არ ბრუნდება.
                            </>
                          )}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>უკან</AlertDialogCancel>
                        <AlertDialogAction onClick={() => act("cancel")}>
                          გაუქმება
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )
              )}
            </>
          ) : waitlisted ? (
            <div className="rounded-md bg-primary/10 px-3 py-2.5 text-sm text-foreground">
              თქვენი მისამართი ამჟამად მოლოდინის რეჟიმშია. კორპუსის
              გააქტიურებისთანავე შეტყობინებას მიიღებთ.
            </div>
          ) : (
            /* 💳 The building is open: the first month, by card.
               Where cards are not on yet (no keys), the old Early Access line
               stays. It once said "გამოწერის დაწყება" and did exactly that,
               for free; saying plainly that payment is coming is better than
               a button that lies.

               Held back until we know which of the two is true, so the client
               does not read "coming soon" for a moment and then a price. */
            card === null ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <div className="grid gap-2">
                <div className="rounded-md bg-primary/10 px-3 py-2.5 text-sm text-foreground">
                  {cardOn
                    ? PAY_COPY.firstMonthIntro
                    : "თქვენი კორპუსი გაიხსნა. ბარათით გადახდა მალე ჩაირთვება და შეტყობინებას მიიღებთ."}
                </div>
                {cardOn && payButton(true)}
                {/* 🧪 The card payment, rehearsed without a card processor.

                    Present ONLY in a build made with NEXT_PUBLIC_PAYMENTS_MODE=mock,
                    which production is not (see `@/lib/payments`), and only where
                    the real card flow is off: with Flitt's sandbox keys present
                    the button above already rehearses the real thing, and two
                    "სატესტო გადახდა" buttons would be a guess for the tester.

                    Labelled as a rehearsal in the button itself and not only in a
                    comment. A fake payment that looks like a real one is how a
                    screenshot of a test ends up being read as a receipt. */}
                {mockPayments && !cardOn && (
                  <Button
                    variant="outline"
                    className="h-11 border-dashed"
                    disabled={busy}
                    onClick={() => act("subscribe")}
                  >
                    {busy ? "…" : `სატესტო გადახდა (${MONTHLY_PRICE_GEL} ₾)`}
                  </Button>
                )}
              </div>
            )
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Section>

      {/* ── გადახდები ──
          💳 Card payments only, and only ones that took money. A refund is
          said on the row it came from, so a shorter month never arrives
          without its reason next to it. Nothing is drawn until the list is
          known, or when there is nothing on it. */}
      {myPayments && myPayments.length > 0 && (
        <Section title="გადახდები">
          <ul className="grid gap-1 text-sm">
            {myPayments.map((p, i) => (
              <li
                key={`${p.at}-${i}`}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-1 py-1.5"
              >
                <span>{formatGeorgianDayKey(tbilisiDayKey(p.at))}</span>
                <span className="tabular-nums">
                  <span className="font-medium">{formatTetri(p.amount)} ₾</span>
                  <span className="ml-2 text-muted-foreground">ბარათით</span>
                  {p.refundedAmount > 0 && (
                    <span className="ml-2 text-emerald-700 dark:text-emerald-400">
                      დაბრუნდა {formatTetri(p.refundedAmount)} ₾
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* ── ისტორია ── */}
      <Section
        title="ისტორია"
        description={`ამ თვეში: ${monthDone} ვიზიტი`}
      >
        <div>
          {/* კვირის ლენტი: ერთი მზერით ჩანს სისტემატურობა.
              Sat on a `bg-muted/60` panel, which is the "grey box on grey box"
              the marketing pass removed everywhere else. Space separates it now. */}
          <div className="mb-5 flex justify-between gap-1">
            {week.map((d) => (
              <div key={d.key} className="flex flex-col items-center gap-1.5">
                <span
                  className={
                    d.status === "done"
                      ? "grid size-7 place-items-center rounded-full bg-foreground text-background"
                      : d.status === "failed"
                        ? "grid size-7 place-items-center rounded-full border-2 border-red-400 text-red-500"
                        : d.status === "pending"
                          ? "grid size-7 place-items-center rounded-full border-2 border-primary"
                          : d.rest
                            ? "grid size-7 place-items-center rounded-full bg-muted"
                            : "grid size-7 place-items-center rounded-full border border-dashed border-border"
                  }
                >
                  {d.status === "done" && <CheckCircle2 className="size-3.5" />}
                  {d.status === "failed" && <XCircle className="size-3.5" />}
                </span>
                <span
                  className={`text-[10px] ${d.rest ? "text-muted-foreground/50" : "text-muted-foreground"}`}
                >
                  {d.label}
                </span>
              </div>
            ))}
          </div>
          {loadingPickups ? (
            <div className="grid gap-2">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              ისტორია ჯერ ცარიელია. პირველი ვიზიტის შემდეგ აქ გამოჩნდება.
            </p>
          ) : (
            <ul className="grid gap-1">
              {history.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/50"
                >
                  {p.status === "done" ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : p.status === "failed" ? (
                    <XCircle className="size-4 shrink-0 text-red-500" />
                  ) : (
                    <Clock className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="flex-1 text-sm">{dateOf(p.date)}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.status === "done"
                      ? (timeOf(p.completedAt) ?? "შესრულებულია")
                      : p.status === "failed"
                        ? clientFailLabel(p)
                        : "არ შესრულებულა"}
                  </span>
                  {canReportVisit(p) && (
                    <div className="basis-full pl-7">
                      <ReportProblem pickupId={p.id} className="h-8" />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!loadingPickups && pickups.length > 0 && (
            <Link
              href="/portal/history"
              className="mt-4 flex h-11 items-center justify-center gap-1.5 rounded-lg border text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
            >
              სრული ისტორია
              <ArrowRight className="size-3.5" />
            </Link>
          )}
        </div>
      </Section>

      {/* ── დაგვიკავშირდით ──
          📞 The number the failed-visit card tells people to call, on the
          screen where they read it: a call, or WhatsApp to the same number,
          which is how most people here would rather write. The number lives
          in `@/lib/legal`, the same one /terms and the footer show. */}
      <Section title="დაგვიკავშირდით">
        <div className="flex flex-wrap gap-2">
          <a
            href={`tel:${ENTITY.phoneHref}`}
            className={cn(buttonVariants({ variant: "outline" }), "h-11 gap-2 tabular-nums")}
          >
            <Phone className="size-4" />
            {ENTITY.phone}
          </a>
          <a
            href={`https://wa.me/${ENTITY.phoneHref.replace(/\D/g, "")}`}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline" }), "h-11 gap-2")}
          >
            <MessageCircle className="size-4" />
            WhatsApp
          </a>
        </div>
      </Section>
    </div>
  );
}
