"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { registerWithProfile, authErrorMessage } from "@/lib/auth";
import { getBuildings, isBuildingLive, type BuildingWithId } from "@/lib/buildings";
import { BuildingPicker } from "@/components/map/BuildingPicker";
import type { MapBuilding } from "@/components/map/BuildingMap";
import { usableGeo } from "@/lib/geo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Select value meaning "not on the list". Prefixed so it can never collide
 * with a Firestore document id.
 */
const OTHER = "__other__";

export default function RegisterPage() {
  const router = useRouter();
  const { firebaseUser, loading } = useAuth();

  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [loadingBuildings, setLoadingBuildings] = useState(true);
  const [counts, setCounts] = useState<Record<string, number>>({});

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [buildingId, setBuildingId] = useState("");
  /**
   * Sentinel for "my building is not on the list". Not a building id, and it
   * never becomes one: picking it swaps the select for a free-text field whose
   * contents go to the admin as a lead.
   */
  const [requestedBuilding, setRequestedBuilding] = useState("");
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && firebaseUser) router.replace("/dashboard");
  }, [loading, firebaseUser, router]);

  useEffect(() => {
    getBuildings()
      .then(setBuildings)
      .catch(() => setError("კორპუსების ჩატვირთვა ვერ მოხერხდა."))
      .finally(() => setLoadingBuildings(false));
  }, []);

  /**
   * Neighbour counts for the map's social proof.
   *
   * This has to come from the server. Security Rules forbid reading or counting
   * `users` (a neighbour's identity is private) and this page runs before the
   * visitor has an account at all, so there is nothing to count with. The route
   * returns one integer per building and nothing else.
   *
   * Best-effort on purpose: if it fails the map still works, the pins simply
   * carry no numbers. Registration must never be blocked by a nicety.
   */
  useEffect(() => {
    let alive = true;
    fetch("/api/buildings/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { counts?: Record<string, number> } | null) => {
        if (alive && data?.counts) setCounts(data.counts);
      })
      .catch(() => {
        /* silent: the map is still usable without the numbers */
      });
    return () => {
      alive = false;
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await registerWithProfile({
        email,
        password,
        name,
        phone,
        // A requested building leaves `buildingId` empty until an admin
        // creates the real record and links this account to it.
        buildingId: requesting ? "" : buildingId,
        address,
        requestedBuilding: requesting ? requestedBuilding : undefined,
      });
      // New accounts are always plain users → straight to the portal.
      router.replace("/portal");
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  /* Only buildings we can place (see `usableGeo`: one bad coordinate is enough
     to pull the camera out to the whole Caucasus). Anything dropped here stays
     in the dropdown below, so nobody ever loses the ability to register because
     an address was mistyped in the admin panel. */
  const mapBuildings = useMemo<MapBuilding[]>(
    () =>
      buildings.flatMap((b) => {
        const point = usableGeo(b.geo);
        if (!point) return [];
        return [
          {
            id: b.id,
            name: b.name,
            address: b.address,
            lat: point.lat,
            lng: point.lng,
            status: isBuildingLive(b) ? "live" : "forming",
            count: counts[b.id] ?? 0,
          },
        ];
      }),
    [buildings, counts],
  );

  const noBuildings = !loadingBuildings && buildings.length === 0;
  const requesting = buildingId === OTHER;
  const selectedBuilding = buildings.find((b) => b.id === buildingId);
  const selectedForming = !!selectedBuilding && !isBuildingLive(selectedBuilding);

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="font-heading text-2xl tracking-tight">
          რეგისტრაცია
        </CardTitle>
        <CardDescription>გაიარეთ რეგისტრაცია სერვისის მისაღებად.</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="name">სახელი და გვარი</Label>
            <Input id="name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="phone">საკონტაქტო ნომერი</Label>
            <Input
              id="phone"
              type="tel"
              autoComplete="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="building">კორპუსი</Label>
            <select
              id="building"
              required
              value={buildingId}
              onChange={(e) => setBuildingId(e.target.value)}
              disabled={loadingBuildings}
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="" disabled>
                {loadingBuildings ? "მონაცემები იტვირთება…" : "აირჩიეთ კორპუსი"}
              </option>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {isBuildingLive(b) ? "" : " · მოლოდინის რეჟიმი"}
                </option>
              ))}
              <option value={OTHER}>ჩემი კორპუსი სიაში არ არის</option>
            </select>
            {mapBuildings.length > 0 && (
              <BuildingPicker
                buildings={mapBuildings}
                value={requesting ? "" : buildingId}
                onChange={setBuildingId}
                disabled={loadingBuildings}
              />
            )}
            {noBuildings && (
              <p className="text-xs text-muted-foreground">
                ჯერ კორპუსები არ არის დამატებული, მაგრამ მისამართის დატოვება
                მაინც შეგიძლიათ.
              </p>
            )}
            {requesting && (
              <div className="grid gap-2">
                <Label htmlFor="requested">თქვენი კორპუსის მისამართი</Label>
                <Input
                  id="requested"
                  required
                  placeholder="მაგ. ჭავჭავაძის გამზირი 37"
                  value={requestedBuilding}
                  onChange={(e) => setRequestedBuilding(e.target.value)}
                />
                <p className="rounded-md bg-primary/10 px-3 py-2 text-xs text-foreground">
                  მისამართს ვამოწმებთ და კორპუსს ხელით ვამატებთ, რომ სიაში
                  დუბლიკატები არ გაჩნდეს. დამატებისთანავე მიიღებთ შეტყობინებას.
                </p>
              </div>
            )}
            {selectedForming && (
              <p className="rounded-md bg-primary/10 px-3 py-2 text-xs text-foreground">
                ამ კორპუსში სერვისი ჯერ არ არის აქტიური. თქვენ დაემატებით მოლოდინის სიაში
                და კორპუსის გააქტიურებისთანავე მიიღებთ შეტყობინებას.
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="address">ბინა / სადარბაზო</Label>
            <Input
              id="address"
              placeholder="მაგ. სად. 2, ბ. 15"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="email">ელ. ფოსტა</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">პაროლი (მინ. 6 სიმბოლო)</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </CardContent>
        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting
              ? "მუშავდება…"
              : requesting
                ? "მისამართის გაგზავნა"
                : selectedForming
                  ? "მოლოდინის სიაში შეერთება"
                  : "რეგისტრაცია"}
          </Button>
          <p className="text-sm text-muted-foreground">
            უკვე გაქვთ ანგარიში?{" "}
            <Link href="/login" className="font-medium text-foreground underline">
              შესვლა
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
