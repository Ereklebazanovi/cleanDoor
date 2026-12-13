"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  Building2,
  MessageSquareWarning,
  PackageCheck,
  ShoppingBag,
  Truck,
  Users,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { StatTile } from "@/components/app-shell/StatTile";
import { useAuth } from "@/context/AuthContext";
import { subscribeBuildings, isBuildingLive } from "@/lib/buildings";
import {
  subscribeAllSubscriptions,
  type SubscriptionWithId,
} from "@/lib/subscriptions";
import { billingStateOf, isCollectable } from "@/lib/billingState";
import {
  isServiceDay,
  isVisitDue,
  routeBuildAt,
  serviceStartsOn,
} from "@/lib/billing";
import { useSettings } from "@/context/SettingsContext";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import { subscribeLeads, type LeadWithId } from "@/lib/leads";
import {
  closeProblemReport,
  reportVisitDay,
  subscribeOpenProblemReports,
  type ProblemReportWithId,
} from "@/lib/problemReports";
import { auth } from "@/lib/firebase";
import { UNCLOSED_NOTE } from "@/lib/pickupReasons";
import {
  subscribeDayPickups,
  tbilisiDayAnchor,
  subscribeTodayPickups,
  FAIL_REASON_LABEL,
  type PickupWithId,
} from "@/lib/pickups";
import {
  cancelBagRequest,
  subscribeFulfilledBagRequests,
  subscribeOpenBagRequests,
  type BagRequestWithId,
} from "@/lib/bagRequests";
import {
  formatGeorgianDate,
  formatGeorgianDayKey,
  formatTbilisiTime,
  tbilisiDayKey,
} from "@/lib/date";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function AdminDashboardPage() {
  return (
    <AuthGate allow={["admin"]}>
      <Dashboard />
    </AuthGate>
  );
}

/**
 * How long a package request has been sitting.
 *
 * The one number an admin can act on now that handing the packages over is
 * the courier's. One or two days is the service working: the request came in
 * after this morning's round and goes out on the next. A week means the client
 * is getting no visits at all, and the fix for that is a phone call.
 */
function waitingLabel(createdAt: string): string {
  const days = Math.floor(
    (Date.now() - new Date(createdAt).getTime()) / 86_400_000,
  );
  return days < 1 ? "დღეს მოვიდა" : `${days} დღეა ელოდება`;
}

/** Below this many SMS left, the dashboard asks for a top-up. */
const SMS_LOW = 100;

/** How far back "გაცემული პაკეტები" looks. */
const HANDED_OUT_DAYS = 30;

function Dashboard() {
  const { profile } = useAuth();
  const { renewalNoticeDays } = useSettings();
  const [buildingList, setBuildingList] = useState<
    { id: string; name: string; live: boolean; courierId?: string }[]
  >([]);
  const [clients, setClients] = useState<UserWithId[]>([]);
  const [subs, setSubs] = useState<SubscriptionWithId[]>([]);
  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const [todayPickups, setTodayPickups] = useState<PickupWithId[]>([]);
  const [leads, setLeads] = useState<LeadWithId[]>([]);

  useEffect(
    () =>
      subscribeBuildings((l) =>
        setBuildingList(
          l.map((b) => ({
            id: b.id,
            name: b.name,
            live: isBuildingLive(b),
            courierId: b.courierId,
          })),
        ),
      ),
    [],
  );
  useEffect(() => subscribeAllSubscriptions((l) => setSubs(l)), []);

  /** Visits owed today by the same rule the 08:00 run builds the day with. */
  const { dueToday, beforeRouteBuild, restDay } = useMemo(() => {
    const now = new Date();
    const dayKey = tbilisiDayKey(now);
    const buildAt = routeBuildAt(now);
    const at = new Date(Math.max(now.getTime(), buildAt));
    const live = new Set(buildingList.filter((b) => b.live).map((b) => b.id));
    const buildingOf = new Map(clients.map((c) => [c.uid, c.buildingId]));
    return {
      dueToday: subs.filter(
        (s) =>
          isVisitDue(s, dayKey, at) && live.has(buildingOf.get(s.uid) ?? ""),
      ).length,
      beforeRouteBuild: now.getTime() < buildAt,
      restDay: !isServiceDay(dayKey),
    };
  }, [subs, clients, buildingList]);
  useEffect(
    () =>
      subscribeUsers((l) => {
        // The tile counts clients only; staff accounts are not "customers".
        setClients(l.filter((u) => u.role === "user"));
        setUserNames(Object.fromEntries(l.map((u) => [u.uid, u.name])));
      }),
    [],
  );
  useEffect(() => subscribeTodayPickups(setTodayPickups), []);

  /**
   * ⏱ The clock, ticking once a minute: "the visit window is over" is a
   * fact about now, and a dashboard left open from 09:00 must notice 12:30.
   */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  /**
   * The last service day's visits, for the ones the courier never closed.
   * Yesterday, or Saturday when today is Monday: Sunday has no visits.
   */
  const [yesterday, setYesterday] = useState<PickupWithId[]>([]);
  const lastDayWasYesterday = useMemo(
    () => isServiceDay(tbilisiDayKey(new Date(now), -1)),
    [now],
  );
  useEffect(
    () =>
      subscribeDayPickups(
        tbilisiDayAnchor(new Date(), lastDayWasYesterday ? -1 : -2),
        setYesterday,
      ),
    [lastDayWasYesterday],
  );

  /**
   * 💬 SMS left on the SMSOffice balance; null when unknown (SMS not live,
   * or SMSOffice did not answer). Asked once, when the dashboard opens.
   */
  const [smsLeft, setSmsLeft] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const user = auth.currentUser;
        if (!user) return;
        const res = await fetch("/api/sms/balance", {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        if (!res.ok) return;
        const body = (await res.json()) as { balance: number | null };
        if (active && typeof body.balance === "number") setSmsLeft(body.balance);
      } catch {
        // Unknown is not an alarm: the row simply does not appear.
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => subscribeLeads(setLeads), []);

  const [bagRequests, setBagRequests] = useState<BagRequestWithId[]>([]);
  useEffect(() => subscribeOpenBagRequests(setBagRequests), []);

  /**
   * 📦 Rolls handed over in the last 30 days, and by whom. The cutoff is
   * taken when the screen opens; a dashboard left open overnight shows a day
   * more than thirty, which is not worth a timer.
   */
  const [handedOut, setHandedOut] = useState<BagRequestWithId[]>([]);
  useEffect(
    () =>
      subscribeFulfilledBagRequests(
        new Date(Date.now() - HANDED_OUT_DAYS * 86_400_000).toISOString(),
        setHandedOut,
      ),
    [],
  );
  const buildingNames = useMemo(
    () => Object.fromEntries(buildingList.map((b) => [b.id, b.name])),
    [buildingList],
  );

  /**
   * 🗣 What clients told us about failed visits, still unanswered. Read live,
   * so a report sent while this screen is open appears without a reload.
   */
  const [reports, setReports] = useState<ProblemReportWithId[]>([]);
  useEffect(() => subscribeOpenProblemReports(setReports, () => {}), []);
  const [closingId, setClosingId] = useState<string | null>(null);
  /** A client's building, for the report rows: reports carry only the uid. */
  const clientBuilding = useMemo(
    () => new Map(clients.map((u) => [u.uid, u.buildingId])),
    [clients],
  );

  async function onCloseReport(id: string) {
    if (!profile) return;
    setClosingId(id);
    try {
      await closeProblemReport(id, profile.uid);
    } catch {
      toast.error("ვერ შესრულდა. სცადეთ თავიდან.");
    } finally {
      setClosingId(null);
    }
  }

  /**
   * Which request is waiting to be voided. One dialog for the whole list
   * rather than one per row, matching /admin/money: at a hundred requests that
   * would be a hundred portals mounted to confirm a single act.
   */
  const [bagTarget, setBagTarget] = useState<BagRequestWithId | null>(null);

  async function onCancelBags(id: string) {
    try {
      await cancelBagRequest(id);
      toast.success("მოთხოვნა გაუქმდა.");
    } catch {
      toast.error("ვერ შესრულდა. სცადეთ თავიდან.");
    }
  }

  /**
   * The whole of an admin's daily work, as three numbers.
   *
   * 🧭 The dashboard showed state: five buildings, three clients, 0/0 visits.
   * All true, none of it an instruction, and an admin who opened it had to
   * work out what any of it asked of them. These are the only three things
   * anybody does in this panel, so they are what it opens with.
   */
  const todo = useMemo(() => {
    const byUid = new Map(subs.map((s) => [s.uid, s]));
    const live = new Set(buildingList.filter((b) => b.live).map((b) => b.id));

    let toCollect = 0;
    // Waiting neighbours per CLOSED building: the number that decides whether
    // opening it is worth a courier's walk.
    const waiting = new Map<string, number>();
    for (const u of clients) {
      const sub = byUid.get(u.uid);
      const state = billingStateOf(sub, { noticeDays: renewalNoticeDays });
      if (isCollectable(state, live.has(u.buildingId))) toCollect++;
      if (u.buildingId && !live.has(u.buildingId)) {
        waiting.set(u.buildingId, (waiting.get(u.buildingId) ?? 0) + 1);
      }
    }

    /**
     * 🏢 Addresses a client typed because their building was not on the list,
     * and that nobody has acted on yet.
     *
     * Answered is derived, not stored: the request is done once the account
     * that made it has a `buildingId`. Until then that person has an account,
     * cannot be scheduled, and nothing anywhere said so - this row is the
     * whole reason "აბაშიძის 5" felt like it had been thrown away.
     */
    const linked = new Set(clients.filter((u) => u.buildingId).map((u) => u.uid));
    const requests = leads.filter(
      (l) =>
        l.source === "building-request" && (!l.userId || !linked.has(l.userId)),
    );

    const fullest = [...waiting.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      toCollect,
      requests,
      building: fullest
        ? {
            name:
              buildingList.find((b) => b.id === fullest[0])?.name ?? "კორპუსი",
            waiting: fullest[1],
          }
        : null,
    };
  }, [clients, subs, buildingList, renewalNoticeDays, leads]);

  const done = todayPickups.filter((p) => p.status === "done").length;
  const failedToday = todayPickups.filter((p) => p.status === "failed");

  /**
   * 🚨 The things that go wrong because somebody forgot, not because the code
   * did. Each was a line in the launch report; a line in a PDF is read
   * once, a row on the screen they open every morning is read every day.
   */
  const guard = useMemo(() => {
    const tbilisiMinutes = Math.floor(((now + 4 * 3600_000) % 86_400_000) / 60_000);
    const windowOver = tbilisiMinutes >= 12 * 60 + 30;

    // Open buildings with somebody paying in them and no courier: their
    // visits sit in "გაუნაწილებელი", where a courier with a route of their
    // own does not look.
    const paying = new Set(
      subs
        .filter((s) => s.status === "active" || s.status === "paused")
        .map((s) => s.uid),
    );
    const withClients = new Set(
      clients.filter((c) => paying.has(c.uid)).map((c) => c.buildingId),
    );
    const noCourier = buildingList.filter(
      (b) => b.live && !b.courierId && withClients.has(b.id),
    );

    // New clients whose first visit is the next service day (tomorrow, or
    // Monday from a Saturday): 10 starter bags, and a chip to collect where
    // the entrance needs one.
    const nextDay = serviceStartsOn(new Date(now));
    const startingIds = new Set(
      subs
        .filter(
          (s) =>
            s.status === "active" &&
            s.startsOn === nextDay &&
            (s.paidMonths ?? 1) <= 1,
        )
        .map((s) => s.uid),
    );
    const starting = clients.filter((c) => startingIds.has(c.uid));

    return {
      openAfterWindow: windowOver
        ? todayPickups.filter((p) => p.status === "pending").length
        : 0,
      unclosedYesterday: yesterday.filter(
        (p) => p.status === "failed" && p.note === UNCLOSED_NOTE,
      ).length,
      noCourier,
      startingTomorrow: starting.length,
      startingWhen: nextDay === tbilisiDayKey(new Date(now), 1) ? "ხვალ" : "ორშაბათს",
      startingWithChip: starting.filter((c) => c.access?.method === "chip").length,
      smsLow: smsLeft !== null && smsLeft < SMS_LOW,
    };
  }, [now, subs, clients, buildingList, todayPickups, yesterday, smsLeft]);
  const guardCount =
    guard.openAfterWindow +
    guard.unclosedYesterday +
    guard.noCourier.length +
    guard.startingTomorrow +
    (guard.smsLow ? 1 : 0);


  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="მთავარი"
        description={profile ? `მოგესალმებით, ${profile.name}` : undefined}
      />

      {/* 🧭 What to do now, before any numbers.

          Each row is a job, a count and a link to the screen that finishes
          it. When there is nothing, it says so in one sentence instead of
          leaving three zeroes to be interpreted.

          🏷 The heading was added on 2026-09-06. Two bordered rows appeared
          under the greeting with nothing naming them, so an admin read a
          sentence about unpaid clients as an alert rather than as their list
          of work. It is shown only when there IS work: over the one line that
          says there is none, a title repeating the same words is noise. */}
      <div className="mb-6 grid gap-2">
        {todo.toCollect === 0 &&
        todo.requests.length === 0 &&
        !todo.building &&
        failedToday.length === 0 &&
        guardCount === 0 ? (
          <p className="rounded-lg border bg-card px-4 py-4 text-sm text-muted-foreground">
            დღეს გასაკეთებელი არაფერია.
          </p>
        ) : (
          <>
            <h2 className="text-sm font-semibold text-muted-foreground">
              დღეს გასაკეთებელი
            </h2>
            {/* 🏢 First, because it is the only row where somebody already has
                an account and STILL cannot be served. An unpaid client is a
                conversation about money; this is a person the system has no
                way to schedule until an admin creates their building. The
                address itself is on the row: it is what has to be created,
                and reading it should not cost a click. */}
            {todo.requests.length > 0 && (
              <Link
                href="/admin/leads"
                className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-500/5 px-4 py-3.5 transition-colors hover:bg-amber-500/10"
              >
                <span className="min-w-0 text-sm">
                  ახალი მისამართის მოთხოვნა:{" "}
                  <span className="font-medium">{todo.requests[0].address}</span>
                  {todo.requests.length > 1 && (
                    <>
                      {" "}
                      და კიდევ{" "}
                      <span className="font-num font-semibold tabular-nums">
                        {todo.requests.length - 1}
                      </span>
                    </>
                  )}
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  მოთხოვნები
                </span>
              </Link>
            )}
            {todo.toCollect > 0 && (
              <Link
                href="/admin/money"
                className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3.5 transition-colors hover:bg-muted/50"
              >
                <span className="text-sm">
                  <span className="font-num text-lg font-semibold tabular-nums">
                    {todo.toCollect}
                  </span>{" "}
                  კლიენტს გადახდა არ აქვს ჩაწერილი
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  გადახდები
                </span>
              </Link>
            )}
            {todo.building && (
              <Link
                href="/admin/buildings"
                className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3.5 transition-colors hover:bg-muted/50"
              >
                <span className="min-w-0 text-sm">
                  „{todo.building.name}“-ში{" "}
                  <span className="font-num font-semibold tabular-nums">
                    {todo.building.waiting}
                  </span>{" "}
                  მეზობელი ელოდება
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  კორპუსები
                </span>
              </Link>
            )}
            {/* 🚨 Forgotten things first: each costs a client a visit today
                or tomorrow if nobody acts. */}
            {guard.openAfterWindow > 0 && (
              <Link
                href="/staff"
                className="flex items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3.5 text-sm transition-colors hover:bg-red-500/10"
              >
                <span className="min-w-0">
                  12:00 გავიდა, მაგრამ{" "}
                  <span className="font-num font-semibold tabular-nums">
                    {guard.openAfterWindow}
                  </span>{" "}
                  ვიზიტი ჯერ არ დახურულა. დაუკავშირდით კურიერს.
                </span>
                <span className="shrink-0 text-muted-foreground">მარშრუტი</span>
              </Link>
            )}
            {guard.noCourier.length > 0 && (
              <Link
                href="/admin/buildings"
                className="flex items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3.5 text-sm transition-colors hover:bg-red-500/10"
              >
                <span className="min-w-0">
                  „{guard.noCourier[0].name}“ ღიაა, მაგრამ კურიერი არ ჰყავს
                  {guard.noCourier.length > 1 && (
                    <>
                      {" "}
                      (და კიდევ{" "}
                      <span className="font-num font-semibold tabular-nums">
                        {guard.noCourier.length - 1}
                      </span>
                      )
                    </>
                  )}
                  . მიაბით კურიერი.
                </span>
                <span className="shrink-0 text-muted-foreground">კორპუსები</span>
              </Link>
            )}
            {guard.startingTomorrow > 0 && (
              <p className="rounded-lg border border-amber-300 bg-amber-500/5 px-4 py-3.5 text-sm">
                {guard.startingWhen}{" "}
                <span className="font-num font-semibold tabular-nums">
                  {guard.startingTomorrow}
                </span>{" "}
                ახალი აბონენტი იწყებს: კურიერს 10-10 სასტარტო პაკეტი სჭირდება
                {guard.startingWithChip > 0 && (
                  <>
                    , ხოლო{" "}
                    <span className="font-num font-semibold tabular-nums">
                      {guard.startingWithChip}
                    </span>{" "}
                    მათგანთან ჩიპი
                  </>
                )}
                .
              </p>
            )}
            {guard.unclosedYesterday > 0 && (
              <p className="rounded-lg border border-amber-300 bg-amber-500/5 px-4 py-3.5 text-sm">
                {lastDayWasYesterday ? "გუშინ" : "შაბათს"} კურიერმა{" "}
                <span className="font-num font-semibold tabular-nums">
                  {guard.unclosedYesterday}
                </span>{" "}
                ვიზიტი არ მონიშნა. სისტემამ ისინი „ვერ შესრულდა“-დ დახურა:
                გადაამოწმეთ კურიერთან.
              </p>
            )}
            {guard.smsLow && (
              <p className="rounded-lg border border-amber-300 bg-amber-500/5 px-4 py-3.5 text-sm">
                SMS ბალანსი იწურება: დარჩა{" "}
                <span className="font-num font-semibold tabular-nums">
                  {smsLeft}
                </span>{" "}
                SMS. შეავსეთ SMSOffice-ზე, თორემ კლიენტებს შეტყობინებები აღარ
                მიუვათ.
              </p>
            )}
            {failedToday.length > 0 && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3.5 text-sm">
                დღეს{" "}
                <span className="font-num font-semibold tabular-nums">
                  {failedToday.length}
                </span>{" "}
                ვიზიტი ვერ შესრულდა. სია ქვემოთაა.
              </p>
            )}
          </>
        )}
      </div>

      {/* Three across even on a phone. Stacked, these three numbers filled a
          screen and a half before the admin reached a single thing they could
          act on. */}
      <div className="grid grid-cols-3 gap-3">
        <StatTile icon={Building2} label="კორპუსი" value={buildingList.length} />
        <StatTile icon={Users} label="კლიენტი" value={clients.length} />
        <StatTile
          icon={Truck}
          label={`დღეს შესრულდა · ${formatGeorgianDate(new Date())}`}
          value={`${done}/${todayPickups.length}`}
        />
      </div>

      {/* 🈳 What zero means, said out loud.

          Every tile above reads "0" until somebody is actually paying, and a
          screen of zeroes looks broken rather than empty. The developer who
          built this could not tell the difference on his own product; a
          new admin has no chance. One sentence removes the whole question. */}
      {/* ⏰ An empty day is not always "nobody paid": before 08:00 the route
          simply is not built yet, and after it an empty day with visits owed
          means the morning run did not happen (audit A-04). The old sentence
          blamed the clients in both cases and hid the second one. */}
      {todayPickups.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          {clients.length === 0
            ? "ჯერ არცერთი კლიენტი არ დარეგისტრირებულა."
            : restDay
              ? "დღეს კვირაა, დასვენების დღე. ვიზიტები ორშაბათს გაგრძელდება."
              : dueToday === 0
              ? "დღეს ვიზიტი არ არის დაგეგმილი, რადგან არავის აქვს გადახდილი გამოწერა. გადახდის ჩაწერის შემდეგ ვიზიტები ავტომატურად გაჩნდება."
              : beforeRouteBuild
                ? `დღის მარშრუტი 08:00-ზე აეწყობა (${dueToday} ვიზიტი).`
                : `დღეს ${dueToday} ვიზიტი ეკუთვნის კლიენტებს, მაგრამ მარშრუტი ჯერ არ აწყობილა. ის თავისით აეწყობა, როცა კურიერი აპს გახსნის. თუ არ გაჩნდა, დეველოპერს მიწერეთ.`}
        </p>
      )}

      {/* ⚠ Operational alerts: today's failures need attention. */}
      {failedToday.length > 0 && (
        <Card className="mt-6 border-red-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="size-4 text-red-500" />
              დღეს ვერ შესრულდა ({failedToday.length})
            </CardTitle>
            <CardDescription>საჭიროებს ყურადღებას / კონტაქტს.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {failedToday.map((p) => (
              <Link
                key={p.id}
                href={`/admin/users/${p.userId}`}
                className="flex items-center justify-between gap-3 rounded-md border border-red-500/20 bg-red-500/5 px-3 py-2 text-sm transition-colors hover:bg-red-500/10"
              >
                <span className="min-w-0">
                  <span className="font-medium">
                    {userNames[p.userId] ?? "უცნობი"}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    · {p.addressSnapshot || "-"}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-red-600 dark:text-red-400">
                  {p.failReason ? FAIL_REASON_LABEL[p.failReason] : "ვერ შესრულდა"}
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 🗣 Clients' reports about failed visits.

          The answer to one is a person: open the client's page, call, and
          add days or send money back from there. "დახურვა" only takes it off
          this list once that is done; the client is not notified by it.
          Absent entirely when there is nothing to answer. */}
      {reports.length > 0 && (
        <Card className="mt-6 border-red-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MessageSquareWarning className="size-4 text-red-500" />
              კლიენტების შეტყობინებები ({reports.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {reports.map((r) => {
              const visitDay = reportVisitDay(r.pickupId);
              const buildingId = clientBuilding.get(r.userId);
              return (
                <div
                  key={r.id}
                  className="grid min-w-0 gap-2 rounded-md border border-red-500/20 bg-red-500/5 px-3 py-2.5 text-sm"
                >
                  <p className="min-w-0">
                    <Link
                      href={`/admin/users/${r.userId}`}
                      className="font-medium hover:underline"
                    >
                      {userNames[r.userId] ?? "უცნობი"}
                    </Link>
                    <span className="ml-2 text-muted-foreground">
                      {(buildingId && buildingNames[buildingId]) || "-"}
                    </span>
                  </p>
                  <p className="whitespace-pre-line break-words">{r.text}</p>
                  {/* Two dates, told apart by their icons: the failed visit
                      (the red cross the rest of the app uses for one) and
                      the moment the client wrote. */}
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <XCircle className="size-3.5 text-red-500" />
                      {visitDay ? formatGeorgianDayKey(visitDay) : "-"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquareWarning className="size-3.5" />
                      {formatGeorgianDayKey(tbilisiDayKey(r.createdAt))}{" "}
                      {formatTbilisiTime(r.createdAt)}
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/admin/users/${r.userId}`}
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-9")}
                    >
                      აბონენტის გვერდი
                    </Link>
                    <AlertDialog>
                      <AlertDialogTrigger
                        render={
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-9 text-muted-foreground"
                            disabled={closingId === r.id}
                          >
                            {closingId === r.id ? "…" : "დახურვა"}
                          </Button>
                        }
                      />
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>საჩივრის დახურვა</AlertDialogTitle>
                          <AlertDialogDescription>
                            საჩივარი მოგვარებულად მოინიშნება და სიიდან გაქრება.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                          <AlertDialogAction onClick={() => void onCloseReport(r.id)}>
                            დახურვა
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* 🛍 Bag requests: clients who pressed the button and are waiting.
          This is the queue that replaced the automatic low-stock alert below,
          which was driven by a per-pickup countdown that was cancelled.
          A request is an explicit ask, so it is the reliable signal.

          ⚠️ VISIBILITY, not an action, since 2026-09-06. The button here used
          to close a request and text the client that a courier was on the way
          with their packages, pressed by an admin at a desk with nobody
          carrying anything. Handing them over happens at a door, so it moved
          to `/staff`, where the person at that door is standing.

          What is left is the question an admin can actually answer: has one of
          these been sitting too long. A request outlives the day when the
          client has no visits to receive it on (paused, or the paid month ran
          out), and the only cure for that is a phone call. */}
      {bagRequests.length > 0 && (
        <Card className="mt-6 border-amber-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShoppingBag className="size-4 text-amber-500" />
              პაკეტების მოთხოვნა ({bagRequests.length})
            </CardTitle>
            <CardDescription>
              შეკვრას კურიერი აბარებს უახლოეს ვიზიტზე და თვითონვე ნიშნავს
              ჩაბარებულად. თუ მოთხოვნა დიდხანს ჩერდება, კლიენტს ვიზიტი არ აქვს:
              დაურეკეთ ან გააუქმეთ.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {bagRequests.map((r) => (
              /* Wraps rather than clips. With `truncate` the address ran
                 off the card on a phone, and the flat number is the end of
                 it: the one part an admin needs to read. `min-w-0` lets the
                 row shrink inside the card's grid at all. */
              <div
                key={r.id}
                className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-sm"
              >
                <Link
                  href={`/admin/users/${r.userId}`}
                  className="min-w-0 flex-1 basis-full break-words font-medium hover:underline sm:basis-0"
                >
                  {userNames[r.userId] ?? "უცნობი"}
                  <span className="ml-2 font-normal text-muted-foreground">
                    {r.addressSnapshot || "-"}
                  </span>
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {waitingLabel(r.createdAt)}
                </span>
                {/* Quiet on purpose. It voids a request rather than completing
                    one, so it must never look like the way to finish the job:
                    an admin reaching for it out of habit would delete the only
                    thing telling the courier to carry packages tomorrow. */}
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0 text-muted-foreground"
                  onClick={() => setBagTarget(r)}
                >
                  გაუქმება
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 📦 Who handed out which packages.

          Re-ordering is paid (see `@/lib/bagRequests`), so "how many, to
          whom, from whom" has to be answerable without asking the couriers
          to remember. Read-only: the act itself
          happens at the door, on `/staff`. Requests closed before
          `fulfilledBy` existed show "-" for the courier rather than a guess. */}
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <PackageCheck className="size-4 text-muted-foreground" />
            გაცემული პაკეტები
          </CardTitle>
          <CardDescription className="tabular-nums">
            ბოლო {HANDED_OUT_DAYS} დღე: {handedOut.length} შეკვრა
          </CardDescription>
        </CardHeader>
        {handedOut.length > 0 && (
          <CardContent className="grid gap-2">
            {handedOut.map((r) => (
              <div
                key={r.id}
                className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-md border px-3 py-2 text-sm"
              >
                <Link
                  href={`/admin/users/${r.userId}`}
                  className="min-w-0 max-w-full truncate font-medium hover:underline"
                >
                  {userNames[r.userId] ?? "უცნობი"}
                  <span className="ml-2 font-normal text-muted-foreground">
                    {buildingNames[r.buildingId] ?? "-"}
                  </span>
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {(r.fulfilledBy && userNames[r.fulfilledBy]) || "-"}
                  {r.fulfilledAt && (
                    <>
                      {" · "}
                      {formatGeorgianDayKey(tbilisiDayKey(r.fulfilledAt))}{" "}
                      {formatTbilisiTime(r.fulfilledAt)}
                    </>
                  )}
                </span>
              </div>
            ))}
          </CardContent>
        )}
      </Card>

      {/* ⚠️ A "low bag stock" list used to sit here and it has been deleted.
          It ranked clients by a balance that stopped being maintained when the
          exact bag counting was cancelled on 2026-07-19: nothing
          decrements it, so it only ever showed the number an admin last typed,
          and for everyone else it read "დარჩა 0 პაკეტი" forever. An alert that
          is wrong every morning trains the admin to ignore alerts.

          The request queue above replaces it and is a real signal: a client
          pressed a button because they are running out. */}

      {/* ⏰ A "rebuild the day" button stood here and was deleted on
          2026-09-06. It was the third way to do one job: the schedule builds
          the day at 08:00, and a courier opening `/staff` runs the same thing
          as a safety net. The button added nothing except the belief that
          somebody has to press it every morning.

          It was also unexplainable. The developer who built it could not make
          an admin understand it in three attempts, and its own success
          message read "დღე უკვე აწყობილია: 1 ვიზიტი ადგილზეა", which is a
          sentence about the internals of a queue. When three explanations fail
          it is the button that is wrong, not the reader.

          If a morning run ever fails, `/staff` repairs it by being opened, and
          `POST /api/pickups/generate` is still there for a developer. */}

      <AlertDialog
        open={bagTarget !== null}
        onOpenChange={(open) => {
          if (!open) setBagTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>გავაუქმოთ მოთხოვნა?</AlertDialogTitle>
            <AlertDialogDescription>
              {bagTarget && (
                <>
                  „{userNames[bagTarget.userId] ?? "კლიენტი"}“-ის მოთხოვნა
                  წაიშლება და კურიერს აღარ გამოუჩნდება. კლიენტს შეტყობინება
                  არ ეგზავნება და უკან აღდგენა შეუძლებელია. გამოიყენეთ მაშინ,
                  როცა ჩაბარება ვერ მოხერხდება: მაგალითად, კლიენტი პაუზაზეა და
                  ვიზიტები შეჩერებული აქვს.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>არა</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (bagTarget) void onCancelBags(bagTarget.id);
              }}
            >
              წაშლა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
