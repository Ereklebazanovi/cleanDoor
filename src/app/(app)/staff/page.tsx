"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Navigation,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { OfflineNotice } from "@/components/app-shell/OfflineNotice";
import {
  subscribeDayPickups,
  ensureTodayPickups,
  markPickupDone,
  markPickupFailed,
  FAIL_REASON_LABEL,
  type PickupWithId,
} from "@/lib/pickups";
import { getBuildings, type BuildingWithId } from "@/lib/buildings";
import {
  haversineKm,
  formatDistance,
  nearestNeighborOrder,
  walkingKm,
  walkingRouteUrl,
  MAX_ROUTE_STOPS,
} from "@/lib/routing";
import { formatGeorgianDate, formatGeorgianTime } from "@/lib/date";
import type { Geo, PickupFailReason } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";

export default function StaffPage() {
  return (
    <AuthGate allow={["courier", "admin"]}>
      <Staff />
    </AuthGate>
  );
}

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
  const [dayOffset, setDayOffset] = useState(0);
  const day = useMemo(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + dayOffset);
    return d;
  }, [dayOffset]);
  const isToday = dayOffset === 0;

  const [pickups, setPickups] = useState<PickupWithId[]>([]);
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [courierLoc, setCourierLoc] = useState<Geo | null>(null);
  const [loading, setLoading] = useState(true);
  /** The queue came off disk: no signal, and completions are being queued. */
  const [fromCache, setFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  // Fully-completed buildings collapse to a summary row; tap re-expands.
  const [expandedDone, setExpandedDone] = useState<Record<string, boolean>>({});

  // Problem-reporting panel state (one open at a time).
  const [problemId, setProblemId] = useState<string | null>(null);
  const [reason, setReason] = useState<PickupFailReason>("no_bag");
  const [note, setNote] = useState("");
  const [savingProblem, setSavingProblem] = useState(false);

  useEffect(() => {
    getBuildings().then(setBuildings).catch(() => {});
  }, []);

  // ⏰ Safety net for the 08:00 schedule. Starting the shift makes sure today
  // exists, so a missed cron run costs a second of latency instead of an empty
  // screen at seven in the evening. Silent and idempotent (see the lib), and
  // only for today: navigating back through history must not rewrite it.
  useEffect(() => {
    if (!isToday) return;
    void ensureTodayPickups();
  }, [isToday]);

  // Courier's position → route starts from where they actually stand.
  // Silent fallback: without permission the chain starts at the first building.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        setCourierLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {},
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 10_000 },
    );
  }, []);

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

  // Group by building, then order stops as a nearest-neighbor walking route.
  //
  // Built with a plain loop rather than `.map()`: each leg is measured from the
  // stop before it, and carrying that "previous point" through a callback meant
  // reassigning a variable mid-render, which React's compiler rightly refuses.
  const { route, remainingKm, remainingStops } = useMemo(() => {
    const byBuilding = new Map<string, PickupWithId[]>();
    for (const p of pickups) {
      const arr = byBuilding.get(p.buildingId) ?? [];
      arr.push(p);
      byBuilding.set(p.buildingId, arr);
    }
    const geoOf = (id: string) =>
      buildings.find((b) => b.id === id)?.geo ?? null;

    // Stable alphabetical base so no-geo buildings keep a sensible order.
    const ids = [...byBuilding.keys()].sort((a, b) =>
      (buildingNames[a] ?? a).localeCompare(buildingNames[b] ?? b),
    );
    const orderedIds = nearestNeighborOrder(ids, geoOf, courierLoc);

    const stops: {
      buildingId: string;
      items: PickupWithId[];
      geo: Geo | null;
      /** Walked, not straight: see `walkingKm`. */
      distanceKm: number | null;
    }[] = [];

    let previous: Geo | null = courierLoc;
    let left = 0;
    const pendingGeos: Geo[] = [];

    for (const buildingId of orderedIds) {
      const geo = geoOf(buildingId);
      const items = byBuilding.get(buildingId)!;
      const straight = geo && previous ? haversineKm(previous, geo) : null;
      const distanceKm = straight === null ? null : walkingKm(straight);
      const unfinished = items.some((i) => i.status === "pending");

      // Only what is still ahead. Once a stop is closed the courier is
      // standing at it, so the walk they already did is not "remaining".
      if (unfinished) {
        if (distanceKm !== null) left += distanceKm;
        if (geo) pendingGeos.push(geo);
      }

      stops.push({ buildingId, items, geo, distanceKm });
      if (geo) previous = geo;
    }

    return { route: stops, remainingKm: left, remainingStops: pendingGeos };
  }, [pickups, buildings, buildingNames, courierLoc]);

  /** One tap that hands the whole rest of the evening to Google Maps. */
  const routeUrl = useMemo(
    () => walkingRouteUrl(remainingStops),
    [remainingStops],
  );

  const pending = pickups.filter((p) => p.status === "pending").length;
  const done = pickups.filter((p) => p.status === "done").length;
  const failed = pickups.filter((p) => p.status === "failed").length;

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
      if (problemId === pickup.id) setProblemId(null);
      toast.success("ვიზიტი შესრულდა. აბონენტი უკვე ხედავს.");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "შენახვა ვერ მოხერხდა. სცადეთ თავიდან.",
      );
    } finally {
      setUploadingId(null);
    }
  }

  function openProblem(pickupId: string) {
    setProblemId(pickupId);
    setReason("no_bag");
    setNote("");
  }

  async function submitProblem(pickup: PickupWithId) {
    setSavingProblem(true);
    setError(null);
    try {
      await markPickupFailed(pickup, reason, note);
      setProblemId(null);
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
      <PageHeading
        title="დღის განრიგი"
        description={`დარჩენილი: ${pending} · შესრულებული: ${done}${failed ? ` · ვერ შესრულდა: ${failed}` : ""}`}
      />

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

      {/* Day progress */}
      {pickups.length > 0 && (
        <div className="mb-4 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all duration-500"
              style={{
                width: `${Math.round(((done + failed) / pickups.length) * 100)}%`,
              }}
            />
          </div>
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            {Math.round(((done + failed) / pickups.length) * 100)}%
          </span>
        </div>
      )}

      {/* Day navigation */}
      {/* Day switcher. The arrows are 44px like everything else here: they were
          28, which is a miss waiting to happen on a moving bus. */}
      <div className="mb-4 flex items-center justify-between rounded-xl border bg-card px-1">
        <Button
          variant="ghost"
          aria-label="წინა დღე"
          className="size-11"
          onClick={() => setDayOffset((o) => o - 1)}
        >
          <ChevronLeft />
        </Button>
        <span className="text-sm font-medium">
          {dayLabel(dayOffset, day)}
          {!isToday && (
            <button
              onClick={() => setDayOffset(0)}
              className="ml-2 text-xs text-primary underline-offset-2 hover:underline"
            >
              დღესზე დაბრუნება
            </button>
          )}
        </span>
        <Button
          variant="ghost"
          aria-label="შემდეგი დღე"
          className="size-11"
          disabled={isToday}
          onClick={() => setDayOffset((o) => Math.min(0, o + 1))}
        >
          <ChevronRight />
        </Button>
      </div>

      {!isToday && (
        <p className="mb-4 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          წარსული თარიღი: მხოლოდ ნახვის რეჟიმი.
        </p>
      )}

      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}

      {loading ? (
        <div className="grid gap-4">
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="h-36 w-full rounded-2xl" />
        </div>
      ) : pickups.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {isToday
              ? "დღეს ვიზიტები არ არის. (დაელოდეთ განრიგის გენერაციას.)"
              : "ამ დღეს ჩანაწერები არ იძებნება."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {/* What the evening looks like before it starts, and one link that
              hands all of it to Google Maps at once. Opening the route stop by
              stop meant coming back into the app after every building. */}
          {pickups.length > 0 && (
            <div className="grid gap-2 rounded-xl border bg-card px-3 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-num text-sm font-medium tabular-nums">
                  {remainingStops.length > 0
                    ? `დარჩა ${remainingStops.length} გაჩერება`
                    : "მარშრუტი დასრულებულია"}
                </span>
                {remainingKm > 0 && (
                  <span className="font-num text-sm text-muted-foreground tabular-nums">
                    ~{formatDistance(remainingKm)}
                  </span>
                )}
              </div>

              {isToday && routeUrl && remainingStops.length > 1 && (
                <a
                  href={routeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors hover:bg-muted"
                >
                  <Navigation className="size-4" />
                  მთელი მარშრუტი რუკაზე
                </a>
              )}

              <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-foreground/70" />
                <span>
                  {courierLoc
                    ? "მარშრუტი დალაგებულია თქვენი ლოკაციიდან სიახლოვის მიხედვით."
                    : "მარშრუტი სიახლოვის მიხედვითაა. ჩართეთ ლოკაცია ზუსტი საწყისისთვის."}
                  {" მანძილი მიახლოებითია."}
                  {/* Google's link takes a bounded number of stops. Saying so
                      beats a courier discovering the tail is missing. */}
                  {remainingStops.length > MAX_ROUTE_STOPS &&
                    ` რუკაზე პირველი ${MAX_ROUTE_STOPS} გაჩერება გაიხსნება.`}
                </span>
              </p>
            </div>
          )}
          {route.map(({ buildingId, items, distanceKm }, index) => {
            const building = buildings.find((b) => b.id === buildingId);
            const geo = building?.geo;
            const allDone = items.every((p) => p.status !== "pending");
            const collapsed = allDone && !expandedDone[buildingId];
            const settled = items.filter((i) => i.status !== "pending").length;
            return (
              <section
                key={buildingId}
                className={`overflow-hidden rounded-xl border bg-card ${allDone ? "opacity-70" : ""}`}
              >
                {/* Stop header: which building, how far, how much is left. */}
                <div className="flex items-center gap-2 px-3 py-2.5">
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-full font-num text-xs font-bold tabular-nums ${
                      allDone
                        ? "bg-emerald-500/15 text-emerald-600"
                        : "bg-primary text-primary-foreground"
                    }`}
                  >
                    {allDone ? <CheckCircle2 className="size-4" /> : index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {buildingNames[buildingId] ?? buildingId ?? "უცნობი კორპუსი"}
                    </span>
                    <span className="font-num text-xs text-muted-foreground tabular-nums">
                      {settled}/{items.length}
                      {distanceKm !== null && !allDone && (
                        <> · ~{formatDistance(distanceKm)}</>
                      )}
                    </span>
                  </span>
                  {allDone ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDone((s) => ({
                          ...s,
                          [buildingId]: !s[buildingId],
                        }))
                      }
                      className="grid h-11 shrink-0 place-items-center rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      {collapsed ? "ნახვა" : "დაკეცვა"}
                    </button>
                  ) : (
                    geo && (
                      <a
                        // 🚶 Walking, explicitly. Without the mode Google plans
                        // by car, and Vake's one-way streets then send someone
                        // on foot around a block they could walk across.
                        href={walkingRouteUrl([geo]) ?? undefined}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="ნავიგაცია კორპუსამდე"
                        className="grid size-11 shrink-0 place-items-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <Navigation className="size-4" />
                      </a>
                    )
                  )}
                </div>

                {!collapsed && (
                  <ul className="divide-y border-t">
                    {items.map((p) => {
                      const unit = unitOf(p.addressSnapshot, building?.address);
                      const busy = uploadingId === p.id;

                      /* A settled visit is a receipt: the flat and the time it
                         happened, nothing to act on. Kept small so the stops
                         that still need walking to stay the loudest thing. */
                      if (p.status === "done") {
                        return (
                          <li
                            key={p.id}
                            className="flex items-center gap-2.5 px-3 py-2.5"
                          >
                            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                            <span className="min-w-0 flex-1 truncate font-num text-sm tabular-nums">
                              {unit}
                            </span>
                            <span className="shrink-0 font-num text-sm text-muted-foreground tabular-nums">
                              {p.completedAt
                                ? formatGeorgianTime(p.completedAt)
                                : "✓"}
                            </span>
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
                              <XCircle className="size-4 shrink-0 self-center text-red-500" />
                            )}
                            <span className="min-w-0 flex-1 font-num text-base font-semibold tabular-nums">
                              {unit}
                            </span>
                          </div>

                          {p.status === "failed" && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {p.failReason
                                ? FAIL_REASON_LABEL[p.failReason]
                                : "უცნობი მიზეზი"}
                              {p.note && <> · „{p.note}“</>}
                            </p>
                          )}

                          {isToday ? (
                            /* 44px tall: this is tapped one-handed, in a
                               stairwell, with the other hand full. */
                            <div className="mt-2.5 flex gap-2">
                              {/* Outline, not filled. A filled button per row
                                  turned an evening's route into a wall of
                                  nineteen black slabs; the flat number is what
                                  the courier scans for, and it cannot compete
                                  with that much ink. The target stays 44px. */}
                              <Button
                                variant="outline"
                                className="h-11 flex-1"
                                disabled={busy}
                                onClick={() => onComplete(p)}
                              >
                                {busy
                                  ? "…"
                                  : p.status === "failed"
                                    ? "ხელახლა"
                                    : "შესრულდა"}
                              </Button>
                              {p.status === "pending" && (
                                <Button
                                  variant="outline"
                                  aria-label="პრობლემის დაფიქსირება"
                                  className="size-11 shrink-0"
                                  onClick={() =>
                                    problemId === p.id
                                      ? setProblemId(null)
                                      : openProblem(p.id)
                                  }
                                >
                                  <AlertTriangle className="size-4 text-amber-500" />
                                </Button>
                              )}
                            </div>
                          ) : (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {p.status === "failed" ? "ვერ შესრულდა" : "არ შესრულებულა"}
                            </p>
                          )}

                          {/* Problem panel */}
                          {problemId === p.id && p.status === "pending" && isToday && (
                            <div className="mt-3 grid gap-2 rounded-lg bg-muted/50 p-3">
                              <div className="flex flex-wrap gap-1.5">
                                {(
                                  Object.entries(FAIL_REASON_LABEL) as [
                                    PickupFailReason,
                                    string,
                                  ][]
                                ).map(([value, label]) => (
                                  <button
                                    key={value}
                                    type="button"
                                    onClick={() => setReason(value)}
                                    className={`min-h-9 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                                      reason === value
                                        ? "border-transparent bg-foreground text-background"
                                        : "bg-background text-muted-foreground hover:text-foreground"
                                    }`}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                              <Input
                                placeholder="კომენტარი (არასავალდებულო)"
                                value={note}
                                maxLength={200}
                                onChange={(e) => setNote(e.target.value)}
                              />
                              <div className="flex gap-2">
                                <Button
                                  variant="destructive"
                                  className="h-11 flex-1"
                                  disabled={savingProblem}
                                  onClick={() => submitProblem(p)}
                                >
                                  {savingProblem ? "…" : "ვერ შესრულდა"}
                                </Button>
                                <Button
                                  variant="ghost"
                                  className="h-11"
                                  onClick={() => setProblemId(null)}
                                >
                                  გაუქმება
                                </Button>
                              </div>
                            </div>
                          )}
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
