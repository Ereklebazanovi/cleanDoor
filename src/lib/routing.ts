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
