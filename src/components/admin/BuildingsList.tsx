"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { DoorOpen } from "lucide-react";
import {
  openBuilding,
  subscribeBuildings,
  isBuildingLive,
  type BuildingWithId,
} from "@/lib/buildings";
import { subscribeUsers, type UserWithId } from "@/lib/users";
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
 * be worth walking to. The founders live in Tbilisi; they do not need a map to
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
        return {
          building: b,
          live: isBuildingLive(b),
          waiting: residents.length - active,
          active,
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

  async function onOpen(b: BuildingWithId) {
    setBusy(b.id);
    try {
      const { waiting = 0, notified = 0 } = await openBuilding(b.id);
      toast.success(
        `„${b.name}" გაიხსნა. მოლოდინში იყო ${waiting}, SMS მიიღო ${notified}.`,
      );
    } catch {
      toast.error("ვერ გაიხსნა. სცადეთ თავიდან.");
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
      {ordered.map(({ building, live, waiting, active }) => (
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
          </div>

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
        </div>
      ))}
    </div>
  );
}
