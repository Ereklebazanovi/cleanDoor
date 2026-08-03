/**
 * The colours a pin can carry, and what each one means.
 *
 * ⚠️ Deliberately NOT monochrome, and that is a correction. The brand is
 * monochrome and the landing page should stay that way, but this is an admin
 * dashboard: it is opened every day to make a decision, and a screen you have
 * to decode is a screen that costs time. The first question the map was asked
 * was what its black and white circles meant.
 *
 * These are not new colours. `/admin/density` already labels the very same
 * states in red, amber, emerald and grey on the badges under the map; the map
 * was the odd one out, drawing five states in one colour while the table beside
 * it drew them in five. Two languages on one screen is worse than either.
 *
 * Kept in one file so the pins, the legend and the table cannot drift apart.
 */
import type { Health } from "@/lib/density";

export type PinTone = Health;

export const TONE_ORDER: PinTone[] = [
  "healthy",
  "loss",
  "ready",
  "forming",
  "empty",
];

export const TONE_LABEL: Record<PinTone, string> = {
  healthy: "მომგებიანი",
  loss: "არამომგებიანი",
  ready: "გასახსნელად მზადაა",
  forming: "იკრიბება",
  empty: "ცარიელი",
};

export const TONE_HINT: Record<PinTone, string> = {
  healthy: "გახსნილია და საკმარისი აბონენტი ჰყავს",
  loss: "გახსნილია, მაგრამ აბონენტი ცოტაა",
  ready: "ჯერ დახურულია, მაგრამ საკმარისი მეზობელი დაგროვდა",
  forming: "ჯერ დახურულია, მეზობლები გროვდება",
  empty: "არავინ არის ჩაწერილი",
};

/** The class the pin and its legend swatch share. */
export const toneClass = (tone: PinTone) => `cd-pin--t-${tone}`;
