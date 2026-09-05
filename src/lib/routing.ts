/**
 * Handing the courier's day to Google Maps.
 *
 * 🚶 Everything geometric that used to live here is gone as of 2026-09-05:
 * haversine distances, the 1.35 walking-detour factor, the nearest-neighbour
 * chain and the "1.2 km remaining" readout on the courier's screen. All of it
 * rested on coordinates placed by clicking a map, and the map is gone.
 *
 * The replacement is not an approximation of the old behaviour. A courier
 * walking the same ten doorways every morning learns the order in a week; what
 * they actually need is the list in a sane sequence and a link that opens all
 * of it at once. The sequence now comes from `@/lib/districts`: Vake, then
 * Saburtalo, and up the street inside each.
 */

/**
 * Google refuses a directions URL with too many waypoints, and silently: the
 * link opens on a route missing its tail rather than on an error.
 */
export const MAX_ROUTE_STOPS = 10;

/**
 * A Google Maps WALKING route through the given stops, in order.
 *
 * 🚶 `travelmode=walking` is the whole point of this function existing. The
 * link used to omit it, so Google planned by car: in Vake, where most streets
 * are one-way, that sends someone on foot the long way round a block they
 * could have crossed.
 *
 * No `origin`, so Google starts from wherever the phone is. That is always
 * more current than anything we could pass it.
 *
 * ⚠️ Takes ADDRESSES since 2026-09-05, where it used to take coordinates. For
 * a person on foot this is the better input anyway: Google resolves a street
 * address to the entrance, whereas a pin dropped in a courtyard resolves to the
 * courtyard.
 *
 * ⚠️ Only the street goes into this URL. No name, no flat number, no client.
 * The stop list is a set of building entrances, which is what a street address
 * already is, and everything that identifies a person stays in the app. Keep it
 * that way if this ever grows a second parameter.
 */
export function walkingRouteUrl(stops: string[]): string | null {
  const clean = stops.map((s) => s.trim()).filter(Boolean);
  if (clean.length === 0) return null;

  const capped = clean.slice(0, MAX_ROUTE_STOPS);
  // Tbilisi is appended so Google does not resolve a Georgian street name to
  // the same name in another city, which it will happily do for the short ones.
  const place = (s: string) => encodeURIComponent(`${s}, თბილისი`);
  const destination = capped[capped.length - 1];
  const waypoints = capped.slice(0, -1);

  const query = [
    "api=1",
    `destination=${place(destination)}`,
    "travelmode=walking",
    ...(waypoints.length > 0
      ? [`waypoints=${waypoints.map(place).join("%7C")}`]
      : []),
  ];
  return `https://www.google.com/maps/dir/?${query.join("&")}`;
}
