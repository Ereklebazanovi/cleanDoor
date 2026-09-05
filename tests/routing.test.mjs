/**
 * Clean Door — the link that hands the courier's day to Google Maps.
 *
 * 🚶 This file used to test haversine distances, a walking-detour factor and a
 * nearest-neighbour chain. All of it went on 2026-09-05 with the map that
 * produced the coordinates. What is left is one URL and one ordering rule, and
 * both matter for a reason a test can state:
 *
 *   · `travelmode=walking`, because without it Google plans by car, and Vake's
 *     one-way streets then send someone on foot around a block they could
 *     have walked across.
 *   · Vake first, then Saburtalo, and up the street inside each. That is how a
 *     person would describe the day out loud.
 *
 * Run with: npm run test:routing
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { walkingRouteUrl, MAX_ROUTE_STOPS } from "@/lib/routing.ts";
import { orderByDistrictAndStreet, DISTRICT_LABEL } from "@/lib/districts.ts";

describe("walkingRouteUrl", () => {
  test("nothing to walk to", () => {
    assert.equal(walkingRouteUrl([]), null);
    assert.equal(walkingRouteUrl(["", "   "]), null);
  });

  test("one stop is a destination with no waypoints", () => {
    const url = walkingRouteUrl(["ყაზბეგის 15"]);
    assert.ok(url.includes("api=1"));
    assert.ok(url.includes("travelmode=walking"));
    assert.ok(!url.includes("waypoints="));
  });

  test("walking mode is always present", () => {
    // The one property worth a test of its own: losing it is invisible on the
    // screen and wrong on the street.
    assert.ok(walkingRouteUrl(["ა", "ბ", "გ"]).includes("travelmode=walking"));
  });

  test("the last stop is the destination, the rest are waypoints", () => {
    const url = walkingRouteUrl(["პირველი", "მეორე", "მესამე"]);
    assert.ok(url.includes(`destination=${encodeURIComponent("მესამე, თბილისი")}`));
    assert.ok(url.includes(encodeURIComponent("პირველი, თბილისი")));
    assert.ok(url.includes("%7C"), "waypoints are pipe-separated");
  });

  test("the city is appended, so a short street name is not another city's", () => {
    assert.ok(walkingRouteUrl(["ყაზბეგის 15"]).includes(encodeURIComponent("თბილისი")));
  });

  test("more stops than Google accepts are capped, not dropped silently", () => {
    // Google truncates an over-long route without saying so: the link opens on
    // a walk that is missing its tail.
    const many = Array.from({ length: MAX_ROUTE_STOPS + 5 }, (_, i) => `ქუჩა ${i}`);
    const url = walkingRouteUrl(many);
    const pipes = (url.match(/%7C/g) ?? []).length;
    assert.equal(pipes, MAX_ROUTE_STOPS - 2, "one join per waypoint pair");
  });

  test("blank entries do not become empty stops", () => {
    const url = walkingRouteUrl(["ყაზბეგის 15", "  ", "ვაჟა-ფშაველას 71"]);
    assert.ok(!url.includes("%7C%2C"), "no waypoint made of just a comma");
  });
});

describe("orderByDistrictAndStreet", () => {
  const b = (district, address) => ({ district, address, name: address });

  test("Vake before Saburtalo", () => {
    const items = [b("saburtalo", "ყაზბეგის 15"), b("vake", "აბაშიძის 24")];
    const out = orderByDistrictAndStreet(items, (x) => x);
    assert.equal(out[0].address, "აბაშიძის 24");
  });

  test("inside a district, up the street in Georgian order", () => {
    const items = [
      b("vake", "ჭავჭავაძის 37"),
      b("vake", "აბაშიძის 24"),
      b("vake", "ვაჟა-ფშაველას 71"),
    ];
    const out = orderByDistrictAndStreet(items, (x) => x).map((x) => x.address);
    // localeCompare with "ka", not code points: `<` puts these in an order no
    // Georgian speaker would recognise.
    assert.deepEqual(out, [
      "აბაშიძის 24",
      "ვაჟა-ფშაველას 71",
      "ჭავჭავაძის 37",
    ]);
  });

  test("a building with no district goes LAST, not first", () => {
    // An incomplete record at the top of the route is a walk in the wrong
    // direction before the day has started.
    const items = [
      b(undefined, "უბნის გარეშე"),
      b("saburtalo", "ყაზბეგის 15"),
      b("vake", "აბაშიძის 24"),
    ];
    const out = orderByDistrictAndStreet(items, (x) => x).map((x) => x.address);
    assert.equal(out[out.length - 1], "უბნის გარეშე");
  });

  test("a stop whose building is missing keeps its place", () => {
    // The courier still has to be told about it; dropping or promoting it are
    // both worse than leaving it where it was.
    const items = ["a", "b"];
    const out = orderByDistrictAndStreet(items, () => null);
    assert.deepEqual(out, ["a", "b"]);
  });

  test("the input array is not mutated", () => {
    const items = [b("saburtalo", "ბ"), b("vake", "ა")];
    const copy = [...items];
    orderByDistrictAndStreet(items, (x) => x);
    assert.deepEqual(items, copy);
  });
});

describe("district labels", () => {
  test("both districts have Georgian names", () => {
    assert.equal(DISTRICT_LABEL.vake, "ვაკე");
    assert.equal(DISTRICT_LABEL.saburtalo, "საბურთალო");
  });
});
