//src/components/admin/BuildingsManager.tsx
"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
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

export function BuildingsManager() {
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!name.trim() || !address.trim()) {
      setFormError("სახელი და მისამართი აუცილებელია.");
      return;
    }
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      setFormError("კოორდინატები (lat/lng) რიცხვი უნდა იყოს.");
      return;
    }

    setSubmitting(true);
    try {
      await createBuilding({
        name: name.trim(),
        address: address.trim(),
        geo: { lat: latNum, lng: lngNum },
      });
      setName("");
      setAddress("");
      setLat("");
      setLng("");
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
            „სიმჭიდროვის“ გვერდიდან. კოორდინატები აუცილებელია კურიერის მარშრუტის
            (Clustering) ასაწყობად (მაგ. 41.71, 44.78).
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
                onChange={(e) => setName(e.target.value)}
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
            <div className="grid gap-2">
              <Label htmlFor="lat">Lat</Label>
              <Input
                id="lat"
                type="number"
                step="any"
                inputMode="decimal"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lng">Lng</Label>
              <Input
                id="lng"
                type="number"
                step="any"
                inputMode="decimal"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
              />
            </div>
            {formError && (
              <p className="text-sm text-destructive sm:col-span-2">{formError}</p>
            )}
            <div className="sm:col-span-2">
              <Button type="submit" disabled={submitting}>
                {submitting ? "ემატება…" : "დამატება"}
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
                        {b.geo.lat.toFixed(4)}, {b.geo.lng.toFixed(4)}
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
