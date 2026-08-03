//src/components/admin/BuildingsManager.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Building2, MapPin, TriangleAlert } from "lucide-react";
import { BuildingMap, type MapBuilding } from "@/components/map/BuildingMap";
import { MapLegend } from "@/components/map/MapLegend";
import { usableGeo } from "@/lib/geo";
import {
  findDuplicates,
  DUPLICATE_REASON_LABEL,
  type DuplicateHit,
} from "@/lib/buildingMatch";
import {
  subscribeBuildings,
  createBuilding,
  deleteBuilding,
  isBuildingLive,
  type BuildingWithId,
} from "@/lib/buildings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * Warns that this looks like a building the list already has.
 *
 * Never blocks. Two entrances of one building are two buildings, and nothing
 * here can tell that apart from the same address typed twice, so it says what
 * it noticed and leaves the decision with the person who knows the street.
 */
function DuplicateWarning({
  hits,
  confirmed,
}: {
  hits: DuplicateHit<BuildingWithId>[];
  confirmed: boolean;
}) {
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 sm:col-span-2">
      <p className="flex items-center gap-2 text-sm font-medium">
        <TriangleAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        {hits.length === 1
          ? "ერთი მსგავსი კორპუსი უკვე არსებობს"
          : `${hits.length} მსგავსი კორპუსი უკვე არსებობს`}
      </p>
      <ul className="mt-2 grid gap-1.5">
        {hits.map((h) => (
          <li key={h.building.id} className="text-sm">
            <span className="font-medium">{h.building.name}</span>
            <span className="text-muted-foreground">
              {" · "}
              {DUPLICATE_REASON_LABEL[h.reason]}
              {h.distanceM !== null && ` · ${h.distanceM} მ`}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        თუ ეს იმავე შენობის მეორე სადარბაზოა, დამატება სწორია. თუ იგივე
        მისამართია სხვანაირად დაწერილი, არ დაამატოთ: ერთი კორპუსის ორად გაყოფა
        მეზობლებსაც ორად ყოფს და ლოკაცია ზღვარს ვეღარ მიაღწევს.
      </p>
      {confirmed && (
        <p className="mt-2 text-xs font-medium">
          ღილაკი ახლა მაინც დაამატებს.
        </p>
      )}
    </div>
  );
}

export function BuildingsManager() {
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  /**
   * The point, placed by clicking the map rather than typed.
   *
   * ⚠️ Typing is exactly how the live database ended up with a building at
   * `lat: 41, lng: 44`: whole degrees, decimals left off, and nothing on screen
   * to show that the pin had landed near the Armenian border. Two numbers in a
   * text box cannot be checked by the person entering them. A pin can.
   */
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Set when saving is blocked pending a "yes, they really are different". */
  const [confirmDupes, setConfirmDupes] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeBuildings(
      (list) => {
        setBuildings(list);
        setLoading(false);
      },
      (err) => {
        setListError(err.message);
        setLoading(false);
      },
    );
    return () => unsubscribe();
  }, []);

  /** Existing buildings drawn under the pin being placed, for context. */
  const mapBuildings = useMemo<MapBuilding[]>(
    () =>
      buildings.flatMap((b) => {
        const geo = usableGeo(b.geo);
        if (!geo) return [];
        return [
          {
            id: b.id,
            name: b.name,
            address: b.address,
            lat: geo.lat,
            lng: geo.lng,
            status: isBuildingLive(b) ? ("live" as const) : ("forming" as const),
            count: 0,
            // This page knows nothing about subscriber counts, so it shows the
            // two states its own table shows: აქტიური (emerald) and იკრიბება
            // (amber). Same colours, same words, one row apart.
            tone: isBuildingLive(b) ? ("healthy" as const) : ("forming" as const),
          },
        ];
      }),
    [buildings],
  );

  /** Live, as the admin types: what already in the list looks like this one. */
  const duplicates = useMemo(
    () =>
      name.trim().length === 0 && !point
        ? []
        : findDuplicates({ name: name.trim(), geo: point }, buildings),
    [name, point, buildings],
  );

  /* Buildings that already collide with each other. Shown on the rows, because
     the ones that caused this were created long before the check existed and
     nothing would ever surface them otherwise. */
  const existingDupeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const b of buildings) {
      const geo = usableGeo(b.geo);
      const hits = findDuplicates({ name: b.name, geo: geo ?? null }, buildings, b.id);
      if (hits.length > 0) {
        ids.add(b.id);
        for (const h of hits) ids.add(h.building.id);
      }
    }
    return ids;
  }, [buildings]);

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!name.trim() || !address.trim()) {
      setFormError("სახელი და მისამართი აუცილებელია.");
      return;
    }
    if (!point) {
      setFormError("მონიშნეთ კორპუსი რუკაზე.");
      return;
    }
    // Warn once, then let the admin through. Two entrances of one building are
    // genuinely two buildings and no rule can tell that from a mistake.
    if (duplicates.length > 0 && !confirmDupes) {
      setConfirmDupes(true);
      setFormError(null);
      return;
    }

    setSubmitting(true);
    try {
      await createBuilding({
        name: name.trim(),
        address: address.trim(),
        geo: point,
      });
      setName("");
      setAddress("");
      setPoint(null);
      setConfirmDupes(false);
      toast.success("კორპუსი დაემატა.");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "დამატება ვერ მოხერხდა.");
    } finally {
      setSubmitting(false);
    }
  }

  async function onDelete(b: BuildingWithId) {
    try {
      await deleteBuilding(b.id);
      toast.success(`„${b.name}" წაიშალა.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "წაშლა ვერ მოხერხდა.");
    }
  }

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">ახალი კორპუსი</CardTitle>
          <CardDescription>
            ახალი კორპუსი ემატება „მოლოდინის რეჟიმში“. მისი გააქტიურება ხდება
            „სიმჭიდროვის“ გვერდიდან. მდებარეობა რუკაზე მოინიშნება: სწორედ ის
            აჯგუფებს მეზობლებს და წყვეტს, ლოკაცია გასახსნელად მზადაა თუ არა.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onAdd} className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="name">სახელი</Label>
              <Input
                id="name"
                placeholder="ჭავჭავაძის 37, კორპ. A"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setConfirmDupes(false);
                }}
              />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="address">მისამართი</Label>
              <Input
                id="address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label>მდებარეობა</Label>
              <div className="h-80">
                <BuildingMap
                  buildings={mapBuildings}
                  mode="select"
                  theme="light"
                  onPlace={(p) => {
                    setPoint(p);
                    setConfirmDupes(false);
                  }}
                  draft={point}
                />
              </div>
              <MapLegend tones={["healthy", "forming"]} withDraft />
              <p className="text-xs text-muted-foreground">
                {point ? (
                  <span className="tabular-nums">
                    მონიშნულია: {point.lat.toFixed(5)}, {point.lng.toFixed(5)}.
                    სხვა ადგილას დააჭირეთ გადასატანად.
                  </span>
                ) : (
                  "დააჭირეთ რუკაზე იმ შენობას, სადაც კორპუსი დგას. დანარჩენი წრეები უკვე დამატებული კორპუსებია."
                )}
              </p>
            </div>

            {duplicates.length > 0 && (
              <DuplicateWarning hits={duplicates} confirmed={confirmDupes} />
            )}

            {formError && (
              <p className="text-sm text-destructive sm:col-span-2">{formError}</p>
            )}
            <div className="sm:col-span-2">
              <Button type="submit" disabled={submitting}>
                {submitting
                  ? "ემატება…"
                  : duplicates.length > 0 && !confirmDupes
                    ? "შემოწმება"
                    : duplicates.length > 0
                      ? "მაინც დამატება"
                      : "დამატება"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            კორპუსები {!loading && `(${buildings.length})`}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="grid gap-2">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : listError ? (
            <p className="text-sm text-destructive">{listError}</p>
          ) : buildings.length === 0 ? (
            <p className="text-sm text-muted-foreground">კორპუსები ჯერ არ არის.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="[&>th]:text-xs [&>th]:font-medium [&>th]:uppercase [&>th]:tracking-wider [&>th]:text-muted-foreground">
                    <TableHead>სახელი</TableHead>
                    <TableHead>სტატუსი</TableHead>
                    <TableHead>მისამართი</TableHead>
                    <TableHead>Geo</TableHead>
                    <TableHead className="w-0" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {buildings.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="font-medium">
                        <span className="flex items-center gap-2.5">
                          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
                            <Building2 className="size-3.5" />
                          </span>
                          {b.name}
                          {existingDupeIds.has(b.id) && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                              title="ამ სიაში სხვა ჩანაწერიც ჰგავს ამას"
                            >
                              <TriangleAlert className="size-3" />
                              დუბლიკატი?
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>
                        {isBuildingLive(b) ? (
                          <span className="inline-block rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            აქტიური
                          </span>
                        ) : (
                          <span className="inline-block rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                            იკრიბება
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {b.address}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                        {usableGeo(b.geo) ? (
                          `${b.geo.lat.toFixed(4)}, ${b.geo.lng.toFixed(4)}`
                        ) : (
                          <span className="inline-flex items-center gap-1 font-sans text-destructive">
                            <MapPin className="size-3" />
                            თბილისის გარეთ
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <AlertDialog>
                          <AlertDialogTrigger
                            render={
                              <Button variant="ghost" size="sm">
                                წაშლა
                              </Button>
                            }
                          />
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                წავშალოთ „{b.name}“?
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                წაშლის შემთხვევაში, ამ კორპუსზე მიბმული აბონენტები
                                ვეღარ შეძლებენ მის არჩევას. ეს მოქმედება შეუქცევადია.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                              <AlertDialogAction onClick={() => onDelete(b)}>
                                წაშლა
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
