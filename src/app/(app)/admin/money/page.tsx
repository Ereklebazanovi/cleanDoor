"use client";

/**
 * /admin/money — the collection queue.
 *
 * Under Plan B the bank tells the app nothing. The client pays by TBC link or
 * transfer, and a human writes that month into the system afterwards. At a
 * hundred subscribers that is about a hundred acts a month, which makes it the
 * single largest piece of recurring manual work in the product.
 *
 * Each one used to cost five steps: find the client, open their page, scroll to
 * the subscription card, confirm, navigate back. Everything needed already
 * existed (`/api/subscription` takes a `uid` from an admin, and the client list
 * already knew who had lapsed), but the two halves were on different screens.
 * This is those halves joined: the queue is sorted by who owes, and the button
 * is on the row.
 *
 * ⚠️ NOT an accounting ledger, and it no longer pretends to be one. Nothing
 * records what actually arrived in the bank, so the totals this screen used to
 * show were months multiplied by the standard rate, with a three-line
 * disclaimer underneath explaining why they might be wrong. A number needing a
 * paragraph of apology does not belong on the screen; the counts of people,
 * which were always exact, are what an admin acts on anyway.
 *
 * When TBC starts calling the webhook, real amounts become possible and this
 * screen becomes the exceptions list.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, ChevronRight, CloudOff, Search } from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import {
  runSubscriptionAction,
  subscribeAllSubscriptions,
  useCardPayments,
  type SubscriptionWithId,
} from "@/lib/subscriptions";
import {
  CYCLE_DAYS,
  daysLeft,
  formatPaidUntil,
  serviceStartsOn,
} from "@/lib/billing";
import { formatGeorgianDayKeyFrom } from "@/lib/date";
import { useSettings } from "@/context/SettingsContext";
import {
  BILLING_STATE,
  billingStateOf,
  isCollectable,
  type BillingState,
} from "@/lib/billingState";
import { getBuildings, isBuildingLive } from "@/lib/buildings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
} from "@/components/ui/alert-dialog";
import type { Subscription } from "@/types";
import { cn } from "@/lib/utils";

export default function AdminMoneyPage() {
  return (
    <AuthGate allow={["admin"]}>
      <Money />
    </AuthGate>
  );
}

/** One client as this screen sees them. */
type Row = {
  user: UserWithId;
  sub: Subscription | undefined;
  state: BillingState;
  /** Days of paid month left. Negative once lapsed, null with no `paidUntil`. */
  left: number | null;
  buildingName: string;
  collectable: boolean;
  /** Never paid, and their building is open, so they can pay today. */
  firstPayment: boolean;
};

/**
 * The five chips, in the order a subscriber passes through them.
 *
 * 🧭 Set by the founders on 2026-09-06, and the shape is the point. What was
 * here before was "გადასახდელი", a UNION of everyone who owed anything, sitting
 * next to "ვადა ამოიწურა", which was one third of it. Two chips read alike,
 * one contained the other, and their counts disagreed for a reason nobody
 * could see. So the union is gone and each chip is now exactly one state:
 * a person appears under one of them, never two.
 *
 * The chip an admin cannot find anybody in is therefore a real answer, not a
 * filtering accident.
 */
type Filter = "first" | "past_due" | "expiring" | "paid" | "all";

const FILTER_LABEL: Record<Filter, string> = {
  // Registered, their building is open, and no payment has ever been recorded.
  first: "პირველი გადახდა",
  past_due: BILLING_STATE.past_due.label,
  expiring: BILLING_STATE.expiring.label,
  // Paid up and not near the end: the people nothing has to be done about.
  paid: BILLING_STATE.active.label,
  all: "ყველა",
};

/* A `gel()` helper turned a count of months into an amount at the standard
   rate. It and every figure it produced went on 2026-09-05: nothing records
   what actually arrived in the bank, so those were estimates wearing a
   currency symbol, on the one screen where that is least forgivable. */

function Money() {
  const { renewalNoticeDays } = useSettings();
  const [clients, setClients] = useState<UserWithId[]>([]);
  const [subs, setSubs] = useState<SubscriptionWithId[]>([]);
  /**
   * `null` until fetched, and the list waits for it.
   *
   * Not pedantry: whether a building is open is what decides if a client with
   * no subscription is money owed or a neighbour still waiting. Rendering
   * before it arrives shows an under-counted queue and the wrong building
   * against every name, then silently corrects itself a moment later. On a
   * screen whose buttons grant paid months, the admin must never be reading a
   * version of the truth that is about to change under them.
   */
  const [buildings, setBuildings] = useState<Record<
    string,
    { name: string; live: boolean }
  > | null>(null);
  const [loadingClients, setLoadingClients] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [search, setSearch] = useState("");
  /**
   * Opens on everyone, and that is a change of 2026-09-06.
   *
   * It used to open on the collection queue, which was the right default while
   * one chip held everybody who owed anything. Now that each chip is a single
   * state, any of them as a default would HIDE two thirds of the work behind a
   * tap. "ყველა" hides nothing, and the list is sorted worst-first, so the
   * people to chase are still the first thing under the thumb.
   */
  const [filter, setFilter] = useState<Filter>("all");
  const [target, setTarget] = useState<Row | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  /**
   * 💳 With card payments on, this stops being the place every month is
   * recorded and becomes the place for the exceptions: a bank transfer, a
   * card that would not go through. Clients pay by card themselves and the
   * month appears on its own, so the manual button steps back and says what
   * it is for, instead of inviting an admin to open a month a client was
   * about to pay for. Decided with the user on 2026-10-24.
   */
  const cardOn = useCardPayments()?.enabled === true;

  useEffect(() => {
    getBuildings()
      .then((list) =>
        setBuildings(
          Object.fromEntries(
            list.map((b) => [b.id, { name: b.name, live: isBuildingLive(b) }]),
          ),
        ),
      )
      // An empty map rather than `null`, so a failed fetch shows the list with
      // building names missing instead of a skeleton that never resolves.
      .catch(() => setBuildings({}));
  }, []);

  useEffect(() => {
    const unsubs = [
      subscribeUsers(
        (list) => {
          setClients(list.filter((u) => u.role === "user"));
          setLoadingClients(false);
        },
        (e) => {
          setError(e.message);
          setLoadingClients(false);
        },
      ),
      subscribeAllSubscriptions((list, cached) => {
        setSubs(list);
        setFromCache(cached);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const rows = useMemo<Row[]>(() => {
    const byUid = new Map(subs.map((s) => [s.uid, s]));
    return clients
      .map((user) => {
        const sub = byUid.get(user.uid);
        const state = billingStateOf(sub, { noticeDays: renewalNoticeDays });
        const building = buildings?.[user.buildingId];
        return {
          user,
          sub,
          state,
          left: sub ? daysLeft(sub) : null,
          buildingName: building?.name ?? "კორპუსის გარეშე",
          collectable: isCollectable(state, building?.live ?? false),
          // A subscription-less account in a `forming` building is a
          // WAITLISTER, not a first payment waiting to be taken: nobody walks
          // their street yet. `isCollectable` draws the same line and explains
          // it at length; this is that line, for one chip.
          firstPayment: state === "none" && (building?.live ?? false),
        };
      })
      .sort(
        (a, b) =>
          BILLING_STATE[a.state].priority - BILLING_STATE[b.state].priority ||
          a.user.name.localeCompare(b.user.name),
      );
  }, [clients, subs, buildings, renewalNoticeDays]);

  const totals = useMemo(() => {
    let pastDue = 0;
    let expiring = 0;
    let first = 0;
    let active = 0;
    for (const r of rows) {
      if (r.state === "past_due") pastDue++;
      if (r.state === "expiring") expiring++;
      if (r.state === "active") active++;
      if (r.firstPayment) first++;
    }
    return { pastDue, expiring, first, active };
  }, [rows]);

  const counts: Record<Filter, number> = {
    first: totals.first,
    past_due: totals.pastDue,
    expiring: totals.expiring,
    paid: totals.active,
    all: rows.length,
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "first" && !r.firstPayment) return false;
      if (filter === "past_due" && r.state !== "past_due") return false;
      if (filter === "expiring" && r.state !== "expiring") return false;
      if (filter === "paid" && r.state !== "active") return false;
      if (!q) return true;
      return (
        r.user.name.toLowerCase().includes(q) ||
        r.user.phone.includes(q) ||
        (r.user.email ?? "").toLowerCase().includes(q) ||
        r.buildingName.toLowerCase().includes(q)
      );
    });
  }, [rows, search, filter]);

  /**
   * 💳 Record a received payment: one prepaid month added to whatever is left.
   *
   * `subscribe` opens a first month, `renew` extends an existing one; both land
   * on the same `paidUntil` arithmetic server-side, and the server checks that
   * the caller is an admin before touching anybody else's subscription.
   */
  async function record(row: Row) {
    setBusyUid(row.user.uid);
    try {
      const updated = await runSubscriptionAction(
        row.sub ? "renew" : "subscribe",
        row.user.uid,
        // `row` is the object the dialog was opened with, so this is what the
        // admin saw when they decided - not whatever the live list holds now.
        { expectLastPaymentAt: row.sub?.lastPaymentAt ?? null },
      );
      toast.success(
        updated.paidUntil
          ? `${row.user.name}: თვე ჩაირიცხა, ვადა ${formatPaidUntil(updated.paidUntil)}.`
          : `${row.user.name}: თვე ჩაირიცხა.`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
    } finally {
      setBusyUid(null);
    }
  }

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        /* "ფული" was the founders' word for this screen and it was replaced on
           2026-09-06: it names the substance rather than the act, and this
           panel is where payments are recorded, not where money is kept. */
        title="გადახდები"
        /* Instructed the admin to open a bank statement and walk the whole
           list against it, which at a hundred clients is a hundred
           comparisons a day. It also read as a lecture on a screen somebody
           opens every morning. The screen shows who is unpaid; how the admin
           confirms the money arrived is their business, not the panel's. */
        description={
          cardOn
            ? "ბარათით გადახდა თავისით აისახება. ხელით მონიშნეთ მხოლოდ ის, ვინც გადარიცხვით გადაიხადა. სია იწყება იმით, ვისაც ვადა ყველაზე დიდი ხანია გაუვიდა."
            : "ვინც გადაიხადა, მონიშნეთ აქვე. სია იწყება იმით, ვისაც ვადა ყველაზე დიდი ხანია გაუვიდა."
        }
      />

      {/* 📴 The one warning this screen owes the admin. Every button below
          grants a month that cannot be taken back, so acting on a list that
          came off the disk (a client may have renewed since) is the one way
          this screen can cost real money. */}
      {fromCache && !loadingClients && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-700">
          <CloudOff className="mt-0.5 size-4 shrink-0" />
          <span>
            ინტერნეტის კავშირი არ დასტურდება. მონაცემები მეხსიერებიდანაა და
            შესაძლოა მოძველებული იყოს. გადახდის ჩაწერამდე დაელოდეთ განახლებას.
          </span>
        </div>
      )}

      {/* 💸 A row of three tiles stood here and was deleted on 2026-09-06.

          It counted lapsed, expiring and paid-this-month. Once the filters
          below became one chip per state, two of those three numbers were
          printed twice on one screen, a finger's width apart and in the same
          words, and the copy on the chips could be tapped. A number shown
          twice is not twice as visible; it is a screen a third longer.

          (The ₾ amounts had already gone on 2026-09-05, with the three-line
          disclaimer that explained why they could not be trusted.)

          The third tile, "ამ თვეში გადაიხადა", went with the row rather than
          alone: it counted payments RECORDED since the first of the month,
          which is not the same set as the people who are paid up, and two
          almost-identical figures are worse than one. If a monthly total is
          ever wanted again, it belongs in a report, not above a work queue. */}

      <div className="relative mt-4">
        <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="ძებნა სახელით, ტელეფონით, ელფოსტით ან კორპუსით…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-11 pl-8"
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {(Object.keys(FILTER_LABEL) as Filter[]).map((f) => {
          /* 🔴 The one number that has to be seen without being looked for.
             It used to be a tile with a red accent; the tiles are gone, so
             the colour moved onto the count rather than disappearing with
             them. Only while the chip is unselected: a selected chip is
             already black-on-white and the red would fight it. */
          const urgent = f === "past_due" && counts.past_due > 0;
          return (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                "min-h-9 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                filter === f
                  ? "border-transparent bg-foreground text-background"
                  : urgent
                    ? "border-red-500/30 bg-red-500/5 text-red-600 dark:text-red-400"
                    : "bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {FILTER_LABEL[f]}
              <span
                className={cn(
                  "ml-1.5 font-num tabular-nums",
                  filter === f || urgent ? "font-semibold" : "opacity-70",
                )}
              >
                {counts[f]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {loadingClients || buildings === null ? (
          <div className="grid gap-2">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : rows.length === 0 ? (
          /* No clients at all is a different sentence from an empty queue,
             and before launch it is the one that will actually be read. */
          <p className="py-10 text-center text-sm text-muted-foreground">
            ჯერ არცერთი კლიენტი არ დარეგისტრირებულა.
          </p>
        ) : filtered.length === 0 ? (
          <EmptyState filter={filter} searching={search.trim().length > 0} />
        ) : (
          <ul className="overflow-hidden rounded-xl border bg-card">
            {filtered.map((row, i) => (
              <MoneyRow
                key={row.user.uid}
                row={row}
                first={i === 0}
                busy={busyUid === row.user.uid}
                cardOn={cardOn}
                onRecord={() => setTarget(row)}
              />
            ))}
          </ul>
        )}
      </div>

      {/* One dialog for the whole list rather than one per row: at a hundred
          clients that is a hundred portals mounted to confirm a single act. */}
      <AlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cardOn ? "გადარიცხვა დავადასტუროთ?" : "დავადასტუროთ გადახდა?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {target && (
                <>
                  {cardOn &&
                    "ბარათით გადახდას ეს არ სჭირდება, ის თავისით აისახება. "}
                  „{target.user.name}“-ს დაემატება {CYCLE_DAYS} დღე
                  {target.sub?.paidUntil && target.left !== null && target.left > 0
                    ? " დარჩენილ დღეებზე"
                    : ""}
                  {/* 🗓 What the client is about to be TOLD, on the screen
                      where somebody decides to tell them. The visits start the
                      next morning whenever they are not already running, and
                      an admin who does not know that will answer a phone call
                      about it wrongly. */}
                  {/* A paused client restarts too: their visits are not
                      running, and the payment brings them back tomorrow. */}
                  {!target.sub ||
                  target.sub.status === "paused" ||
                  target.left === null ||
                  target.left <= 0 ? (
                    <>
                      {" "}და მომსახურება{" "}
                      {formatGeorgianDayKeyFrom(serviceStartsOn())} ჩაირთვება.
                      კლიენტს ეს თარიღი SMS-ით მიუვა.
                    </>
                  ) : (
                    <>{" "}და გაეგზავნება SMS.</>
                  )}{" "}
                  დარწმუნდით, რომ თანხა ნამდვილად შემოვიდა. შეცდომის
                  შემთხვევაში ბოლო ჩანაწერი აბონენტის გვერდიდან გააუქმეთ.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>გაუქმება</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (target) void record(target);
              }}
            >
              დადასტურება
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * One client. The name navigates to their full record, the button does the one
 * thing this screen exists for, and they are separate targets on purpose: a row
 * that is both a link and a button swallows one of the two on a phone.
 */
/** How the last month arrived, in the row's own words. Empty before card payments. */
const VIA_LABEL: Record<NonNullable<Subscription["lastPaymentVia"]>, string> = {
  card: "ბარათით",
  admin: "ხელით",
  mock: "ტესტური",
};

function MoneyRow({
  row,
  first,
  busy,
  cardOn,
  onRecord,
}: {
  row: Row;
  first: boolean;
  busy: boolean;
  /** Card payments are on: the manual record is the exception, and says so. */
  cardOn: boolean;
  onRecord: () => void;
}) {
  const { user, sub, state, left, buildingName } = row;

  /** The number that says how urgent this is, in words the admin reads fast. */
  /**
   * Where this client stands, in ONE sentence.
   *
   * 🏷 It used to share the line with a coloured badge naming the billing
   * state, and on 2026-09-06 the badge was deleted. Three things were naming
   * the same person at once: the chip above said "პირველი გადახდა", the badge
   * said "გამოწერის გარეშე" and this text said "გადახდა არ დაფიქსირებულა".
   * All true, all different words, and a founder reading them assumed they
   * meant three different things.
   *
   * So the badge went and this line absorbed what it was for: every state now
   * has a phrase here, including the two that used to have only a badge. It is
   * also the more useful half of the pair, because it carries the NUMBER an
   * admin acts on rather than a category they already filtered by.
   */
  const timing =
    state === "past_due" && left !== null
      ? `${-left} დღეა ვადაგასული`
      : state === "expiring" && left !== null
        ? `დარჩა ${left} დღე`
        : state === "paused"
          ? "პაუზაზეა"
          : state === "canceled"
            ? "გამოწერა გაუქმდა"
            : sub?.paidUntil
            ? `ვადა ${formatPaidUntil(sub.paidUntil)}`
            : // 💳 With cards on, nobody is waiting on the admin: the client
              // pays from their own portal and this row moves by itself.
              // Only someone in an OPEN building can pay; the waitlist and an
              // address still being checked cannot, and "waiting for a card
              // payment" on them was wrong (audit A-02).
              cardOn
              ? row.firstPayment
                ? "ელოდება ბარათით გადახდას"
                : !user.buildingId
                  ? "მისამართი მოწმდება"
                  : "კორპუსის გახსნის მოლოდინში"
              : "გადახდა არ დაფიქსირებულა";
  const via = sub?.lastPaymentVia ? ` · ${VIA_LABEL[sub.lastPaymentVia]}` : "";

  return (
    // 📱 The row wraps: on a phone the button goes under the name instead of
    // squeezing it to two letters, which made two clients read the same next
    // to the button that grants a paid month (audit A-02).
    <li
      className={cn(
        "flex flex-wrap items-center gap-2 px-3 py-3",
        !first && "border-t",
      )}
    >
      <Link
        href={`/admin/users/${user.uid}`}
        className="flex min-w-48 flex-1 items-center gap-3 rounded-lg transition-colors hover:opacity-70"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">
          {user.name.trim().slice(0, 2).toUpperCase() || "•"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{user.name}</span>
          {/* Red only where money has already been lost. The badge carried
              five colours, which on a list sorted by urgency meant the eye had
              nothing to land on. One colour, one meaning. */}
          <span
            className={cn(
              "mt-0.5 block truncate font-num text-xs tabular-nums",
              state === "past_due"
                ? "font-medium text-red-600 dark:text-red-400"
                : "text-muted-foreground",
            )}
          >
            {timing}
            {via} · {buildingName}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </Link>
      {/* 💳 With cards on, only where money is actually owed. A client who has
          just paid by card had a "გადარიცხვით გადაიხადა" button on their row,
          one click from a second month nobody paid for (found by the user on
          2026-10-24). The rare transfer from somebody paid up is recorded on
          their own page, where the same button still exists. */}
      {(!cardOn || row.collectable) && (
        <Button
          size="sm"
          variant={row.collectable && !cardOn ? "default" : "outline"}
          className={cn("ml-auto h-9 shrink-0", cardOn && "text-muted-foreground")}
          disabled={busy}
          onClick={onRecord}
        >
          {/* "ჩაწერა" alone did not say what was being recorded, on the button
              that grants a paid month and cannot be undone from here. With cards
              on it names the one case it is still for. */}
          {busy
            ? "…"
            : cardOn
              ? "გადარიცხვით გადაიხადა"
              : sub
                ? "გადახდის ჩაწერა"
                : "გამოწერის გახსნა"}
        </Button>
      )}
    </li>
  );
}

function EmptyState({
  filter,
  searching,
}: {
  filter: Filter;
  searching: boolean;
}) {
  if (searching) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        ამ ძებნით არავინ იძებნება.
      </p>
    );
  }
  // An empty queue is the good outcome, so it is worth saying plainly rather
  // than showing the same grey "nothing here" as a failed search.
  if (filter === "past_due") {
    return (
      <div className="grid place-items-center gap-2 py-10 text-center">
        <CheckCircle2 className="size-6 text-emerald-600" />
        <p className="text-sm font-medium">ყველა გადახდილია</p>
        <p className="text-xs text-muted-foreground">
          ამჟამად ვადაგასული აბონენტი არ არის.
        </p>
      </div>
    );
  }
  // Each of the remaining chips is one state, so "nobody here" means something
  // specific every time. A single grey sentence for all of them would throw
  // away the one thing the new filters were built to say.
  if (filter === "first") {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        ახალი კლიენტი, ვისაც პირველი გადახდა აკლია, არ არის.
      </p>
    );
  }
  if (filter === "expiring") {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        უახლოეს დღეებში ვადა არავის ეწურება.
      </p>
    );
  }
  if (filter === "paid") {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        გადახდილი გამოწერა ჯერ არავის აქვს.
      </p>
    );
  }
  return (
    <p className="py-8 text-center text-sm text-muted-foreground">
      ამ ფილტრით არავინ იძებნება.
    </p>
  );
}
