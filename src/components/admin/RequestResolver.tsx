"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  findDuplicates,
  DUPLICATE_REASON_LABEL,
  type DuplicateHit,
} from "@/lib/buildingMatch";
import {
  createBuilding,
  isBuildingLive,
  type BuildingWithId,
} from "@/lib/buildings";
import { updateUserBuilding } from "@/lib/users";
import { DISTRICTS, DISTRICT_LABEL, type District } from "@/lib/districts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** The option value standing for "none of these, make a new one". */
const NEW = "__new__";

/**
 * Split what the client typed back into the two halves it was written from.
 *
 * `registerWithProfile` joins them itself - `${building} · ${flat}` - so this
 * is not address parsing, it is undoing a join we control. The building half is
 * the only part that becomes a `buildings` record; the flat stays on the
 * person, where it already is.
 *
 * A string with no separator predates the join, or was typed by hand: the whole
 * thing is treated as the building, which is the safe way round. A wrong
 * building name is visible and editable in the field below; a flat number
 * silently promoted into a street name would not be.
 */
export function splitRequest(address: string): { building: string; unit: string } {
  const [building, ...rest] = address.split("·");
  return { building: building.trim(), unit: rest.join("·").trim() };
}

/**
 * Turn one "my building is not on the list" request into a real building and a
 * linked account, without leaving the row it is written on.
 *
 * 🏢 Replaces a three-screen errand that a founder correctly called absurd:
 * read the address here, remember it, walk to /admin/buildings, retype it from
 * memory, walk to /admin/users, find the person, pick the building. Four
 * chances to mistype an address and one to link the wrong person.
 *
 * The address stays ON SCREEN above this form the entire time, which is the
 * point. Nothing has to be memorised because nothing scrolls away.
 *
 * ── Why it still asks two questions ────────────────────────────────────────
 *
 * It is not a single blind button, and deliberately. Two things genuinely need
 * a human, and both were raised by the founders before a line of this was
 * written:
 *
 *   · WHICH BUILDING. Ten neighbours will type one address ten ways. The
 *     existing buildings are therefore in the same list as "create a new one",
 *     with `findDuplicates` flagging near-matches, so the ordinary answer for
 *     the second neighbour of an already-known building is to pick it rather
 *     than to mint a duplicate. This is the single most valuable thing on the
 *     screen: duplicates are cheap to make and expensive to live with, because
 *     residents split across two records never count as neighbours.
 *
 *   · WHICH DISTRICT. Nothing in "აბაშიძის 5" says Vake or Saburtalo, and the
 *     courier's whole route is ordered by it. Guessing would put somebody at
 *     the wrong end of a walk.
 *
 * What it does NOT do is open the building. That sends an SMS to every waiting
 * neighbour, it costs money, and it has its own confirmation on
 * /admin/buildings. Creating and opening are different decisions and a founder
 * must not make the second one by accident while making the first.
 */
export function RequestResolver({
  requestedAddress,
  userId,
  buildings,
  onDone,
}: {
  requestedAddress: string;
  userId: string;
  buildings: BuildingWithId[];
  onDone?: () => void;
}) {
  const suggested = splitRequest(requestedAddress).building;

  const [choice, setChoice] = useState<string>(NEW);
  const [name, setName] = useState(suggested);
  const [district, setDistrict] = useState<District>("vake");
  const [busy, setBusy] = useState(false);

  const creating = choice === NEW;

  /** What in the list already looks like this, as the admin edits the name. */
  const duplicates: DuplicateHit<BuildingWithId>[] = useMemo(
    () =>
      !creating || name.trim().length === 0
        ? []
        : findDuplicates({ name: name.trim(), district }, buildings),
    [creating, name, district, buildings],
  );

  async function onSubmit() {
    const value = name.trim();
    if (creating && !value) {
      toast.error("მისამართი ცარიელია.");
      return;
    }
    setBusy(true);
    try {
      // One value into both fields, exactly as `BuildingForm` does: `name` is
      // what every screen displays, `address` is what the route sorts by, and
      // asking for the same street twice only creates two versions of it.
      const buildingId = creating
        ? await createBuilding({ name: value, address: value, district })
        : choice;

      await updateUserBuilding(userId, buildingId);

      // 🚪 The next step is named, because there IS one and it is not obvious.
      // A new building starts closed by the waitlist model, so the client is
      // linked but still not servable; without this the admin would fix one
      // dead end and land in another. /admin then carries the same reminder as
      // its own row, so nothing depends on having read a toast.
      toast.success(
        creating
          ? `„${value}“ დაემატა და აბონენტი მიება. კორპუსი ჯერ დახურულია: გასახსნელად გადადით კორპუსების გვერდზე.`
          : `აბონენტი მიება: „${buildings.find((b) => b.id === choice)?.name}“.`,
      );
      onDone?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 grid gap-3 border-t pt-3">
      <div className="grid gap-1.5">
        <Label htmlFor={`target-${userId}`}>რომელ კორპუსს ეკუთვნის?</Label>
        <select
          id={`target-${userId}`}
          value={choice}
          disabled={busy}
          onChange={(e) => setChoice(e.target.value)}
          className="h-11 rounded-md border bg-background px-2 text-sm"
        >
          {/* First, because for a brand new address it is the answer. The
              existing buildings sit under it so that the SECOND neighbour of
              a known address is one tap away from the right record. */}
          <option value={NEW}>ახალი კორპუსი</option>
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
              {isBuildingLive(b) ? "" : " (დახურული)"}
            </option>
          ))}
        </select>
      </div>

      {creating && (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor={`name-${userId}`}>კორპუსის მისამართი</Label>
            {/* Prefilled from what the client typed, and editable, because
                what they typed is a guess at a street name and not a record.
                "ჭავჭავაძე 37" becomes "ჭავჭავაძის გამზ. 37" here, once, by
                the one person who knows which is right. */}
            <Input
              id={`name-${userId}`}
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
              placeholder="მაგ: აბაშიძის 5"
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor={`district-${userId}`}>უბანი</Label>
            <select
              id={`district-${userId}`}
              value={district}
              disabled={busy}
              onChange={(e) => setDistrict(e.target.value as District)}
              className="h-11 rounded-md border bg-background px-2 text-sm"
            >
              {DISTRICTS.map((d) => (
                <option key={d} value={d}>
                  {DISTRICT_LABEL[d]}
                </option>
              ))}
            </select>
          </div>

          {/* ⚠️ The duplicate warning is the reason this is a form and not a
              one-tap button. It does not block: two entrances of one building
              really are two buildings, and no rule tells that from a typo. */}
          {duplicates.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-500/5 px-3 py-2 text-sm">
              <p className="font-medium text-amber-800 dark:text-amber-300">
                სიაში მსგავსი უკვე არის:
              </p>
              <ul className="mt-1 grid gap-0.5 text-muted-foreground">
                {duplicates.map((d) => (
                  <li key={d.building.id}>
                    {d.building.name}{" "}
                    <span className="text-xs">
                      ({DUPLICATE_REASON_LABEL[d.reason]})
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-xs text-muted-foreground">
                თუ ეს იგივე კორპუსია, ზემოთ სიიდან აირჩიეთ ახლის შექმნის
                ნაცვლად.
              </p>
            </div>
          )}
        </>
      )}

      <div className="flex flex-wrap gap-2">
        <Button className="h-11" disabled={busy} onClick={onSubmit}>
          {busy ? "…" : creating ? "დამატება და მიბმა" : "მიბმა"}
        </Button>
        {onDone && (
          <Button
            variant="ghost"
            className="h-11"
            disabled={busy}
            onClick={onDone}
          >
            გაუქმება
          </Button>
        )}
      </div>
    </div>
  );
}
