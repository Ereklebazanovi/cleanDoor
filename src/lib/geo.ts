/**
 * Coordinates, and what to do when they are wrong.
 *
 * ⚠️ This exists because of a real document. A building called "ჭავჭავაძის 37"
 * was saved with `geo: { lat: 41, lng: 44 }`: somebody typed the whole degrees
 * into the admin form and left the decimals off. That point is near the
 * Armenian border, and because the map fits its camera around every building it
 * is given, one typo pulled the view out to the whole South Caucasus and made
 * the other fourteen buildings invisible specks.
 *
 * So a coordinate outside the city is treated exactly like a missing one:
 * dropped from the map, and counted out loud underneath it. Never silently,
 * because a building missing from a density picture is a building that never
 * gets opened.
 */
import type { Geo } from "@/types";

/**
 * Generous bounds around Tbilisi. The service is Vake and Saburtalo, so this is
 * far wider than the business needs; it is here to catch typos and swapped
 * lat/lng, not to police the map. Widen it the day Clean Door opens in another
 * city, and nothing else has to change.
 */
export const TBILISI_BOUNDS = {
  minLat: 41.6,
  maxLat: 41.9,
  minLng: 44.6,
  maxLng: 45.05,
} as const;

/** Centre of Tbilisi, for the empty case. */
export const TBILISI_CENTER: [number, number] = [41.7151, 44.7671];

/**
 * A usable point, or `null` if the document cannot be placed. Callers are
 * expected to count the nulls and say so, not to drop them quietly.
 */
export function usableGeo(geo: Geo | undefined | null): Geo | null {
  if (!geo) return null;
  const { lat, lng } = geo;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < TBILISI_BOUNDS.minLat || lat > TBILISI_BOUNDS.maxLat) return null;
  if (lng < TBILISI_BOUNDS.minLng || lng > TBILISI_BOUNDS.maxLng) return null;
  return { lat, lng };
}
