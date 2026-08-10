/**
 * Courier routing — pure geo helpers.
 *
 * A full TSP solver is over-engineering for a walking route of a handful of
 * buildings; a nearest-neighbor chain from the courier's location cuts idle
 * walking plenty ("Lazy but Robust").
 */
import type { Geo } from "@/types";

const EARTH_RADIUS_KM = 6371;

/** Great-circle distance between two points, in kilometers. */
export function haversineKm(a: Geo, b: Geo): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Human-friendly distance: "350 მ" / "1.2 კმ". */
export function formatDistance(km: number): string {
  return km < 1 ? `${Math.max(1, Math.round(km * 1000))} მ` : `${km.toFixed(1)} კმ`;
}

/**
 * How much further you actually walk than the crow flies.
 *
 * `haversineKm` measures through the air. Nobody walks through buildings, so
 * a straight line across a city block understates the walk by roughly a
 * third - the standard detour ratio for a dense street grid. Vake and
 * Saburtalo are exactly that.
 *
 * ⚠️ It is a correction, not a measurement, and it is deliberately shown with
 * a "~". Getting the real number needs a routing API and a bill; being
 * systematically 30% under is worse than being roughly right, because the
 * courier plans an evening around it.
 */
export const WALKING_DETOUR = 1.35;

/** Straight-line kilometres, corrected to what the legs will actually do. */
export function walkingKm(straightLineKm: number): number {
  return straightLineKm * WALKING_DETOUR;
}

/**
 * How many stops fit in one Google Maps link. The Maps URLs scheme takes a
 * destination plus a bounded list of waypoints; past that the link is refused
 * outright, so a long evening is truncated rather than lost.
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
 * ⚠️ Only coordinates go into this URL. No name, no flat number, no client.
 * The stop list is a set of building entrances - which is what a street
 * address already is - and everything that identifies a person stays in the
 * app. Keep it that way if this ever grows a second parameter.
 */
export function walkingRouteUrl(stops: Geo[]): string | null {
  if (stops.length === 0) return null;

  const capped = stops.slice(0, MAX_ROUTE_STOPS);
  const point = (g: Geo) => `${g.lat},${g.lng}`;
  const destination = capped[capped.length - 1];
  const waypoints = capped.slice(0, -1);

  // Built by hand rather than with URLSearchParams, which form-encodes the
  // comma inside a coordinate into %2C. Both forms are legal and Google reads
  // either, but a bare comma is what every coordinate link in the wild uses
  // and what the link looks like in a log. The pipe between waypoints is NOT
  // legal unescaped, so that one is encoded.
  const query = [
    "api=1",
    `destination=${point(destination)}`,
    "travelmode=walking",
    ...(waypoints.length > 0
      ? [`waypoints=${waypoints.map(point).join("%7C")}`]
      : []),
  ];
  return `https://www.google.com/maps/dir/?${query.join("&")}`;
}

/**
 * Order items as a nearest-neighbor chain.
 *
 * - Starts from `start` (courier's location) when given, otherwise from the
 *   first geo-located item in the input order.
 * - Items without coordinates keep their input order and go to the end.
 */
export function nearestNeighborOrder<T>(
  items: T[],
  getGeo: (item: T) => Geo | null,
  start?: Geo | null,
): T[] {
  const withGeo = items.filter((i) => getGeo(i) !== null);
  const withoutGeo = items.filter((i) => getGeo(i) === null);

  if (withGeo.length <= 1) return [...withGeo, ...withoutGeo];

  const remaining = [...withGeo];
  const ordered: T[] = [];
  let current: Geo;

  if (start) {
    current = start;
  } else {
    const first = remaining.shift()!;
    ordered.push(first);
    current = getGeo(first)!;
  }

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineKm(current, getGeo(remaining[i])!);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const [next] = remaining.splice(bestIdx, 1);
    ordered.push(next);
    current = getGeo(next)!;
  }

  return [...ordered, ...withoutGeo];
}
