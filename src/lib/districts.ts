/**
 * The two districts we serve, and how a courier's day is ordered without a map.
 *
 * 🗺️ Replaced coordinates on 2026-09-05. Buildings used to carry a lat/lng
 * placed by clicking a Leaflet map, which ordered the route by nearest
 * neighbour and drew distances on the courier's screen. It went for three
 * reasons, in ascending order of importance: the tile provider started
 * demanding an API key and the map broke; an admin placing a pin could not
 * check what they had placed, which is how this database once acquired a
 * building near the Armenian border; and a courier walking the same ten
 * doorways every morning learns the order in a week and never needs it again.
 *
 * What replaced it is what a person would say out loud: do Vake, then
 * Saburtalo, and within each go up the street in order.
 */
import type { Building } from "@/types";

/** Vake and Saburtalo, which is the whole service area. */
export type District = "vake" | "saburtalo";

export const DISTRICTS: District[] = ["vake", "saburtalo"];

export const DISTRICT_LABEL: Record<District, string> = {
  vake: "ვაკე",
  saburtalo: "საბურთალო",
};

/** Shown where a building predates the field and has no district yet. */
export const NO_DISTRICT_LABEL = "უბანი მითითებული არ არის";

/**
 * Sort key for one building: its district first, then its address.
 *
 * Buildings with no district sort LAST rather than first. A missing district is
 * an incomplete record, and an incomplete record at the top of a courier's
 * route is a walk in the wrong direction before the day has started.
 */
function sortKey(b: Pick<Building, "district" | "address" | "name">): string {
  const rank = b.district ? DISTRICTS.indexOf(b.district) : DISTRICTS.length;
  return `${rank}\u0000${(b.address || b.name || "").trim()}`;
}

/**
 * Order buildings the way the day is actually walked: one district at a time,
 * and up the street inside each.
 *
 * Georgian is compared with `localeCompare` rather than `<`, which orders by
 * code point and puts "ჭავჭავაძის" in a place no Georgian speaker expects.
 */
export function orderByDistrictAndStreet<T>(
  items: T[],
  getBuilding: (item: T) => Pick<Building, "district" | "address" | "name"> | null,
): T[] {
  return [...items].sort((a, b) => {
    const ba = getBuilding(a);
    const bb = getBuilding(b);
    // A stop whose building has been deleted keeps its place rather than
    // jumping the queue: the courier still has to be told about it.
    if (!ba || !bb) return 0;
    const ka = sortKey(ba);
    const kb = sortKey(bb);
    // Split so the rank compares numerically and only the street goes through
    // the collator; comparing the joined string would sort "10" before "2".
    const [ra, sa] = ka.split("\u0000");
    const [rb, sb] = kb.split("\u0000");
    if (ra !== rb) return Number(ra) - Number(rb);
    return sa.localeCompare(sb, "ka");
  });
}
