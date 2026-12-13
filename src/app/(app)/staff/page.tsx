"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  KeyRound,
  Navigation,
  Nfc,
  Package,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { OfflineNotice } from "@/components/app-shell/OfflineNotice";
import { useAuth } from "@/context/AuthContext";
import {
  subscribeDayPickups,
  tbilisiDayAnchor,
  ensureTodayPickups,
  fetchTomorrowOutlook,
  fetchDayAccess,
  markPickupDone,
  markPickupFailed,
  reopenPickup,
  FAIL_REASON_LABEL,
  type DayAccess,
  type PickupWithId,
} from "@/lib/pickups";
import { ACCESS_COPY, type CourierAccess } from "@/lib/access";
import { subscribeBuildings, type BuildingWithId } from "@/lib/buildings";
import {
  fulfilBagRequest,
  subscribeOpenBagRequests,
  type BagRequestWithId,
} from "@/lib/bagRequests";
import { walkingRouteUrl } from "@/lib/routing";
import { orderByDistrictAndStreet, DISTRICT_LABEL } from "@/lib/districts";
import {
  formatGeorgianDate,
  formatGeorgianDayKey,
  formatGeorgianWeekday,
  formatTbilisiTime,
  tbilisiDayKey,
  tbilisiMidnightISO,
} from "@/lib/date";
import { isServiceDay } from "@/lib/billing";
import type { DayOutlook, PickupFailReason } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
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

export default function StaffPage() {
  return (
    <AuthGate allow={["courier", "admin"]}>
      <Staff />
    </AuthGate>
  );
}

/**
 * The accordion override sentinel: "the courier explicitly closed the open
 * stop, show nothing." Distinct from `null` (no request has been made, follow
 * the current stop) — a plain string rather than a control character, so it
 * survives every tool this file passes through the way any other identifier
 * does. Never collides with a real building id, which Firestore generates
 * from a fixed alphabet this string is not drawn from.
 */
const STOP_COLLAPSED = "__stop_collapsed__";

function dayLabel(offset: number, day: Date): string {
  if (offset === 0) return "დღეს";
  if (offset === -1) return "გუშინ";
  return formatGeorgianDate(day);
}

/**
 * What the courier actually needs to read: the entrance and the flat, without
 * the street.
 *
 * `addressSnapshot` stores the full address on purpose, so a visit's history
 * survives a later profile edit. But on this screen the street is already the
 * group heading, so repeating it on all twelve rows of a building buries the
 * only part that differs between them. On a phone it was worse than clutter:
 * the long prefix pushed the flat number off the right edge, so the one thing
 * the courier is looking for was the one thing clipped.
 */
function unitOf(snapshot: string, buildingAddress?: string): string {
  const full = (snapshot ?? "").trim();
  if (!full) return "-";
  const street = buildingAddress?.trim();
  if (street && full.startsWith(street)) {
    const rest = full.slice(street.length).replace(/^[\s,·]+/, "");
    if (rest) return rest;
  }
  // No match (a legacy doc, or an address typed by hand). Keep the whole thing
  // rather than guess at a comma and risk hiding the flat number.
  return full;
}

function Staff() {
  const { profile } = useAuth();
  /**
   * 👁️ An admin opening this screen is visiting, not working it. The visits
   * are still someone's route to walk in person; an admin closing them from
   * a desk would be exactly the fiction №1 already fixed for package delivery,
   * reintroduced for every other action on the page. Couriers keep full
   * control; admins see precisely what a courier sees, with every button that
   * changes something turned off rather than hidden, so the screen still
   * reads the same to both.
   */
  const isReadOnly = profile?.role === "admin";

  const [dayOffset, setDayOffset] = useState(0);
  // The Tbilisi day, held at its noon so the UTC-keyed visit query, the date
  // and the weekday in the header all name the same day at every hour. See
  // `tbilisiDayAnchor`.
  const day = useMemo(() => tbilisiDayAnchor(new Date(), dayOffset), [dayOffset]);
  const isToday = dayOffset === 0;

  const [pickups, setPickups] = useState<PickupWithId[]>([]);
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [loading, setLoading] = useState(true);
  /** The queue came off disk: no signal, and completions are being queued. */
  const [fromCache, setFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  /** The visit being put back to pending, see `onReopen`. */
  const [reopeningId, setReopeningId] = useState<string | null>(null);

  /**
   * Accordion state: which stop, if any, has been asked open BY HAND. `null`
   * means "no request, follow the current stop" — the ordinary state for
   * almost the whole day.
   *
   * 🪗 33 flats across six buildings, all expanded on one screen, was the
   * exact complaint: a courier scrolling PAST five finished buildings to find
   * the one they are standing at. Only one building is ever open now, and it
   * defaults to the first one that still has work in it (`defaultOpenId`
   * below). Tapping a header can override that default for a look ahead or a
   * review, but the override does not outlive the stop it names: see the
   * reset below, triggered the moment the default itself moves on.
   */
  const [openOverride, setOpenOverride] = useState<string | null>(null);

  // Problem-reporting panel state (one open at a time).
  const [problemId, setProblemId] = useState<string | null>(null);
  const [savingProblem, setSavingProblem] = useState(false);
  /**
   * Free text for the third reason. `null` means the field is not open, which
   * is the same "null is closed" shape `problemId` above uses.
   */
  const [otherNote, setOtherNote] = useState<string | null>(null);

  /**
   * 📦 Open package requests, so the roll can be handed over at the door.
   *
   * Until 2026-09-06 an admin closed these from a desk and the client was
   * texted that a courier was on the way with them, which nobody was. The act
   * belongs to whoever is standing at the flat, so it is here.
   *
   * Errors are swallowed like the buildings fetch above: the day's route is
   * this screen's job and must render without them. The same query already
   * runs on `/admin`, so a broken index would be visible there first.
   */
  const [bagRequests, setBagRequests] = useState<BagRequestWithId[]>([]);
  const [bagBusyId, setBagBusyId] = useState<string | null>(null);
  useEffect(() => subscribeOpenBagRequests(setBagRequests, () => {}), []);

  /**
   * Live, not a one-shot fetch, and that is the whole of the 2026-09-06 fix.
   *
   * 🏚 The day's visits arrive through a listener and the buildings used to
   * arrive through a single `getBuildings()` on mount, so the two halves of
   * every stop aged at different speeds. A courier keeps this screen open all
   * morning: a building added or renamed after they opened it stayed unknown
   * for the rest of the shift, and the heading fell back to printing the raw
   * Firestore id at them. Seen for real, with `O8MgyGM1a2iLM3e7n7SY` where a
   * street should have been.
   *
   * `subscribeBuildings` already existed for the admin list, so this is one
   * word and the staleness is gone.
   */
  useEffect(() => subscribeBuildings(setBuildings, () => {}), []);

  /** 🚚 Tomorrow's route as it stands, for the empty-day card. */
  const [outlook, setOutlook] = useState<DayOutlook | null>(null);

  // ⏰ Safety net for the 08:00 schedule. Starting the shift makes sure today
  // exists, so a missed cron run costs a second of latency instead of an empty
  // screen at seven in the evening. Silent and idempotent (see the lib), and
  // only for today: navigating back through history must not rewrite it.
  //
  // 🔁 And again whenever the courier comes BACK to the app, not only when it
  // first opens. A phone keeps this tab alive for days; checked once, at 13:39,
  // it went on showing an empty day after a visit was owed (the user's test,
  // 2026-10-24). Throttled, so flicking between apps costs nothing.
  useEffect(() => {
    if (!isToday) return;
    let active = true;
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - last < 2 * 60_000) return;
      last = Date.now();
      void ensureTodayPickups();
      void fetchTomorrowOutlook().then((o) => {
        if (active) setOutlook(o);
      });
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [isToday]);


  const buildingNames = useMemo(
    () => Object.fromEntries(buildings.map((b) => [b.id, b.name])),
    [buildings],
  );

  useEffect(() => {
    setLoading(true);
    const unsubscribe = subscribeDayPickups(
      day,
      (list, cached) => {
        setPickups(list);
        setFromCache(cached);
        setLoading(false);
      },
      (e) => {
        setError(e.message);
        setLoading(false);
      },
    );
    return () => unsubscribe();
  }, [day]);

  /**
   * 🔑 How to get into each entrance on this day's route, keyed by visit.
   *
   * From `/api/staff/access` because a courier may not read client profiles,
   * and kept with the day it belongs to so a stale answer is never shown
   * against another day. Asked again when the visits change (the 08:00 run
   * or the safety net adding today) and when the courier comes back to the
   * app, in case a client corrected a code meanwhile.
   */
  const dayKey = day.toISOString().slice(0, 10);
  const [accessSeen, setAccessSeen] = useState<{ day: string; data: DayAccess | null } | null>(null);
  const visitCount = pickups.length;
  // A courier may read entrance codes for today only (`mayReadDayAccess`);
  // asking for another day just earned a 403 in the console.
  const mayAskAccess = isToday || isReadOnly;
  useEffect(() => {
    if (!mayAskAccess) return;
    let active = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      void fetchDayAccess(dayKey).then((data) => {
        if (active) setAccessSeen({ day: dayKey, data });
      });
    };
    load();
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", load);
    };
  }, [dayKey, visitCount, mayAskAccess]);
  /** `undefined` until known; `null` when the client has not said. */
  const accessFor = (pickupId: string): CourierAccess | null | undefined =>
    accessSeen?.day === dayKey && accessSeen.data
      ? (accessSeen.data[pickupId] ?? null)
      : undefined;

  // Group by building, then walk them district by district and up the street.
  //
  // 🚶 This was a nearest-neighbour chain over coordinates until 2026-09-05,
  // with a walked-distance estimate on every stop. The map that produced those
  // coordinates is gone. What replaced it is what a person would have said out
  // loud: do Vake, then Saburtalo, and go up the street. A courier walking the
  // same doorways every morning knew the order by the end of week one anyway.
  const route = useMemo(() => {
    const byBuilding = new Map<string, PickupWithId[]>();
    for (const p of pickups) {
      const arr = byBuilding.get(p.buildingId) ?? [];
      arr.push(p);
      byBuilding.set(p.buildingId, arr);
    }

    const buildingOf = (id: string) => buildings.find((b) => b.id === id) ?? null;
    const orderedIds = orderByDistrictAndStreet(
      [...byBuilding.keys()],
      buildingOf,
    );

    return orderedIds.map((buildingId) => ({
      buildingId,
      items: byBuilding.get(buildingId)!,
      building: buildingOf(buildingId),
    }));
  }, [pickups, buildings]);

  /**
   * 🚚 Whose stops are on screen. Three answers, and the middle one is the
   * reason this is a VIEW and never a permission.
   *
   *   mine          the buildings an admin has given this courier.
   *   unassigned    the buildings nobody has been given yet.
   *   all           the whole city, which is what this screen used to be.
   *
   * Nothing here restricts what a courier may close. Two of them are on the
   * road and one gets stuck in traffic; the other must be able to look at the
   * whole day and take a door without an admin unlocking it first. The filter
   * answers "what am I meant to be walking", not "what am I allowed to touch".
   *
   * `unassigned` exists because on the day this shipped EVERY building was
   * unassigned. A filter that silently dropped those would have shown an empty
   * route to a courier with thirty flats waiting, so unassigned work is a tab
   * with a count on it rather than a gap somebody has to notice.
   */
  type Scope = "mine" | "unassigned" | "all";
  // `null` until the courier taps a tab by hand. A manual choice always wins;
  // otherwise admins and couriers whose "mine" list is empty while other visits
  // exist that day default to "all" so neither lands on an empty route or
  // misses the package banner.
  const [chosenScope, setChosenScope] = useState<Scope | null>(null);

  /** How many stops each tab would show, so no tab hides work in silence. */
  const scopeCounts = useMemo(() => {
    let mine = 0;
    let unassigned = 0;
    for (const st of route) {
      if (!st.building?.courierId) unassigned++;
      else if (st.building.courierId === profile?.uid) mine++;
    }
    return { mine, unassigned, all: route.length };
  }, [route, profile?.uid]);

  const scope: Scope =
    chosenScope ??
    (isReadOnly || (scopeCounts.mine === 0 && scopeCounts.all > 0)
      ? "all"
      : "mine");

  const visibleRoute = useMemo(() => {
    if (scope === "all") return route;
    return route.filter((st) =>
      scope === "unassigned"
        ? !st.building?.courierId
        : st.building?.courierId === profile?.uid,
    );
  }, [route, scope, profile?.uid]);

  /** The visits on screen, flattened: every count below is about these only. */
  const visible = useMemo(
    () => visibleRoute.flatMap((st) => st.items),
    [visibleRoute],
  );

  /**
   * Only what is still ahead. Once a stop is closed the courier is standing at
   * it, so it does not belong in what is left of the day.
   */
  const remainingStops = useMemo(
    () => visibleRoute.filter((st) => st.items.some((i) => i.status === "pending")),
    [visibleRoute],
  );

  /**
   * The stop the courier is actually working: the first one, in walking
   * order, that still has a pending flat. `null` once the day is finished, or
   * on a past date, which has nothing left to be "current" about.
   */
  const defaultOpenId = useMemo(() => {
    if (!isToday) return null;
    return (
      visibleRoute.find((r) => r.items.some((i) => i.status === "pending"))
        ?.buildingId ?? null
    );
  }, [visibleRoute, isToday]);

  // Whenever the current stop CHANGES - the previous one ran out of pending
  // flats and the walk moved on - any manual choice is spent. Without this, a
  // courier who peeked at a finished building three stops back would find the
  // app still showing them that building after they had walked on and closed
  // out the next one for real.
  //
  // Reset DURING render, not in an effect: this is React's own pattern for
  // "some derived value changed, so clear a piece of state" (see "you might
  // not need an effect"), and it avoids the extra render an effect would cost
  // — the override is already gone by the time this pass paints.
  const [seenDefaultOpenId, setSeenDefaultOpenId] = useState(defaultOpenId);
  if (defaultOpenId !== seenDefaultOpenId) {
    setSeenDefaultOpenId(defaultOpenId);
    setOpenOverride(null);
  }

  /** Which single stop is open right now: a manual choice, or the default. */
  const focusedId =
    openOverride === null
      ? defaultOpenId
      : openOverride === STOP_COLLAPSED
        ? null
        : openOverride;

  /** Tap a stop's header: bring it into focus, or close it if it already is. */
  function toggleFocus(buildingId: string) {
    setOpenOverride(focusedId === buildingId ? STOP_COLLAPSED : buildingId);
  }

  /**
   * Which of today's flats also get a roll of packages, keyed by client.
   *
   * Restricted to people who are actually on the route. A request from
   * somebody with no visit today (paused, or the paid month ran out) cannot be
   * delivered on foot, so counting it here would have the courier leave home
   * carrying a package for a door they are not walking to. Those stay on the
   * admin's card, which is where somebody can ring them.
   */
  const bagByUser = useMemo(() => {
    const onRoute = new Set(visible.map((p) => p.userId));
    return new Map(
      bagRequests
        .filter((r) => onRoute.has(r.userId))
        .map((r) => [r.userId, r.id] as [string, string]),
    );
  }, [bagRequests, visible]);
  /** 🆕 New clients on today's route still owed their 10 starter bags. */
  const starterCount = visible.filter(
    (p) => p.firstVisit && p.status === "pending",
  ).length;

  // Counted over what is ON SCREEN, not over the city. A courier reading
  // "დარჩენილი: 30" above a list of twelve flats would be reading somebody
  // else's day as their own.
  const pending = visible.filter((p) => p.status === "pending").length;
  const done = visible.filter((p) => p.status === "done").length;
  const failed = visible.filter((p) => p.status === "failed").length;

  /**
   * Close a visit. One tap now: photo proof was killed on 2026-07-30, so the
   * courier no longer has to open a camera, frame a door and wait on an
   * upload at every single stop.
   */
  async function onComplete(pickup: PickupWithId) {
    setUploadingId(pickup.id);
    setError(null);
    try {
      await markPickupDone(pickup);
      if (problemId === pickup.id) closeProblem();
      toast.success("ვიზიტი შესრულდა. აბონენტი უკვე ხედავს.");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "შენახვა ვერ მოხერხდა. სცადეთ თავიდან.",
      );
    } finally {
      setUploadingId(null);
    }
  }

  /**
   * ↩️ Put a visit closed by mistake back on the list (see `reopenPickup`).
   *
   * No success toast: the row itself changes back under the courier's thumb,
   * which says it better than a banner would.
   */
  async function onReopen(pickup: PickupWithId) {
    setReopeningId(pickup.id);
    setError(null);
    try {
      await reopenPickup(pickup);
    } catch {
      toast.error("შენახვა ვერ მოხერხდა. სცადეთ თავიდან.");
    } finally {
      setReopeningId(null);
    }
  }

  /**
   * Hand the roll of packages over, and let the client know it happened.
   *
   * ⚠️ NOT offline-tolerant, unlike the two buttons around it. A visit is
   * closed with a Firestore write, which the SDK keeps on disk and sends when
   * signal returns; this one is an HTTP call to a route that spends the SMS
   * balance, and it either lands now or not at all. So the failure is said out
   * loud instead of being queued behind the courier's back: the request stays
   * open, appears again tomorrow, and can be closed from anywhere with signal.
   */
  async function onHandOverBags(requestId: string) {
    setBagBusyId(requestId);
    try {
      await fulfilBagRequest(requestId);
      toast.success("პაკეტები ჩაბარებულია. აბონენტს შეტყობინება გაეგზავნა.");
    } catch {
      toast.error(
        typeof navigator !== "undefined" && !navigator.onLine
          ? "კავშირი არ არის. პაკეტები კავშირის აღდგენის შემდეგ მონიშნეთ."
          : "ვერ შესრულდა. სცადეთ თავიდან.",
      );
    } finally {
      setBagBusyId(null);
    }
  }

  function openProblem(id: string) {
    setProblemId(id);
    setOtherNote(null);
  }

  function closeProblem() {
    setProblemId(null);
    setOtherNote(null);
  }

  async function submitProblem(
    pickup: PickupWithId,
    why: PickupFailReason,
    note = "",
  ) {
    setSavingProblem(true);
    setError(null);
    try {
      await markPickupFailed(pickup, why, note);
      setProblemId(null);
      setOtherNote(null);
      toast("პრობლემა დაფიქსირდა. აბონენტი მიზეზს უკვე ხედავს.");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "შენახვა ვერ მოხერხდა. სცადეთ თავიდან.",
      );
    } finally {
      setSavingProblem(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-lg p-4 md:p-8">
      {/* 🧭 Title, date and the day switcher on ONE row.
          The switcher was a full-width card of its own, the size of a stop,
          for a control a courier touches once a week to look back. The user
          (2026-10-24) found the screen "ბავშური": everything was a big
          rounded box, so nothing was more important than anything else. */}
      <div className="mb-5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl tracking-tight">დღის განრიგი</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {dayLabel(dayOffset, day)}
            {isToday && <> · {formatGeorgianDate(day)}</>}
            {", "}
            {formatGeorgianWeekday(day, { utc: true })}
            {!isToday && (
              <button
                onClick={() => setDayOffset(0)}
                className="ml-2 text-foreground underline underline-offset-2"
              >
                დღეს
              </button>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center rounded-lg border bg-card">
          <Button
            variant="ghost"
            aria-label="წინა დღე"
            className="size-11 rounded-r-none"
            onClick={() => setDayOffset((o) => o - 1)}
          >
            <ChevronLeft />
          </Button>
          <span className="h-6 w-px bg-border" />
          <Button
            variant="ghost"
            aria-label="შემდეგი დღე"
            className="size-11 rounded-l-none"
            disabled={isToday}
            onClick={() => setDayOffset((o) => Math.min(0, o + 1))}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>

      {/* 📴 Stairwells, basements, lift shafts. The courier keeps working:
          Firestore holds the queue on disk and stores each completion until
          signal returns. What they must not think is that a colleague can
          already see it, or that a visit added in the last hour is here. */}
      {fromCache && !loading && (
        <OfflineNotice className="mt-3 rounded-lg border border-border px-3 py-2.5">
          კავშირი არ არის. სია ბოლო ცნობილი მდგომარეობითაა. მონიშვნა
          იმუშავებს და კავშირის აღდგენისთანავე თვითონ გაიგზავნება.
        </OfflineNotice>
      )}

      {/* 🚚 Whose day is on screen.

          Everything below obeys this: the counts in the heading, the package
          tally, the progress bar and the list. A courier who reads "დარჩენილი:
          30" over their own twelve flats is reading the city as their round.

          Three buttons and not a dropdown, because the COUNTS are half the
          point. "გაუნაწილებელი: 3" has to be legible without opening anything,
          or unassigned work becomes work nobody knows about. */}
      {/* A segmented control, not three black-and-white buttons: the active
          tab is lifted, the rest are recessed, and a count with work in it
          that nobody has taken stays amber in every state. */}
      <div className="mb-4 flex gap-1 rounded-xl bg-muted p-1">
        {(
          [
            ["mine", "ჩემი მარშრუტი", scopeCounts.mine],
            ["unassigned", "გაუნაწილებელი", scopeCounts.unassigned],
            ["all", "ყველა", scopeCounts.all],
          ] as const
        ).map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            onClick={() => setChosenScope(value)}
            aria-pressed={scope === value}
            className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1 text-xs font-medium transition-colors ${
              scope === value
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {/* 11px on a phone: at 12px "გაუნაწილებელი" lost its ending in a
                third of a 375px screen (audit S-02). */}
            <span className="max-w-full truncate text-[11px] sm:text-xs">{label}</span>
            <span
              className={`rounded-md px-1.5 font-num text-[11px] leading-5 tabular-nums ${
                value === "unassigned" && count > 0
                  ? "bg-amber-500/15 text-amber-700"
                  : scope === value
                    ? "bg-muted"
                    : "bg-background/60"
              }`}
            >
              {count}
            </span>
          </button>
        ))}
      </div>

      {/* 🚨 Doors nobody is assigned to, said on the courier's OWN route.
          A building opened without a courier lands in "გაუნაწილებელი", and a
          courier who has buildings of their own never looks there: the amber
          count on the tab was the only sign, and it is small. */}
      {isToday && scope === "mine" && scopeCounts.unassigned > 0 && (
        <button
          type="button"
          onClick={() => setChosenScope("unassigned")}
          className="mb-4 flex w-full items-center gap-3 rounded-xl border border-amber-400 bg-amber-500/10 px-3 py-2.5 text-left text-sm text-amber-900 dark:text-amber-200"
        >
          <span className="min-w-0 flex-1">
            <span className="font-num font-semibold tabular-nums">
              {scopeCounts.unassigned}
            </span>{" "}
            კორპუსი არცერთ კურიერზე არ არის მიბმული. ნახეთ „გაუნაწილებელი“.
          </span>
        </button>
      )}

      {/* 📦 What to carry, said before the walk rather than at the first door.

          A courier who learns about the packages when they are already in the
          stairwell has left them at home. The count is the whole message, so
          it sits above the day and disappears entirely on days with none. */}
      {/* 📊 The day in three numbers, and how far through it.
          These were one grey sentence under the title ("დარჩენილი: 20 ·
          შესრულებული: 7 · ვერ შესრულდა: 5") and a separate bar further down:
          the figures a courier checks all morning, set as small print. */}
      {visible.length > 0 && (
        <div className="mb-4 overflow-hidden rounded-xl border bg-card">
          <div className="grid grid-cols-3 divide-x">
            {(
              [
                ["დარჩა", pending, "bg-foreground"],
                ["შესრულდა", done, "bg-emerald-500"],
                ["ვერ შესრულდა", failed, "bg-red-500"],
              ] as const
            ).map(([label, value, dot]) => (
              <div key={label} className="px-3 py-2.5">
                <p className="font-num text-2xl font-semibold leading-none tabular-nums">
                  {value}
                </p>
                <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-tight text-muted-foreground">
                  <span className={`mt-1 size-1.5 shrink-0 rounded-full ${dot}`} />
                  {label}
                </p>
              </div>
            ))}
          </div>
          <div className="h-1 bg-muted">
            <div
              className="h-full bg-emerald-500 transition-all duration-500"
              style={{
                width: `${Math.round(((done + failed) / visible.length) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* 📦 What to carry, said before the walk rather than at the first door.

          A courier who learns about the packages when they are already in the
          stairwell has left them at home. The count is the whole message, so
          it sits above the day and disappears entirely on days with none. */}
      {isToday && bagByUser.size + starterCount > 0 && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-amber-700">
            <Package className="size-4" />
          </span>
          <p className="min-w-0 flex-1 text-sm">
            <span className="block font-medium">დღეს დასარიგებელი პაკეტები</span>
            <span className="text-xs text-muted-foreground">
              წაიღეთ გასვლამდე
              {starterCount > 0 && (
                <> · ახალი აბონენტი: {starterCount} (10-10 პაკეტი)</>
              )}
            </span>
          </p>
          <span className="font-num text-xl font-semibold tabular-nums">
            {bagByUser.size + starterCount}
          </span>
        </div>
      )}

      {!isToday && (
        <p className="mb-4 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          წარსული თარიღი: მხოლოდ ნახვის რეჟიმი.
        </p>
      )}

      {/* 👁️ An admin sees exactly this screen, with every button that
          changes something turned off. Silent disabling would read as a bug
          the first time somebody's tap does nothing; this says why. */}
      {isReadOnly && (
        <p className="mb-4 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          ადმინის ანგარიშით: მხოლოდ ნახვის რეჟიმი. ვიზიტებს კურიერი ხურავს.
        </p>
      )}

      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}

      {loading ? (
        <div className="grid gap-4">
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="h-36 w-full rounded-2xl" />
        </div>
      ) : visible.length === 0 && pickups.length === 0 && isToday ? (
        <EmptyDay
          dayKey={dayKey}
          outlook={outlook}
          bagCount={bagRequests.length}
          me={profile?.uid}
        />
      ) : visible.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {/* Two different emptinesses, and telling them apart is the whole
                job of this card. "Nothing scheduled" is a normal morning;
                "nothing in THIS tab" is a courier one tap away from a day's
                work, and must never be dressed up as the first. */}
            {pickups.length > 0
              ? scope === "mine"
                ? "თქვენზე კორპუსი მიბმული არ არის. იხილეთ „გაუნაწილებელი“ ან „ყველა“."
                : scope === "unassigned"
                  ? "გაუნაწილებელი კორპუსი არ არის: ყველა კურიერზეა მიბმული."
                  : "ვიზიტები არ იძებნება."
              : "ამ დღეს ჩანაწერები არ იძებნება."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {/* 🗺 The "whole route on Google Maps" link stood here and was
              deleted on 2026-09-07. Ten waypoints crammed into one link was
              never a route a person reads; a courier already knows which
              building is next from the list below, and now only ever needs
              directions to ONE address at a time - the navigation icon beside
              that stop's name, further down. */}
          <p className="-mb-1 px-1 text-xs font-medium text-muted-foreground tabular-nums">
            {remainingStops.length > 0
              ? `დარჩა ${remainingStops.length} გაჩერება`
              : "მარშრუტი დასრულებულია"}
          </p>
          {visibleRoute.map(({ buildingId, items, building }, index) => {
            const stopAddress = building?.address || building?.name || "";
            const allDone = items.every((p) => p.status !== "pending");
            // 📦 A finished stop still owing packages stays open. Collapsing
            // it would hide the only button that closes the request, and the
            // courier is standing at that door right now.
            const owesBags =
              isToday && items.some((p) => bagByUser.has(p.userId));
            const owesStarter =
              isToday && items.some((p) => p.firstVisit && p.status === "pending");
            /**
             * 🪗 One stop open at a time. `focusedId` is the one the courier
             * is meant to be looking at right now (see the memo above); every
             * other stop collapses to its header, EXCEPT one that still owes
             * a package handover, which cannot fold away while there is
             * something left to hand over.
             */
            const collapsed = buildingId !== focusedId && !owesBags;
            const settled = items.filter((i) => i.status !== "pending").length;
            return (
              <section
                key={buildingId}
                className={`overflow-hidden rounded-xl border bg-card ${
                  allDone && !owesBags ? "opacity-70" : ""
                }`}
              >
                {/* Stop header: which building, how far, how much is left.
                    The whole thing is one button - tap the street, the count,
                    or the chevron and the accordion opens or closes this stop.
                    Only the navigation icon on the right is its own control,
                    with its own tap target, so aiming for directions never
                    accidentally folds the list instead. */}
                <div className="flex items-center gap-2 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleFocus(buildingId)}
                    aria-expanded={!collapsed}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span
                      className={`grid size-9 shrink-0 place-items-center rounded-lg font-num text-sm font-semibold tabular-nums ${
                        allDone
                          ? "bg-emerald-500/15 text-emerald-600"
                          : "bg-foreground text-background"
                      }`}
                    >
                      {allDone ? <CheckCircle2 className="size-4" /> : index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      {/* The street, at reading size. It was `font-medium` at
                          14px, the same weight as the counter under it, on a
                          screen used outdoors at arm's length while walking. */}
                      {/* 📱 Wraps, never truncates: "ჭავჭავაძის 37, კორპ. A"
                          and "… კორპ. B" were cut to the same "ჭავჭავაძის 37,
                          კორ…" on a phone, and the block letter IS the
                          address (audit S-02). */}
                      <span className="block text-lg font-semibold leading-tight wrap-break-word">
                        {/* Never the raw id. A document key tells a courier
                            standing on a street precisely nothing, and the
                            flats below keep their full address when the
                            building cannot be resolved (see `unitOf`), so the
                            round is still walkable without it. */}
                        {buildingNames[buildingId] ?? "უცნობი კორპუსი"}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-num tabular-nums">
                          {settled}/{items.length}
                        </span>
                        {building?.district && (
                          <span>{DISTRICT_LABEL[building.district]}</span>
                        )}
                        {/* 🚚 Whose stop this is, said on the row itself so the
                            "ყველა" tab is a readable day rather than the
                            undifferentiated city list this screen used to be.
                            Unassigned is called out for everyone; "სხვისი" only
                            makes sense to a courier, since every stop is
                            somebody else's to the admin reading over them. */}
                        {!building?.courierId ? (
                          <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-amber-700">
                            გაუნაწილებელი
                          </span>
                        ) : (
                          !isReadOnly &&
                          building.courierId !== profile?.uid && (
                            <span className="rounded-md bg-muted px-1.5 py-0.5">
                              სხვისი
                            </span>
                          )
                        )}
                        {/* Which stop the packages belong to, so the count at
                            the top of the screen has an address. */}
                        {(owesBags || owesStarter) && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-amber-700">
                            <Package className="size-3" />
                            პაკეტები
                          </span>
                        )}
                      </span>
                    </span>
                    <ChevronDown
                      className={`size-4 shrink-0 text-muted-foreground transition-transform ${
                        collapsed ? "" : "rotate-180"
                      }`}
                    />
                  </button>
                  {/* Only while there is still a door to find. Once a stop is
                      fully done, navigating to it again answers no question a
                      courier is asking. */}
                  {!allDone && stopAddress && (
                    <a
                      // 🚶 Walking, explicitly. Without the mode Google plans
                      // by car, and Vake's one-way streets then send someone
                      // on foot around a block they could walk across.
                      href={walkingRouteUrl([stopAddress]) ?? undefined}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="ნავიგაცია კორპუსამდე"
                      onClick={(e) => e.stopPropagation()}
                      className="grid size-11 shrink-0 place-items-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Navigation className="size-4" />
                    </a>
                  )}
                </div>

                {!collapsed && (
                  <ul className="divide-y border-t">
                    {items.map((p) => {
                      const unit = unitOf(p.addressSnapshot, building?.address);
                      const busy = uploadingId === p.id;

                      /* 📦 One deliberate tap, on the row of the flat it
                         belongs to, and only on rows that asked for packages.

                         Not folded into "აღებულია": a visit is closed at every
                         door and packages are handed over at perhaps one, so
                         one button doing both would report a handover that did
                         not happen on all the others. That false report is the
                         entire bug this replaces.

                         It survives a completed visit on purpose. The tap
                         order at a door is nobody's business but the courier's,
                         and closing the visit first must not take the packages
                         button away with it. */
                      const bagRequestId = isToday
                        ? bagByUser.get(p.userId) ?? null
                        : null;
                      const bagButton = bagRequestId && (
                        <AlertDialog>
                          <AlertDialogTrigger
                            render={
                              <Button
                                variant="outline"
                                className="mt-2 h-12 w-full gap-2 border-amber-500/50 text-base text-amber-800 hover:bg-amber-500/10 dark:text-amber-300"
                                disabled={
                                  bagBusyId === bagRequestId || isReadOnly
                                }
                              >
                                <Package className="size-4" />
                                {bagBusyId === bagRequestId
                                  ? "…"
                                  : "პაკეტები ჩავაბარე"}
                              </Button>
                            }
                          />
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                პაკეტების გადაცემა
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                მოვნიშნოთ, რომ პაკეტები გადაეცა? კლიენტს SMS
                                მიუვა.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => onHandOverBags(bagRequestId)}
                              >
                                დადასტურება
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      );

                      /* A settled visit is a receipt: the flat and the time it
                         happened, nothing to act on. Kept small so the stops
                         that still need walking to stay the loudest thing. */
                      if (p.status === "done") {
                        return (
                          <li key={p.id} className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                              <span className="min-w-0 flex-1 truncate font-num text-sm tabular-nums">
                                {unit}
                              </span>
                              <span className="shrink-0 font-num text-sm text-muted-foreground tabular-nums">
                                {p.completedAt
                                  ? formatTbilisiTime(p.completedAt)
                                  : "✓"}
                              </span>
                              {isToday && (
                                <ReopenVisit
                                  busy={reopeningId === p.id}
                                  disabled={isReadOnly}
                                  onConfirm={() => onReopen(p)}
                                />
                              )}
                            </div>
                            {bagButton}
                          </li>
                        );
                      }

                      return (
                        <li key={p.id} className="px-3 py-3">
                          {/* The flat number is the headline. It is what the
                              courier reads off the screen while walking up a
                              stairwell, so it gets the numeral face and the
                              full width instead of sharing a line with a
                              button that used to crop it. */}
                          <div className="flex items-baseline gap-2">
                            {p.status === "failed" && (
                              <XCircle className="size-5 shrink-0 self-center text-red-500" />
                            )}
                            {/* Entrance and flat, the single thing being
                                looked for on a landing. 24px, because at 16px
                                it lost to the building name above it and to
                                two buttons below. */}
                            <span className="min-w-0 flex-1 font-num text-2xl font-bold tabular-nums">
                              {unit}
                            </span>
                            {isToday && p.status === "failed" && (
                              <ReopenVisit
                                busy={reopeningId === p.id}
                                disabled={isReadOnly}
                                onConfirm={() => onReopen(p)}
                              />
                            )}
                          </div>

                          {/* 🆕 A new client's first morning: the 10 bags the
                              business gives every new client come with this
                              visit, and so may the chip. Said on the row,
                              because a briefing the evening before is exactly
                              what gets forgotten. */}
                          {p.firstVisit && p.status === "pending" && (
                            <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-1 text-sm font-medium text-amber-800 dark:text-amber-300">
                              <Package className="size-4" />
                              ახალი აბონენტი: მიუტანეთ 10 სასტარტო პაკეტი
                            </p>
                          )}

                          <AccessLine access={accessFor(p.id)} />

                          {p.status === "failed" && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {p.failReason
                                ? FAIL_REASON_LABEL[p.failReason]
                                : "უცნობი მიზეზი"}
                              {p.note && <> · „{p.note}“</>}
                            </p>
                          )}

                          {isToday ? (
                            /* Two buttons, both labelled and full width, 48px
                               tall (56 until 2026-10-24: 48 is still well past
                               the 44px a thumb needs, and nine flats of 56px
                               slabs were most of what made the screen heavy).

                               The problem one was a 44px square carrying only
                               a warning triangle: the same target as its
                               neighbour but a fraction of the surface, and
                               unlabelled, on the screen where a mis-tap costs
                               a visit. Somebody holding a phone one-handed in
                               a stairwell should not have to aim. */
                            /* 🎯 One action leads. Two identical grey buttons
                               on every flat, nine flats deep, gave the eye
                               nothing to land on ("ბავშური", the user,
                               2026-10-24). Closing the visit is what happens
                               at almost every door, so it is the filled one;
                               a problem is the exception and looks like it.
                               On a visit already marked failed, closing it is
                               the rarer path, so there it steps back too. */
                            <div className="mt-2.5 flex gap-2">
                              <Button
                                variant={p.status === "pending" ? "default" : "outline"}
                                className="h-12 flex-1 gap-2 text-base"
                                disabled={busy || isReadOnly}
                                onClick={() => onComplete(p)}
                              >
                                {!busy && <Check className="size-4" />}
                                {/* One word in both states, because it is one
                                    action. "ხელახლა" sat here until 2026-09-06
                                    and read as "try again", which is not what
                                    pressing it does: it closes the visit as
                                    DONE. A courier who came back and took the
                                    bag is doing the same thing as one who took
                                    it first time. */}
                                {busy ? "…" : "აღებულია"}
                              </Button>
                              {p.status === "pending" && (
                                <Button
                                  variant="outline"
                                  className="h-12 flex-1 gap-2 text-base"
                                  disabled={isReadOnly}
                                  onClick={() =>
                                    problemId === p.id
                                      ? closeProblem()
                                      : openProblem(p.id)
                                  }
                                >
                                  <AlertTriangle className="size-4 text-red-500" />
                                  პრობლემა
                                </Button>
                              )}
                            </div>
                          ) : (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {p.status === "failed" ? "ვერ შესრულდა" : "არ შესრულებულა"}
                            </p>
                          )}

                          {/* ⚖️ The first two reasons are NOT a style choice
                              and are not up for discussion. The refund policy
                              returns money when the company fails to deliver
                              "for reasons attributable to it", and these are
                              the two sides of that line: a missing package is
                              the client's, a door that would not open is ours.
                              One button for both would leave nothing to answer
                              a refund claim with, and the bank reads that page.

                              🗒 The third came back on 2026-09-06, and the
                              free-text field came back with it. The argument
                              for deleting them still stands - a note will not
                              be typed one-handed on a landing, and a failure
                              filed as "other" tells a later reader nothing -
                              but it lost to the walkthrough. Traffic, a broken
                              lift and an address nobody could find are all
                              real, and a courier meeting one of them had no
                              honest way out: the only two buttons on offer
                              both blamed somebody. A blunt record beats a
                              false one, and a false one is what the refund
                              policy would have been read against.

                              It is deliberately last, and deliberately more
                              work than its neighbours: the note is REQUIRED,
                              so "other" cannot become the quick way to close a
                              door nobody feels like explaining. */}
                          {problemId === p.id && p.status === "pending" && isToday && (
                            <div className="mt-2 grid gap-2">
                              <Button
                                variant="outline"
                                className="h-14 w-full justify-start text-base"
                                disabled={savingProblem || isReadOnly}
                                onClick={() => submitProblem(p, "no_bag")}
                              >
                                {FAIL_REASON_LABEL.no_bag}
                              </Button>
                              <Button
                                variant="outline"
                                className="h-14 w-full justify-start text-base"
                                disabled={savingProblem || isReadOnly}
                                onClick={() => submitProblem(p, "no_access")}
                              >
                                {FAIL_REASON_LABEL.no_access}
                              </Button>
                              <Button
                                variant="outline"
                                className="h-14 w-full justify-start text-base"
                                disabled={savingProblem || isReadOnly}
                                onClick={() =>
                                  setOtherNote(otherNote === null ? "" : null)
                                }
                              >
                                {FAIL_REASON_LABEL.other}
                              </Button>

                              {otherNote !== null && (
                                <>
                                  {/* One line, capped short enough to stay
                                      readable in tomorrow's list of failures. */}
                                  <Input
                                    autoFocus
                                    value={otherNote}
                                    maxLength={80}
                                    onChange={(e) => setOtherNote(e.target.value)}
                                    placeholder="მოკლედ, რა მოხდა"
                                    className="h-14 text-base"
                                  />
                                  <Button
                                    className="h-14 w-full text-base"
                                    disabled={
                                      savingProblem ||
                                      isReadOnly ||
                                      !otherNote.trim()
                                    }
                                    onClick={() =>
                                      submitProblem(p, "other", otherNote)
                                    }
                                  >
                                    {savingProblem ? "…" : "დაფიქსირება"}
                                  </Button>
                                </>
                              )}

                              <Button
                                variant="ghost"
                                className="h-11 w-full"
                                onClick={closeProblem}
                              >
                                {/* "დახურვა", not "გაუქმება": four rows up,
                                    "გაუქმება" undoes a finished visit, and the
                                    same word for both was the audit's S-03. */}
                                დახურვა
                              </Button>
                            </div>
                          )}

                          {/* Last, so the reason list stays attached to the
                              button that opened it. On an ordinary row this
                              still sits directly under the two big ones. */}
                          {bagButton}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * ↩️ "შეცვლა" on a visit closed today: the way back from a wrong tap.
 *
 * Small and quiet on purpose. It sits on rows that are finished, and the
 * screen exists to move the courier on to the next door, so it must never
 * read as something waiting to be done. Asked before it acts: a stray thumb
 * on a receipt would otherwise put a visit that really happened back on the
 * list, and the client's portal with it.
 *
 * Shown on today only, like every other action on this screen; on a past date
 * the row is a record and there is nothing to press. For an admin it is drawn
 * but turned off, for the reason the read-only note at the top gives.
 */
/**
 * 🔑 The way in, under the flat number: read on the pavement, outside the
 * door. The code itself in the numeral face and large, because it is typed
 * off this screen onto a keypad; a chip-only entrance is amber, since without
 * a chip the visit cannot happen and the courier should know before the stairs.
 */
function AccessLine({ access }: { access: CourierAccess | null | undefined }) {
  if (access === undefined) return null;
  if (access === null) {
    return (
      <p className="mt-1 text-xs text-muted-foreground italic">
        {ACCESS_COPY.courier.missing}
      </p>
    );
  }
  const Icon =
    access.method === "code"
      ? KeyRound
      : access.method === "chip"
        ? Nfc
        : access.method === "guard"
          ? ShieldCheck
          : DoorOpen;
  return (
    <div className="mt-1.5">
      <p
        className={
          access.method === "chip"
            ? "flex items-center gap-2 text-sm font-medium text-amber-800 dark:text-amber-300"
            : "flex items-center gap-2 text-sm text-muted-foreground"
        }
      >
        <Icon className="size-4 shrink-0" />
        {ACCESS_COPY.courier[access.method]}
        {access.method === "code" && access.code && (
          <span className="font-num text-xl font-bold tracking-wider text-foreground tabular-nums">
            {access.code}
          </span>
        )}
      </p>
      {access.note && (
        <p className="mt-0.5 pl-6 text-xs text-muted-foreground">{access.note}</p>
      )}
    </div>
  );
}

function ReopenVisit({
  busy,
  disabled,
  onConfirm,
}: {
  busy: boolean;
  disabled: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          /* 40px tall to stay tappable, pulled into the row by the negative
             margin so a receipt line does not grow to the size of a stop. */
          <Button
            variant="ghost"
            className="-my-2 h-10 shrink-0 self-center px-2.5 text-xs text-muted-foreground"
            disabled={disabled || busy}
          >
            {busy ? "…" : "შეცვლა"}
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>ვიზიტის მონიშვნის გაუქმება</AlertDialogTitle>
          <AlertDialogDescription>
            ვიზიტი ისევ შესასრულებელ სიაში დაბრუნდება.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>უკან</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>დაბრუნება</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * 🌙 Today has no visits, which between one round and the next morning is the
 * ordinary state, not a fault.
 *
 * It used to be one grey line ("დაელოდეთ განრიგის გენერაციას"), a developer's
 * sentence that told the courier nothing. The user, walking this screen on
 * 2026-10-24: "სრული სიცარიელეა". So the quiet day now says when the next
 * one appears, what it holds as of now (a forecast: the round itself is built
 * at 08:00, and a pause tonight can still change it), and whether anyone is
 * waiting for packages.
 */
function EmptyDay({
  dayKey,
  outlook,
  bagCount,
  me,
}: {
  /** The day on screen, `YYYY-MM-DD`. */
  dayKey: string;
  outlook: DayOutlook | null;
  bagCount: number;
  me?: string;
}) {
  // 🗓 Sunday is the rest day: an empty screen then is the plan, not a gap.
  const restDay = !isServiceDay(dayKey);
  const tomorrowKey = tbilisiDayKey(tbilisiMidnightISO(dayKey, 1));
  return (
    <Card>
      <CardContent className="grid gap-4 py-6 text-sm">
        <div className="text-center">
          <p className="font-medium">
            {restDay ? "დღეს კვირაა, დასვენების დღე" : "დღეს ვიზიტები არ არის"}
          </p>
          <p className="mt-1 text-muted-foreground">
            ვიზიტები ორშაბათიდან შაბათის ჩათვლით, დილის 08:00-ზე ჩნდება.
          </p>
        </div>

        {outlook && (
          <div className="rounded-lg border px-4 py-3">
            <p className="flex items-center gap-2 font-medium">
              <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
              {/* The next day WITH visits: "ხვალ", or "ორშაბათი" from a
                  Saturday or a Sunday. */}
              {outlook.date === tomorrowKey
                ? "ხვალ"
                : formatGeorgianWeekday(`${outlook.date}T12:00:00.000Z`, { utc: true })}
              , {formatGeorgianDayKey(outlook.date)}:{" "}
              {outlook.visits > 0
                ? `${outlook.visits} ვიზიტი`
                : "ვიზიტები ჯერ არ არის"}
            </p>
            {outlook.buildings.length > 0 && (
              <ul className="mt-2 grid gap-1.5">
                {outlook.buildings.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {b.name}
                      {b.courierId === me ? (
                        <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">
                          თქვენი
                        </span>
                      ) : !b.courierId ? (
                        <span className="ml-2 text-xs text-amber-600 dark:text-amber-400">
                          გაუნაწილებელი
                        </span>
                      ) : null}
                    </span>
                    <span className="font-num tabular-nums">{b.count}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              წინასწარი სურათია. საბოლოო სია დილით დგება.
            </p>
          </div>
        )}

        {bagCount > 0 && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-4 py-3 text-amber-800 dark:text-amber-300">
            <Package className="mt-0.5 size-4 shrink-0" />
            პაკეტების მოთხოვნა: {bagCount}. გადასცემთ ამ კლიენტების მომდევნო
            ვიზიტზე.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
