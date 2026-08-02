/**
 * Density — the one place that decides when a building is worth serving.
 *
 * This used to live inside `/admin/density`. It moved here the moment a second
 * screen needed it: the map on that page draws the same buildings in the same
 * states as the table beneath it, and two copies of the threshold would sooner
 * or later disagree on the same screen.
 */

/**
 * How many serviced homes justify sending an assistant to a building every
 * evening.
 *
 * ⚠️ Provisional. Raised from 4 to 10 on 2026-08-02 on the founders' reading of
 * their meeting notes. Nobody has costed a route yet, so this is a better guess
 * than the last one, not a measured figure. It sets where the whole map draws
 * the line between "gathering" and "open it", so it is worth measuring properly
 * before launch.
 */
export const VIABLE = 10;

export type Health =
  | "loss" // live but under viable → bleeding money on a thin route
  | "ready" // enough on the waitlist to open
  | "forming" // waitlist building up, not yet enough
  | "healthy" // live and viable
  | "empty"; // nobody yet

export function classify(
  live: boolean,
  active: number,
  registrants: number,
): Health {
  if (live) {
    // ⚠️ An open building with nobody in it at all is EMPTY, not unprofitable.
    // It used to be flagged "არამომგებიანი" in red, which put buildings that
    // cost nothing (no client, no visit, no courier sent) in the same alarm
    // state as a route being driven at a loss. Six red rows that need no
    // action are how a real one gets missed.
    if (registrants === 0) return "empty";
    // Otherwise open buildings are judged on serviced homes: people registered
    // here and the courier drives out, so below viable really is a thin route.
    return active >= VIABLE ? "healthy" : "loss";
  }
  // Forming buildings are judged on the waitlist: enough neighbours = openable.
  if (registrants >= VIABLE) return "ready";
  if (registrants > 0) return "forming";
  return "empty";
}
