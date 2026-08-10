/**
 * Clean Door — the courier's route and the hand-off to Google Maps.
 *
 * 🚶 The link this file guards is the only thing standing between a courier
 * and walking the wrong way. Before these tests it omitted `travelmode`, so
 * Google planned by CAR: in Vake, where most streets are one-way, that routes
 * someone on foot around a block they could have crossed. It also carried one
 * building at a time, which meant coming back into the app after every stop.
 *
 * The privacy assertion at the bottom matters as much as the routing ones.
 * This URL leaves our app and lands in Google's, so what it is allowed to
 * contain is a decision, not an implementation detail: building coordinates
 * only, which is what a street address already is. No name, no flat, no
 * client. If someone later adds a label "so the courier can see where they are
 * going", that test is what should stop them.
 *
 * Run with: npm run test:routing
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  haversineKm,
  formatDistance,
  nearestNeighborOrder,
  walkingKm,
  walkingRouteUrl,
  WALKING_DETOUR,
  MAX_ROUTE_STOPS,
} from "@/lib/routing.ts";

/** Real points in the service area, roughly 700m apart along ჭავჭავაძე. */
const CHAVCHAVADZE = { lat: 41.7095, lng: 44.7622 };
const VAZHA = { lat: 41.7255, lng: 44.7489 };
const SABURTALO = { lat: 41.7331, lng: 44.7561 };

describe("distance", () => {
  test("measures the real gap between two Tbilisi points", () => {
    const km = haversineKm(CHAVCHAVADZE, VAZHA);
    // ~2.1km through the air. Loose bounds: this asserts the maths is not
    // off by a factor, not that the numbers are surveyed.
    assert.ok(km > 1.8 && km < 2.4, `expected ~2.1km, got ${km}`);
  });

  test("is symmetric and zero for the same point", () => {
    assert.equal(haversineKm(VAZHA, VAZHA), 0);
    assert.equal(
      haversineKm(VAZHA, SABURTALO).toFixed(6),
      haversineKm(SABURTALO, VAZHA).toFixed(6),
    );
  });

  test("walking is longer than the straight line", () => {
    // ⚠️ The correction the courier's estimate rests on. Reporting the straight
    // line as a walk understated every evening by about a third, and they plan
    // around that number.
    const straight = haversineKm(CHAVCHAVADZE, VAZHA);
    assert.ok(walkingKm(straight) > straight);
    assert.equal(walkingKm(straight), straight * WALKING_DETOUR);
  });

  test("reads as metres under a kilometre and never as zero", () => {
    assert.equal(formatDistance(0.35), "350 მ");
    assert.equal(formatDistance(1.24), "1.2 კმ");
    // A stop in the same courtyard is still a stop you walk to.
    assert.equal(formatDistance(0.0001), "1 მ");
  });
});

describe("stop order", () => {
  test("starts from the courier and takes the nearest each time", () => {
    const stops = [
      { id: "far", geo: SABURTALO },
      { id: "near", geo: CHAVCHAVADZE },
      { id: "mid", geo: VAZHA },
    ];
    const ordered = nearestNeighborOrder(
      stops,
      (s) => s.geo,
      // Standing next to the ჭავჭავაძე building.
      { lat: 41.7096, lng: 44.7623 },
    );
    assert.deepEqual(
      ordered.map((s) => s.id),
      ["near", "mid", "far"],
    );
  });

  test("buildings without coordinates keep their order and go last", () => {
    // A building an admin has not placed on the map yet must not vanish from
    // the queue: the flats in it still have to be visited.
    const stops = [
      { id: "unplaced-a", geo: null },
      { id: "placed", geo: VAZHA },
      { id: "unplaced-b", geo: null },
    ];
    const ordered = nearestNeighborOrder(stops, (s) => s.geo, CHAVCHAVADZE);
    assert.deepEqual(
      ordered.map((s) => s.id),
      ["placed", "unplaced-a", "unplaced-b"],
    );
  });

  test("survives having no location fix at all", () => {
    const stops = [{ id: "a", geo: VAZHA }, { id: "b", geo: SABURTALO }];
    const ordered = nearestNeighborOrder(stops, (s) => s.geo, null);
    assert.equal(ordered.length, 2, "every stop must still be in the list");
  });
});

describe("the Google Maps hand-off", () => {
  test("always asks for walking directions", () => {
    // 🚶 REGRESSION. The original link had no travelmode, so Google defaulted
    // to driving.
    const url = walkingRouteUrl([VAZHA]);
    assert.match(url, /travelmode=walking/);
  });

  test("sends one stop as the destination, with no waypoints", () => {
    const url = new URL(walkingRouteUrl([VAZHA]));
    assert.equal(url.searchParams.get("destination"), "41.7255,44.7489");
    assert.equal(url.searchParams.get("waypoints"), null);
  });

  test("sends the whole route in order: last is the destination", () => {
    const url = new URL(
      walkingRouteUrl([CHAVCHAVADZE, VAZHA, SABURTALO]),
    );
    assert.equal(url.searchParams.get("destination"), "41.7331,44.7561");
    assert.equal(
      url.searchParams.get("waypoints"),
      "41.7095,44.7622|41.7255,44.7489",
      "the earlier stops become waypoints, in order",
    );
  });

  test("truncates rather than producing a link Google will refuse", () => {
    const many = Array.from({ length: MAX_ROUTE_STOPS + 5 }, (_, i) => ({
      lat: 41.71 + i / 1000,
      lng: 44.76,
    }));
    const url = new URL(walkingRouteUrl(many));
    const waypoints = url.searchParams.get("waypoints").split("|");
    assert.equal(
      waypoints.length + 1,
      MAX_ROUTE_STOPS,
      "destination plus waypoints must stay within the cap",
    );
  });

  test("no stops means no link", () => {
    // The button is hidden rather than pointed at an empty map.
    assert.equal(walkingRouteUrl([]), null);
  });

  test("🔒 carries coordinates and nothing else", () => {
    // The one assertion that is about people rather than routing. This URL
    // leaves for Google; a client's name or flat number must never ride along.
    const url = new URL(walkingRouteUrl([CHAVCHAVADZE, VAZHA]));
    assert.deepEqual(
      [...url.searchParams.keys()].sort(),
      ["api", "destination", "travelmode", "waypoints"],
      "an unexpected parameter here is a data leak, not a feature",
    );
    for (const [, value] of url.searchParams) {
      assert.ok(
        /^[0-9a-z.,|-]+$/i.test(value),
        `"${value}" is not a coordinate, a mode or a flag`,
      );
    }
  });
});
