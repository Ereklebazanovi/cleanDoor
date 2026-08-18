"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Bell, DoorOpen, Gauge, TrendingDown, Users } from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { StatTile } from "@/components/app-shell/StatTile";
import {
  subscribeBuildings,
  isBuildingLive,
  openBuilding,
  setBuildingStatus,
  type BuildingWithId,
} from "@/lib/buildings";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import {
  subscribeAllSubscriptions,
  type SubscriptionWithId,
} from "@/lib/subscriptions";
import { notifyMany } from "@/lib/notifications";
import { classify, type Health } from "@/lib/density";
import { useSettings } from "@/context/SettingsContext";
import { usableGeo } from "@/lib/geo";
import { BuildingMap, type MapBuilding } from "@/components/map/BuildingMap";
import { MapLegend } from "@/components/map/MapLegend";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

/* `Health` and `classify` live in `@/lib/density`: the map above the table
   draws the same buildings in the same states, and a second copy of the rule
   would eventually disagree with this one on the same screen.

   The threshold itself is no longer a constant. It comes from
   `useSettings().viable`, so the founders can move the line between "gathering"
   and "open it" from /admin/settings without waiting for a deploy. */

const HEALTH: Record<
  Health,
  { label: string; badge: string; bar: string; priority: number }
> = {
  loss: {
    label: "არამომგებიანი",
    badge: "bg-red-500/15 text-red-600 dark:text-red-400",
    bar: "bg-red-500",
    priority: 0,
  },
  ready: {
    label: "გასახსნელად მზადაა",
    badge: "bg-primary/20 text-foreground",
    bar: "bg-primary",
    priority: 1,
  },
  forming: {
    label: "იკრიბება",
    badge: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
    bar: "bg-amber-500",
    priority: 2,
  },
  healthy: {
    label: "მომგებიანი",
    badge: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    bar: "bg-emerald-500",
    priority: 3,
  },
  empty: {
    label: "ცარიელი",
    badge: "bg-muted text-muted-foreground",
    bar: "bg-muted-foreground/40",
    priority: 4,
  },
};

interface Row {
  building: BuildingWithId;
  live: boolean;
  registrants: number;
  active: number;
  health: Health;
  /** uids of registrants without an active subscription (the waitlist). */
  waitlistUids: string[];
}

export default function DensityPage() {
  return (
    <AuthGate allow={["admin"]}>
      <Density />
    </AuthGate>
  );
}

function Density() {
  const { viable } = useSettings();
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [users, setUsers] = useState<UserWithId[]>([]);
  const [subs, setSubs] = useState<SubscriptionWithId[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let got = 0;
    const settle = () => {
      got++;
      if (got >= 3) setLoading(false);
    };
    const unsubs = [
      subscribeBuildings((l) => {
        setBuildings(l);
        settle();
      }),
      subscribeUsers((l) => {
        setUsers(l);
        settle();
      }),
      subscribeAllSubscriptions((l) => {
        setSubs(l);
        settle();
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const { rows, totals } = useMemo(() => {
    const activeByUid = new Set(
      subs.filter((s) => s.status === "active").map((s) => s.uid),
    );

    // Count registrants + active subscribers per building (only role 'user'),
    // and collect the waitlist (registrants without an active subscription).
    const reg = new Map<string, number>();
    const act = new Map<string, number>();
    const wait = new Map<string, string[]>();
    for (const u of users) {
      if (u.role !== "user" || !u.buildingId) continue;
      reg.set(u.buildingId, (reg.get(u.buildingId) ?? 0) + 1);
      if (activeByUid.has(u.uid)) {
        act.set(u.buildingId, (act.get(u.buildingId) ?? 0) + 1);
      } else {
        const arr = wait.get(u.buildingId) ?? [];
        arr.push(u.uid);
        wait.set(u.buildingId, arr);
      }
    }

    const rows: Row[] = buildings.map((b) => {
      const registrants = reg.get(b.id) ?? 0;
      const active = act.get(b.id) ?? 0;
      const live = isBuildingLive(b);
      return {
        building: b,
        live,
        registrants,
        active,
        health: classify(live, active, registrants, viable),
        waitlistUids: wait.get(b.id) ?? [],
      };
    });

    rows.sort((a, b) => {
      const p = HEALTH[a.health].priority - HEALTH[b.health].priority;
      if (p !== 0) return p;
      return b.active - a.active || b.registrants - a.registrants;
    });

    const totals = {
      activeSubs: rows.reduce((n, r) => n + r.active, 0),
      healthy: rows.filter((r) => r.health === "healthy").length,
      loss: rows.filter((r) => r.health === "loss").length,
      ready: rows.filter((r) => r.health === "ready").length,
    };

    return { rows, totals };
    // `viable` belongs here: it is what `classify` compares against, so a
    // threshold changed in /admin/settings must re-sort the table, not wait for
    // the next unrelated snapshot to arrive.
  }, [buildings, users, subs, viable]);

  /* Buildings the map can actually place. Missing coordinates and coordinates
     outside Tbilisi are the same problem here (see `usableGeo`), and whatever
     is dropped is counted and said out loud under the map: a building silently
     missing from a density picture is the one that never gets opened. */
  const { mapBuildings, unplaced } = useMemo(() => {
    const placed: MapBuilding[] = [];
    let missing = 0;
    for (const r of rows) {
      const point = usableGeo(r.building.geo);
      if (!point) {
        missing++;
        continue;
      }
      placed.push({
        id: r.building.id,
        name: r.building.name,
        address: r.building.address,
        lat: point.lat,
        lng: point.lng,
        status: r.live ? "live" : "forming",
        /*
         * The number the colour is actually about: paying homes once a building
         * is open, the waitlist while it is not. Exactly what the progress bar
         * on the row below counts.
         *
         * ⚠️ NOT `registrants`, which is what the registration map shows. That
         * is the founders' social-proof number and it is right there: a
         * resident wants to know how many neighbours want this. An admin is
         * asking whether the route pays. Showing registrants here put a pin
         * reading "10" in red against a threshold of 10, because one of the ten
         * had not paid: two different numbers on one circle.
         */
        count: r.live ? r.active : r.registrants,
        // The same five states the badges under the map already use. One
        // language per screen: the map used to draw all five in one colour
        // while the table beside it drew them in five.
        tone: r.health,
      });
    }
    return { mapBuildings: placed, unplaced: missing };
  }, [rows]);

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="სიმჭიდროვე"
        description="კორპუსების მდგომარეობა ერთ ეკრანზე: რომელი კორპუსი ღირს გახსნად და სად სჭირდება მარშრუტს გაძლიერება."
      />

      {/* Two across on a phone, four on a laptop. Four across at 390px leaves
          90px per tile, which is narrower than "გასახსნელად მზადაა". */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile icon={Users} label="აქტიური აბონენტი" value={totals.activeSubs} />
        <StatTile icon={Gauge} label="მომგებიანი კორპ." value={totals.healthy} />
        <StatTile
          icon={DoorOpen}
          label="გასახსნელად მზადაა"
          value={totals.ready}
          accent={totals.ready > 0 ? "primary" : undefined}
        />
        <StatTile
          icon={TrendingDown}
          label="დაბალი სიმჭიდროვე"
          value={totals.loss}
          accent={totals.loss > 0 ? "danger" : undefined}
        />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-lg">რუკა</CardTitle>
          <CardDescription>
            წრეში ჩაწერილია ის რიცხვი, რომელსაც ზღვარს ({viable}) ვადარებთ:
            გახსნილ კორპუსში აქტიური აბონენტი, დახურულში მოლოდინის სია. წრის
            ზომა იმავე რიცხვს მიჰყვება.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-105 md:h-130">
            {loading ? (
              <div className="grid h-full place-items-center rounded-(--radius) border bg-muted/40 text-sm text-muted-foreground">
                იტვირთება…
              </div>
            ) : (
              <BuildingMap buildings={mapBuildings} mode="density" theme="light" />
            )}
          </div>
          <div className="mt-3">
            <MapLegend />
          </div>
          {unplaced > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              {unplaced} კორპუსი რუკაზე არ ჩანს: კოორდინატები არ აქვს ან
              თბილისის გარეთ არის. შეასწორეთ „კორპუსები“ გვერდზე.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-lg">კორპუსების მდგომარეობა</CardTitle>
          <CardDescription>
            მიზანი: სულ მცირე {viable} აქტიური აბონენტი თითო კორპუსში. სია დალაგებულია პრიორიტეტულობისა და
            სიმჭიდროვის მაჩვენებლის მიხედვით.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          {loading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              იტვირთება…
            </p>
          ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              კორპუსი ჯერ არ არის დამატებული.
            </p>
          ) : (
            rows.map((r) => <BuildingRow key={r.building.id} row={r} />)
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const DEFAULT_WAITLIST_MSG =
  "თქვენს კორპუსში კიდევ ერთი მეზობელი დაემატა მოლოდინის სიაში. სულ მალე გავხსნით სერვისს, გმადლობთ მოთმენისთვის.";

function BuildingRow({ row }: { row: Row }) {
  const { viable } = useSettings();
  const { building, live, registrants, active, health, waitlistUids } = row;
  const h = HEALTH[health];
  const [busy, setBusy] = useState(false);
  const [composing, setComposing] = useState(false);
  const [message, setMessage] = useState(DEFAULT_WAITLIST_MSG);
  const [sending, setSending] = useState(false);
  // The count that matters: serviced homes once live, else the waitlist size.
  const progressN = live ? active : registrants;
  const pct = Math.min(100, Math.round((progressN / viable) * 100));
  const canNotify = !live && waitlistUids.length > 0;
  // Opening an empty building is meaningless; closing one with paying
  // subscribers would cut off service, so both are gated (see FOUNDER_DECISIONS #6).
  const canOpen = !live && registrants > 0;
  const canClose = live && active === 0;

  async function flip(to: "live" | "forming") {
    setBusy(true);
    try {
      if (to === "forming") {
        await setBuildingStatus(building.id, "forming");
        toast.success(`„${building.name}" დაიხურა (მოლოდინის სია).`);
      } else {
        // Opening goes through the server: it texts every neighbour who was
        // waiting, and an action that spends money is not the browser's to
        // take. The toast reports what actually reached a phone rather than
        // what we hoped would, because the gap between the two is the thing
        // worth knowing.
        const { waiting = 0, notified = 0 } = await openBuilding(building.id);
        toast.success(
          `„${building.name}" გაიხსნა. მოლოდინში იყო ${waiting}, SMS მიიღო ${notified}.`,
        );
      }
    } catch {
      toast.error("ვერ შეიცვალა. სცადეთ თავიდან.");
    } finally {
      setBusy(false);
    }
  }

  async function sendWaitlist() {
    const body = message.trim();
    if (!body) {
      toast.error("ტექსტი ცარიელია.");
      return;
    }
    setSending(true);
    try {
      await notifyMany(waitlistUids, "waitlist", body);
      toast.success(`შეტყობინება გაეგზავნა ${waitlistUids.length} მეზობელს.`);
      setComposing(false);
    } catch {
      toast.error("გაგზავნა ვერ მოხერხდა. სცადეთ თავიდან.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="rounded-xl border p-4">
      {/* The status reads as an eyebrow ABOVE the name, not as a chip beside
          it. As a `shrink-0` chip on the same line it could not give way, so a
          long label like "გასახსნელად მზადაა" simply ran past the card edge and
          was cut in half on every phone. */}
      <span
        className={cn(
          "inline-block rounded-full px-2.5 py-0.5 text-xs font-medium",
          h.badge,
        )}
      >
        {h.label}
      </span>
      <div className="mt-2 min-w-0">
        <p className="truncate font-medium">{building.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {building.address || "-"}
        </p>
      </div>

      {/* Progress toward a viable route. */}
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-all", h.bar)}
          style={{ width: `${Math.max(pct, progressN > 0 ? 6 : 0)}%` }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>
          <span className="font-semibold text-foreground tabular-nums">
            {active}
          </span>{" "}
          აქტიური ·{" "}
          <span className="font-semibold text-foreground tabular-nums">
            {registrants}
          </span>{" "}
          მსურველი
        </span>
        <span className="shrink-0 tabular-nums">
          {progressN}/{viable}
        </span>
      </div>

      {/* Admin control: nudge the waitlist, open a forming building, or undo an
          accidental opening (closing is possible only with 0 active subscribers).

          One control per row on a phone, side by side from `sm` up. Sharing a
          line, "კორპუსის გახსნა" needs more than half of a 390px screen, so
          both buttons lost their last few characters; splitting the width
          evenly does not help when neither half is wide enough. */}
      {(canNotify || canOpen || canClose) && (
        <div className="mt-3 flex flex-col gap-2 border-t pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          {canNotify && (
            <Button
              variant="ghost"
              className="h-10 w-full sm:w-auto"
              disabled={sending}
              onClick={() => {
                if (!composing) setMessage(DEFAULT_WAITLIST_MSG);
                setComposing((v) => !v);
              }}
            >
              <Bell className="size-4" />
              სიას შეტყობინება
            </Button>
          )}
          {canClose && (
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button
                    variant="ghost"
                    className="h-10 w-full sm:w-auto"
                    disabled={busy}
                  >
                    გახსნის გაუქმება
                  </Button>
                }
              />
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>დავხუროთ „{building.name}“?</AlertDialogTitle>
                  <AlertDialogDescription>
                    კორპუსი დაბრუნდება მოლოდინის რეჟიმში. ვინაიდან აქტიური აბონენტები არ ფიქსირდება,
                    სერვისის შეწყვეტის რისკი არ არსებობს.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                  <AlertDialogAction onClick={() => flip("forming")}>
                    დახურვა
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {canOpen && (
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button
                    className="h-10 w-full sm:w-auto"
                    disabled={busy}
                  >
                    <DoorOpen className="size-4" />
                    კორპუსის გახსნა
                  </Button>
                }
              />
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>გავხსნათ „{building.name}“?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {/* ⚠️ `waitlistUids`, not `registrants`. The server texts
                        only those without an active or paused subscription, and
                        this is the screen where an admin judges the cost. A
                        number larger than the truth on a button that spends
                        money is worse than no number. */}
                    მოლოდინის სიაში მყოფი {waitlistUids.length} მსურველი მიიღებს
                    SMS-ს და შეძლებს გამოწერის გააქტიურებას. დარწმუნდით, რომ
                    აბონენტების სიმჭიდროვე მარშრუტს ამართლებს.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>ჯერ არა</AlertDialogCancel>
                  <AlertDialogAction onClick={() => flip("live")}>
                    გახსნა
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      )}

      {/* Inline compose: nudge everyone still on this building's waitlist. */}
      {canNotify && composing && (
        <div className="mt-3 grid gap-2 rounded-lg border bg-muted/40 p-3">
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold text-foreground tabular-nums">
              {waitlistUids.length}
            </span>{" "}
            მსურველი მიიღებს In-App შეტყობინებას მოლოდინის სიის პროგრესის შესახებ.
          </p>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            maxLength={280}
            className="w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={sending} onClick={sendWaitlist}>
              {sending ? "იგზავნება…" : "გაგზავნა"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={sending}
              onClick={() => setComposing(false)}
            >
              გაუქმება
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

