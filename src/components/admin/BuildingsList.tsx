"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { DoorClosed, DoorOpen, Trash2 } from "lucide-react";
import {
  BUILDING_HAS_OPEN_CHECKOUT,
  BUILDING_HAS_SUBSCRIBERS,
  closeBuilding,
  deleteBuilding,
  openBuilding,
  setBuildingCourier,
  subscribeBuildings,
  isBuildingLive,
  type BuildingWithId,
} from "@/lib/buildings";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import type { EntryMethod } from "@/types";
import {
  DISTRICT_LABEL,
  NO_DISTRICT_LABEL,
  orderByDistrictAndStreet,
} from "@/lib/districts";
import {
  subscribeAllSubscriptions,
  type SubscriptionWithId,
} from "@/lib/subscriptions";
import { Button } from "@/components/ui/button";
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

/**
 * One row per building: who is waiting, who is paying, and the one button that
 * matters.
 *
 * 🗺️ Replaced `/admin/density` on 2026-09-05, which was 553 lines, a Leaflet
 * heat map, five colour-coded "health" verdicts and a configurable threshold
 * that decided which of them a building got. All of it computed one thing an
 * admin already knows how to judge: whether enough neighbours have gathered to
 * be worth walking to. The admins know Tbilisi; they do not need a map to
 * tell them where Chavchavadze is, and "წაგებიანი / იკრიბება / მომგებიანი" is
 * a vocabulary nobody outside this codebase ever used.
 *
 * What survived is the decision itself. Opening a building is still the moment
 * a waiting list turns into paying clients, and it still texts every neighbour
 * who has been waiting for it.
 */
export function BuildingsList() {
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [users, setUsers] = useState<UserWithId[]>([]);
  const [subs, setSubs] = useState<SubscriptionWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const unsubs = [
      subscribeBuildings((l) => {
        setBuildings(l);
        setLoading(false);
      }),
      subscribeUsers(setUsers),
      subscribeAllSubscriptions((l) => setSubs(l)),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  /**
   * Who can be given a building. Alphabetical, because `subscribeUsers` already
   * orders by name and this is a list an admin reads rather than searches.
   */
  const couriers = useMemo(
    () => users.filter((u) => u.role === "courier"),
    [users],
  );

  /**
   * Assign, or hand the building back to nobody.
   *
   * No confirmation dialog. Unlike opening a building this spends no money and
   * texts nobody, it is reversible by picking again, and an admin fixing a
   * courier who has just called in sick is doing it in a hurry.
   */
  async function onAssign(b: BuildingWithId, courierId: string) {
    setBusy(b.id);
    try {
      const name = couriers.find((c) => c.uid === courierId)?.name;
      await setBuildingCourier(b.id, courierId || null, {
        building: b.name,
        courier: name ?? null,
      });
      toast.success(
        name ? `„${b.name}“ გადაეცა: ${name}` : `„${b.name}“ გაუნაწილებელია`,
      );
    } catch {
      toast.error("ვერ შეინახა. სცადეთ თავიდან.");
    } finally {
      setBusy(null);
    }
  }

  const rows = useMemo(() => {
    // Paying, or paused mid-month: either way they are already ours and are not
    // waiting for anything.
    const settled = new Set(
      subs
        .filter((s) => s.status === "active" || s.status === "paused")
        .map((s) => s.uid),
    );

    return buildings
      .map((b) => {
        const residents = users.filter(
          (u) => u.role === "user" && u.buildingId === b.id,
        );
        const active = residents.filter((u) => settled.has(u.uid)).length;
        /**
         * 🔑 How the courier gets in, counted over the people who live here.
         * Read before opening a building: a chip-only entrance needs a chip
         * found first, and "unknown" is a phone call to make.
         */
        const entry = { code: 0, chip: 0, guard: 0, open: 0, unknown: 0 };
        for (const u of residents) entry[u.access?.method ?? "unknown"]++;
        return {
          building: b,
          entry,
          live: isBuildingLive(b),
          waiting: residents.length - active,
          active,
          /**
           * Everyone linked to this building, paying or not. It is the ONLY
           * thing that decides whether the record may be deleted: an address
           * with nobody behind it is a mistake somebody typed, and an address
           * with somebody behind it is a person whose visits would silently
           * stop. See the delete button below.
           */
          residents: residents.length,
        };
      })
      // Closed buildings first, and among them the fullest: that is the order
      // an admin reads the list in, because it is the order of the question
      // "which one do I open next". Open ones fall back to the courier's own
      // order, so the two screens describe the day the same way round.
      .sort((a, b) => {
        if (a.live !== b.live) return a.live ? 1 : -1;
        if (!a.live) return b.waiting - a.waiting || b.active - a.active;
        return 0;
      });
  }, [buildings, users, subs]);

  // Applied after the open/closed split so the open half reads as a route.
  const ordered = useMemo(
    () =>
      rows.filter((r) => !r.live).concat(
        orderByDistrictAndStreet(
          rows.filter((r) => r.live),
          (r) => r.building,
        ),
      ),
    [rows],
  );

  /** Remove an address nobody is linked to. Gated by the button, not here. */
  async function onDelete(b: BuildingWithId) {
    setBusy(b.id);
    try {
      await deleteBuilding(b.id, b.name);
      toast.success(`„${b.name}“ წაიშალა.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ წაიშალა.");
    } finally {
      setBusy(null);
    }
  }

  async function onOpen(b: BuildingWithId) {
    setBusy(b.id);
    try {
      const { waiting = 0, notified = 0 } = await openBuilding(b.id);
      toast.success(
        `„${b.name}“ გაიხსნა. მოლოდინში იყო ${waiting}, SMS მიიღო ${notified}.`,
      );
    } catch {
      toast.error("ვერ გაიხსნა. სცადეთ თავიდან.");
    } finally {
      setBusy(null);
    }
  }

  /**
   * 🏢 Back to the waiting list. The server refuses while anyone in the
   * building pays or is paused, or has a payment page still open, and those
   * refusals are the messages worth showing word for word: they tell the
   * admin what to do next. Nothing is
   * sent to anybody, and the row simply moves to the closed half.
   */
  async function onClose(b: BuildingWithId) {
    setBusy(b.id);
    try {
      await closeBuilding(b.id);
    } catch (e) {
      toast.error(
        e instanceof Error &&
          (e.message === BUILDING_HAS_SUBSCRIBERS ||
            e.message === BUILDING_HAS_OPEN_CHECKOUT)
          ? e.message
          : "ვერ შესრულდა. სცადეთ თავიდან.",
      );
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="grid gap-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }

  if (buildings.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        ჯერ არცერთი კორპუსი არ დამატებულა. დაამატეთ ქვემოთ.
      </p>
    );
  }

  return (
    <div className="grid gap-2">
      {ordered.map(({ building, live, waiting, active, residents, entry }) => (
        <div
          key={building.id}
          className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="truncate font-medium">{building.name}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              <span className="mr-1.5">
                {building.district
                  ? DISTRICT_LABEL[building.district]
                  : NO_DISTRICT_LABEL}
                {" ·"}
              </span>
              {live ? (
                <>
                  ღიაა · {active} აბონენტი
                  {waiting > 0 && ` · ${waiting} ჯერ არ გადაუხდია`}
                </>
              ) : (
                <>ჯერ დახურულია · {waiting} მოლოდინში</>
              )}
            </p>
            {residents > 0 && <EntrySummary entry={entry} />}
          </div>

          {/* Three controls (courier, open or close, delete), so it wraps
              rather than squeezing them off the edge of a phone. */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {/* 🚚 Who walks this building. A plain `<select>` and not a custom
                menu: it is one choice from a short list, the native control is
                already a full-height touch target on a phone, and it is the
                only widget on this screen an admin might use while somebody is
                on the telephone telling them they cannot come in today.

                Amber while nobody has it, because an unassigned building is
                not a neutral state - it is work that appears on no courier's
                default screen until someone picks a name here. */}
            <label className="sr-only" htmlFor={`courier-${building.id}`}>
              კურიერი
            </label>
            <select
              id={`courier-${building.id}`}
              value={building.courierId ?? ""}
              disabled={busy === building.id}
              onChange={(e) => onAssign(building, e.target.value)}
              className={`h-11 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm sm:flex-none ${
                building.courierId ? "" : "border-amber-300 text-amber-700"
              }`}
            >
              <option value="">გაუნაწილებელი</option>
              {couriers.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.name}
                </option>
              ))}
            </select>

            {!live && (
              <AlertDialog>
                <AlertDialogTrigger
                  render={
                    <Button
                      className="h-11 w-full sm:w-auto"
                      disabled={busy === building.id || waiting === 0}
                    >
                      <DoorOpen className="size-4" />
                      გახსნა
                    </Button>
                  }
                />
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      გავხსნათ „{building.name}“?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      მოლოდინში მყოფი {waiting} მეზობელი მიიღებს SMS-ს და შეძლებს
                      გამოწერის გააქტიურებას. კურიერი ამ მისამართზე მხოლოდ მაშინ
                      წავა, როცა ვინმე გადაიხდის.
                      {/* 🚨 Opened with nobody assigned, the visits land in
                          "გაუნაწილებელი" and can be missed. Said here, at the
                          one moment it is cheapest to fix. */}
                      {!building.courierId && (
                        <strong className="mt-2 block font-medium text-red-600 dark:text-red-400">
                          ამ კორპუსს კურიერი ჯერ არ ჰყავს. გახსნამდე ზემოთ
                          აირჩიეთ კურიერი, თორემ ვიზიტები შეიძლება გამორჩეს.
                        </strong>
                      )}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>ჯერ არა</AlertDialogCancel>
                    <AlertDialogAction onClick={() => onOpen(building)}>
                      გახსნა
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}

            {/* 🏢 Closing, the undo of an opening. Outline, never the filled
                style of "გახსნა": it texts nobody and earns nothing, and it
                is the rarer act. Left pressable even with subscribers in the
                building, so the server's refusal can say why. */}
            {live && (
              <AlertDialog>
                <AlertDialogTrigger
                  render={
                    <Button
                      variant="outline"
                      className="h-11 w-full sm:w-auto"
                      disabled={busy === building.id}
                    >
                      <DoorClosed className="size-4" />
                      დახურვა
                    </Button>
                  }
                />
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>„{building.name}“</AlertDialogTitle>
                    <AlertDialogDescription>
                      კორპუსი დაიხურება და ახალი რეგისტრაციები მოლოდინის სიაში
                      გადავა.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>ჯერ არა</AlertDialogCancel>
                    <AlertDialogAction onClick={() => onClose(building)}>
                      დახურვა
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}

            {/* 🗑 Only while nobody lives here.
                A building is referenced by its residents' `buildingId` and by
                every pickup ever made at it. Deleting one with people behind
                it would warn nobody: the daily generator skips an unknown
                building in silence, so their visits would simply stop, and the
                courier's history would fill with "უცნობი კორპუსი". An address
                with nobody behind it is a typo, which is exactly what this
                button is for. Disabled rather than hidden, with the reason on
                hover, so the rule is visible instead of mysterious. */}
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button
                    variant="ghost"
                    className="h-11 text-muted-foreground"
                    disabled={busy === building.id || residents > 0}
                    aria-label="კორპუსის წაშლა"
                    title={
                      residents > 0
                        ? `${residents} აბონენტია მიბმული, წაშლა ვერ მოხერხდება`
                        : undefined
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                }
              />
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    წავშალოთ „{building.name}“?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    ამ კორპუსზე არცერთი აბონენტი არ არის მიბმული, ამიტომ წაშლა
                    არავის შეეხება. თუ მისამართი კვლავ დაგჭირდებათ, ხელახლა
                    დაამატებთ ქვემოთ.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>არა</AlertDialogCancel>
                  <AlertDialogAction onClick={() => onDelete(building)}>
                    წაშლა
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * "შესვლა: კოდი 5 · ჩიპი 1 · უცნობი 2". Only the kinds that occur, the two
 * that need someone to act (chip, unknown) in amber.
 */
function EntrySummary({
  entry,
}: {
  entry: Record<EntryMethod | "unknown", number>;
}) {
  const parts = (
    [
      ["code", "კოდი"],
      ["chip", "ჩიპი"],
      ["guard", "დაცვა"],
      ["open", "ღია"],
      ["unknown", "უცნობი"],
    ] as const
  ).filter(([key]) => entry[key] > 0);
  return (
    <p className="mt-0.5 text-xs text-muted-foreground">
      შესვლა:{" "}
      {parts.map(([key, label], i) => (
        <span
          key={key}
          className={
            key === "chip" || key === "unknown"
              ? "font-medium text-amber-700 dark:text-amber-300"
              : undefined
          }
        >
          {i > 0 && " · "}
          {label} {entry[key]}
        </span>
      ))}
    </p>
  );
}
