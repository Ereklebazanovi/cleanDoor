"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Navigation,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import {
  subscribeDayPickups,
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
} from "@/lib/routing";
import type { Geo, PickupFailReason } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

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
  return day.toLocaleDateString("ka-GE", { day: "numeric", month: "long" });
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
      (list) => {
        setPickups(list);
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
  const route = useMemo(() => {
    const map = new Map<string, PickupWithId[]>();
    for (const p of pickups) {
      const arr = map.get(p.buildingId) ?? [];
      arr.push(p);
      map.set(p.buildingId, arr);
    }
    const geoOf = (id: string) =>
      buildings.find((b) => b.id === id)?.geo ?? null;

    // Stable alphabetical base so no-geo buildings keep a sensible order.
    const ids = [...map.keys()].sort((a, b) =>
      (buildingNames[a] ?? a).localeCompare(buildingNames[b] ?? b),
    );
    const orderedIds = nearestNeighborOrder(ids, geoOf, courierLoc);

    let prev: Geo | null = courierLoc;
    return orderedIds.map((buildingId) => {
      const geo = geoOf(buildingId);
      const distanceKm = geo && prev ? haversineKm(prev, geo) : null;
      if (geo) prev = geo;
      return { buildingId, items: map.get(buildingId)!, distanceKm };
    });
  }, [pickups, buildings, buildingNames, courierLoc]);

  const pending = pickups.filter((p) => p.status === "pending").length;
  const done = pickups.filter((p) => p.status === "done").length;
  const failed = pickups.filter((p) => p.status === "failed").length;

  async function onPhoto(pickup: PickupWithId, file: File | undefined) {
    if (!file) return;
    setUploadingId(pickup.id);
    setError(null);
    try {
      await markPickupDone(pickup, file);
      if (problemId === pickup.id) setProblemId(null);
      toast.success("დასტური აიტვირთა ✓ აბონენტი უკვე ხედავს.");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "ატვირთვა ვერ მოხერხდა. სცადეთ თავიდან.",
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
        title="დღის რიგი"
        description={`დარჩენილი: ${pending} · შესრულებული: ${done}${failed ? ` · ვერ შესრულდა: ${failed}` : ""}`}
      />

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
      <div className="mb-4 flex items-center justify-between rounded-lg border bg-card px-2 py-1.5 shadow-sm">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="წინა დღე"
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
          size="icon-sm"
          aria-label="შემდეგი დღე"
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
          {pickups.length > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <MapPin className="size-3.5 text-foreground/70" />
              {courierLoc
                ? "მარშრუტი დალაგებულია თქვენი ლოკაციიდან სიახლოვის მიხედვით."
                : "მარშრუტი სიახლოვის მიხედვითაა. ჩართეთ ლოკაცია ზუსტი საწყისისთვის."}
            </p>
          )}
          {route.map(({ buildingId, items, distanceKm }, index) => {
            const geo = buildings.find((b) => b.id === buildingId)?.geo;
            const allDone = items.every((p) => p.status !== "pending");
            const collapsed = allDone && !expandedDone[buildingId];
            return (
            <Card key={buildingId} className={allDone ? "opacity-75" : undefined}>
              <CardHeader className={collapsed ? "py-1" : "pb-3"}>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${
                      allDone
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-primary text-primary-foreground"
                    }`}
                  >
                    {allDone ? <CheckCircle2 className="size-3.5" /> : index + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {buildingNames[buildingId] ?? buildingId ?? "უცნობი კორპუსი"}{" "}
                    <span className="text-sm font-normal text-muted-foreground">
                      ({items.filter((i) => i.status !== "pending").length}/
                      {items.length})
                    </span>
                  </span>
                  {distanceKm !== null && !allDone && (
                    <span className="shrink-0 text-xs font-normal text-muted-foreground">
                      ~{formatDistance(distanceKm)}
                    </span>
                  )}
                  {allDone && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDone((s) => ({
                          ...s,
                          [buildingId]: !s[buildingId],
                        }))
                      }
                      className="shrink-0 text-xs font-medium text-muted-foreground underline-offset-2 hover:underline"
                    >
                      {collapsed ? "ნახვა" : "დაკეცვა"}
                    </button>
                  )}
                  {geo && !allDone && (
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${geo.lat},${geo.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="ნავიგაცია კორპუსამდე"
                      className="grid size-8 shrink-0 place-items-center rounded-md border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Navigation className="size-4" />
                    </a>
                  )}
                </CardTitle>
              </CardHeader>
              {!collapsed && (
              <CardContent className="grid gap-2">
                {items.map((p) => (
                  <div key={p.id} className="rounded-md border">
                    <div className="flex items-center justify-between gap-3 p-3">
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        {p.status === "done" && (
                          <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                        {p.status === "failed" && (
                          <XCircle className="size-4 shrink-0 text-red-500" />
                        )}
                        <span className="truncate">
                          {p.addressSnapshot || "-"}
                        </span>
                      </span>

                      {p.status === "done" ? (
                        <a
                          href={p.photoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="whitespace-nowrap text-sm font-medium text-emerald-600 dark:text-emerald-400"
                        >
                          ✓ ფოტო
                        </a>
                      ) : isToday ? (
                        <span className="flex shrink-0 items-center gap-1.5">
                          <label
                            className={`inline-flex h-8 cursor-pointer items-center whitespace-nowrap rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90 ${
                              uploadingId === p.id
                                ? "pointer-events-none opacity-50"
                                : ""
                            }`}
                          >
                            {uploadingId === p.id ? "…" : (
                              <>
                                <Camera className="mr-1 size-3.5" />
                                {p.status === "failed" ? "ხელახლა" : "ფოტოს გადაღება"}
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="hidden"
                              onChange={(e) => onPhoto(p, e.target.files?.[0])}
                            />
                          </label>
                          {p.status === "pending" && (
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label="პრობლემის დაფიქსირება"
                              onClick={() =>
                                problemId === p.id
                                  ? setProblemId(null)
                                  : openProblem(p.id)
                              }
                            >
                              <AlertTriangle className="size-3.5 text-amber-500" />
                            </Button>
                          )}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {p.status === "failed" ? "ვერ შესრულდა" : "დარჩა"}
                        </span>
                      )}
                    </div>

                    {/* Failed details */}
                    {p.status === "failed" && (
                      <div className="border-t bg-red-500/5 px-3 py-2 text-xs text-muted-foreground">
                        მიზეზი:{" "}
                        <span className="font-medium text-red-600 dark:text-red-400">
                          {p.failReason
                            ? FAIL_REASON_LABEL[p.failReason]
                            : "უცნობი"}
                        </span>
                        {p.note && <> · „{p.note}“</>}
                      </div>
                    )}

                    {/* Problem panel */}
                    {problemId === p.id && p.status === "pending" && isToday && (
                      <div className="grid gap-2 border-t bg-muted/40 p-3">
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
                              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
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
                            size="sm"
                            variant="destructive"
                            disabled={savingProblem}
                            onClick={() => submitProblem(p)}
                          >
                            {savingProblem ? "…" : "დაფიქსირება: ვერ შესრულდა"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setProblemId(null)}
                          >
                            გაუქმება
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
              )}
            </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
