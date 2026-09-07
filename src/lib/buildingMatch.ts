/**
 * Catching the same building entered twice.
 *
 * ⚠️ This exists because it already happened. The live database holds
 * "ვაჟა-ფშაველას 71" and "ვაჟა-ფშაველას გამზ. 71" as two separate buildings
 * 250m apart, and "ჭავჭავაძის 37, კორპ. A", "ჭავჭავაძის გამზ. 37, კორპ. A" and
 * "ჭავჭავაძის 37" as three. In an alphabetical table they look like different
 * addresses. They are not.
 *
 * This is expensive in a way that is easy to miss. The whole business rests on
 * counting neighbours per building: split one building into three records and
 * its twelve residents become 5, 4 and 3, none of them reaches the threshold,
 * and that location never opens. The map does not lose money. The duplicate
 * does.
 *
 * The residents' side of this was solved long ago: a client cannot create a
 * building at all, their free text becomes a lead and an admin turns it into
 * one clean record (founders' decision #3, enforced in firestore.rules). What
 * was never guarded is the admin's own hand, typing the same street two ways.
 *
 * Everything here only ever produces a WARNING. Two entrances of one building
 * really are two buildings, and no rule can tell that apart from a mistake, so
 * the human decides and the machine only points.
 */

/**
 * Words that say what KIND of road something is. They carry no identity: a
 * street is the same street whether or not somebody wrote "გამზირი" after it,
 * and that difference alone is what made ვაჟა-ფშაველას into two buildings.
 */
const ROAD_WORDS = new Set([
  "გამზირი",
  "გამზ",
  "ქუჩა",
  "ქუჩი",
  "ქ",
  "ჩიხი",
  "მოედანი",
  "მოედ",
  "შესახვევი",
  "კორპუსი",
  "კორპ",
  "სადარბაზო",
  "სად",
  "avenue",
  "ave",
  "street",
  "st",
  "block",
]);

import type { District } from "@/lib/districts";

/** Georgian letters, used to tell an initial apart from an entrance letter. */
const GEORGIAN = /^[Ⴀ-ჿ]+$/;

/** Words after which the next token names an entrance: "კორპ. B" → "b". */
const ENTRANCE_MARKERS = new Set([
  "კორპ",
  "კორპუსი",
  "სად",
  "სადარბაზო",
  "block",
]);

/** Split a name into lowercase word/number tokens. */
function tokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Which entrance a name points at, if it says.
 *
 * This is what keeps the check honest. "ჭავჭავაძის 37, კორპ. A" and
 * "ჭავჭავაძის 37, კორპ. B" stand 33m apart and share every word, so on
 * distance and wording alone they look exactly like a duplicate. They are not:
 * they are the two entrances the whole product is built around. When both names
 * name an entrance and the entrances differ, the admin has already said these
 * are different buildings, and nothing here should argue.
 *
 * Getting this wrong costs more than missing a duplicate. An admin who is
 * warned every single time they add a second entrance learns within a week to
 * click past the warning without reading it, and then it protects nothing.
 */
function entranceOf(name: string): string | null {
  const t = tokens(name);
  for (let i = 0; i < t.length - 1; i++) {
    if (ENTRANCE_MARKERS.has(t[i])) return t[i + 1];
  }
  return null;
}

/**
 * Reduce a building name to what actually identifies it.
 *
 * "ჭავჭავაძის 37, კორპ. A"      → "ჭავჭავაძის37a"
 * "ჭავჭავაძის გამზ. 37, კორპ. A" → "ჭავჭავაძის37a"   (the same building)
 * "ჭავჭავაძის 37, კორპ. B"      → "ჭავჭავაძის37b"   (a different one)
 *
 * Single Georgian letters are dropped as initials ("ი." for ილია). Single
 * LATIN letters are kept, because that is how entrances are labelled here and
 * dropping them would merge კორპ. A into კორპ. B, which would be a far worse
 * mistake than missing a duplicate.
 */
export function normalizeBuildingName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .filter((t) => !ROAD_WORDS.has(t))
    .filter((t) => !(t.length === 1 && GEORGIAN.test(t)))
    .join("");
}

/** Every number in a name: "ჭავჭავაძის 37, კორპ. 2" → ["37", "2"]. */
function numbersIn(name: string): string[] {
  return name.match(/\d+/g) ?? [];
}

/** Meaningful words: long enough to be a street name, not a road word. */
function keyWords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 5 && !ROAD_WORDS.has(t) && !/^\d+$/.test(t));
}

/**
 * Split a building request back into the two halves it was written from.
 *
 * `registerWithProfile` joins them itself - `${building} · ${flat}` - so this
 * is not address parsing, it is undoing a join we control.
 *
 * 🏢 Lives here, in the pure module, because BOTH sides need it: the admin form
 * that turns a request into a building, and the server route that texts an
 * admin about a new registration. It was a helper inside a `"use client"`
 * component until 2026-09-07, which meant the route could not reach it and
 * texted the whole string, flat number and all.
 *
 * A string with no separator predates the join, or was typed by hand: the whole
 * thing is treated as the building, which is the safe way round. A wrong
 * building name is visible and editable wherever it is shown; a flat number
 * silently promoted into a street name would not be.
 */
export function splitRequest(address: string): {
  building: string;
  unit: string;
} {
  const [building, ...rest] = address.split("·");
  return { building: building.trim(), unit: rest.join("·").trim() };
}

export type DuplicateReason = "same-name" | "same-spot" | "similar-nearby";

export interface DuplicateHit<T> {
  building: T;
  reason: DuplicateReason;
  /** Metres between the two, when both have coordinates. */
  distanceM: number | null;
}

/* 15m and 300m thresholds stood here until 2026-09-05, for "basically the
   same point" and "close enough that a similar name is not a coincidence".
   They measured coordinates, which buildings no longer carry. */

export const DUPLICATE_REASON_LABEL: Record<DuplicateReason, string> = {
  "same-name": "იგივე სახელი, სხვანაირად დაწერილი",
  "same-spot": "თითქმის იმავე ადგილას",
  "similar-nearby": "მსგავსი სახელი, იმავე უბანში",
};

/**
 * Existing buildings that might be the same as the one being described.
 *
 * Three independent signals, because neither one alone is enough. Distance
 * cannot catch the ჭავჭავაძის pair, whose two records sit 1.5km apart because
 * one of them was mistyped. A name check cannot catch the same address written
 * in two languages. So both run, plus a weaker "similar name AND nearby" for
 * the cases where a first name is spelled out in one record and not the other.
 */
export function findDuplicates<T extends { id: string; name: string; district?: District }>(
  candidate: { name: string; district?: District },
  existing: T[],
  /** Ignored when editing a building, so it cannot match itself. */
  excludeId?: string,
): DuplicateHit<T>[] {
  const key = normalizeBuildingName(candidate.name);
  const entrance = entranceOf(candidate.name);
  const nums = numbersIn(candidate.name);
  const words = keyWords(candidate.name);
  const hits: DuplicateHit<T>[] = [];

  for (const b of existing) {
    if (b.id === excludeId) continue;

    // ⚠️ Coordinates were the second signal here until 2026-09-05: two
    // records within a few metres of each other were almost certainly one
    // building. The map that produced them is gone, so this is now a name
    // check alone. It catches less, and that is the honest trade: it never
    // blocked a save anyway, it only ever asked "did you mean this one?".
    const distanceM = null;

    // Identical once road words are stripped. The strongest signal there is,
    // and it holds at any distance: the pair that started all this described
    // one entrance while sitting 1.5km apart, because one was mistyped.
    if (key.length > 0 && normalizeBuildingName(b.name) === key) {
      hits.push({ building: b, reason: "same-name", distanceM });
      continue;
    }

    // Two named entrances that are not the same entrance. The admin has said
    // these are different buildings; believe them and say nothing.
    const otherEntrance = entranceOf(b.name);
    if (entrance && otherEntrance && entrance !== otherEntrance) continue;

    // 🏙️ The district stands in for distance since 2026-09-05.
    //
    // The rule it replaces was "similar name AND within a few hundred
    // metres", and the point of the second half was to tell a real duplicate
    // apart from two genuinely different streets that happen to share a word.
    // A district does the same job at a coarser grain: same district is not
    // proof, but different districts is proof enough of the opposite, and
    // this check never blocked a save. It asks a question.
    //
    // When either side has no district we still ask, because a missing field
    // is not evidence that they are different.
    const sameArea =
      !candidate.district || !b.district || candidate.district === b.district;
    if (sameArea) {
      const otherNums = numbersIn(b.name);
      const otherWords = keyWords(b.name);
      const sharesNumber = nums.some((n) => otherNums.includes(n));
      const sharesWord = words.some((w) => otherWords.includes(w));
      if (sharesNumber && sharesWord) {
        hits.push({ building: b, reason: "similar-nearby", distanceM });
      }
    }
  }

  return hits;
}
