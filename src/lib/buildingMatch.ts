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
import type { Geo } from "@/types";
import { haversineKm } from "@/lib/routing";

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

export type DuplicateReason = "same-name" | "same-spot" | "similar-nearby";

export interface DuplicateHit<T> {
  building: T;
  reason: DuplicateReason;
  /** Metres between the two, when both have coordinates. */
  distanceM: number | null;
}

/**
 * Basically the same point. Deliberately tighter than the ~30m between two
 * entrances of one building, so a real second entrance never trips it.
 */
const SAME_SPOT_M = 15;
/** Close enough that a similar name is probably not a coincidence. */
const NEARBY_M = 300;

export const DUPLICATE_REASON_LABEL: Record<DuplicateReason, string> = {
  "same-name": "იგივე სახელი, სხვანაირად დაწერილი",
  "same-spot": "თითქმის იმავე ადგილას",
  "similar-nearby": "მსგავსი სახელი, ახლოს",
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
export function findDuplicates<T extends { id: string; name: string; geo?: Geo }>(
  candidate: { name: string; geo: Geo | null },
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

    const distanceM =
      candidate.geo && b.geo && typeof b.geo.lat === "number"
        ? Math.round(haversineKm(candidate.geo, b.geo) * 1000)
        : null;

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

    if (distanceM !== null && distanceM <= SAME_SPOT_M) {
      hits.push({ building: b, reason: "same-spot", distanceM });
      continue;
    }

    if (distanceM !== null && distanceM <= NEARBY_M) {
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
