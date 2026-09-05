"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  findDuplicates,
  DUPLICATE_REASON_LABEL,
  type DuplicateHit,
} from "@/lib/buildingMatch";
import { createBuilding, type BuildingWithId } from "@/lib/buildings";
import { DISTRICTS, DISTRICT_LABEL, type District } from "@/lib/districts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Add a building. Two fields, and that is the whole form.
 *
 * 🗺️ It asked for three until 2026-09-05: a name, an address, and a point
 * placed on a Leaflet map. The name and the address were the same street
 * written twice, and the map has gone entirely: the tile provider began asking
 * for an API key, and an admin dropping a pin had no way to check what they had
 * dropped, which is how this database once acquired a building near the
 * Armenian border.
 *
 * The courier's day is now ordered by district and street, which is what a
 * person would have said out loud in the first place.
 */
export function BuildingForm({ buildings }: { buildings: BuildingWithId[] }) {
  const [address, setAddress] = useState("");
  const [district, setDistrict] = useState<District>("vake");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Set when saving is held pending a "yes, they really are different". */
  const [confirmed, setConfirmed] = useState(false);

  /** Live, as the admin types: what in the list already looks like this. */
  const duplicates: DuplicateHit<BuildingWithId>[] = useMemo(
    () =>
      address.trim().length === 0
        ? []
        : findDuplicates({ name: address.trim() }, buildings),
    [address, buildings],
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const value = address.trim();
    if (!value) {
      setError("მისამართი აუცილებელია.");
      return;
    }
    // Warn once, then let them through. Two entrances of one building really
    // are two buildings, and no rule can tell that from a typo.
    if (duplicates.length > 0 && !confirmed) {
      setConfirmed(true);
      return;
    }

    setSubmitting(true);
    try {
      // One value into both fields. `name` is what every screen displays and
      // `address` is what the route is sorted by; asking a person to type the
      // same street twice only creates two versions of it.
      await createBuilding({ name: value, address: value, district });
      setAddress("");
      setConfirmed(false);
      toast.success("კორპუსი დაემატა. ის ჯერ დახურულია.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "დამატება ვერ მოხერხდა.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <h2 className="font-heading text-lg tracking-tight">ახალი კორპუსი</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        ახალი კორპუსი ემატება დახურულ რეჟიმში: მაცხოვრებლები ჯერ მოლოდინის სიაში
        ჩადგებიან. გახსნა ზემოთ, სიიდან ხდება.
      </p>

      <form onSubmit={onSubmit} className="mt-4 grid gap-4 sm:max-w-lg">
        <div className="grid gap-2">
          <Label htmlFor="address">მისამართი</Label>
          <Input
            id="address"
            placeholder="ყაზბეგის 15"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setConfirmed(false);
            }}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="district">უბანი</Label>
          <select
            id="district"
            value={district}
            onChange={(e) => setDistrict(e.target.value as District)}
            className="flex h-11 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {DISTRICTS.map((d) => (
              <option key={d} value={d}>
                {DISTRICT_LABEL[d]}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            კურიერის მარშრუტი უბნების მიხედვით ლაგდება, შემდეგ ქუჩის მიხედვით.
          </p>
        </div>

        {duplicates.length > 0 && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
            <p className="font-medium">მსგავსი კორპუსი უკვე არსებობს:</p>
            <ul className="mt-1 grid gap-0.5 text-muted-foreground">
              {duplicates.map((h) => (
                <li key={h.building.id}>
                  {h.building.name}{" "}
                  <span className="text-xs">
                    ({DUPLICATE_REASON_LABEL[h.reason]})
                  </span>
                </li>
              ))}
            </ul>
            {confirmed && (
              <p className="mt-2 font-medium">
                თუ ეს მართლა სხვა კორპუსია, დააჭირეთ ისევ.
              </p>
            )}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div>
          <Button type="submit" className="h-11" disabled={submitting}>
            {submitting ? "ემატება…" : "დამატება"}
          </Button>
        </div>
      </form>
    </div>
  );
}
