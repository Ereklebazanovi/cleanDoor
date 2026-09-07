/**
 * Clean Door — duplicate-building detection.
 *
 * Every "should match" case below is a real pair from the live database on
 * 2026-08-03, not an invented one. Three records described one entrance on
 * ჭავჭავაძე and two described one building on ვაჟა-ფშაველა, and nothing in the
 * product noticed, because in an alphabetical table they read as different
 * addresses.
 *
 * The "should NOT match" cases matter just as much. Two entrances of one
 * building are genuinely two buildings; if this ever starts flagging კორპ. A
 * against კორპ. B, admins will learn to click past the warning and it will
 * stop protecting anything.
 *
 * Run with: npm run test:match
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBuildingName,
  findDuplicates,
  splitRequest,
} from "../src/lib/buildingMatch.ts";

/** Roughly 250m east of the ვაჟა-ფშაველა seed point. */
const VAZHA_A = { lat: 41.7255, lng: 44.7489 };
const VAZHA_B = { lat: 41.7255, lng: 44.7519 };
const CHAV_A = { lat: 41.7096, lng: 44.7621 };
const CHAV_FAR = { lat: 41.7093, lng: 44.7802 };
const ABASHIDZE = { lat: 41.7112, lng: 44.7698 };

describe("normalizeBuildingName", () => {
  test("strips the road word that split ვაჟა-ფშაველა in two", () => {
    assert.equal(
      normalizeBuildingName("ვაჟა-ფშაველას 71"),
      normalizeBuildingName("ვაჟა-ფშაველას გამზ. 71"),
    );
  });

  test("strips it on ჭავჭავაძე too, entrance letter intact", () => {
    assert.equal(
      normalizeBuildingName("ჭავჭავაძის 37, კორპ. A"),
      normalizeBuildingName("ჭავჭავაძის გამზ. 37, კორპ. A"),
    );
  });

  test("keeps entrance A and entrance B apart", () => {
    assert.notEqual(
      normalizeBuildingName("ჭავჭავაძის 37, კორპ. A"),
      normalizeBuildingName("ჭავჭავაძის 37, კორპ. B"),
    );
  });

  test("keeps different house numbers apart", () => {
    assert.notEqual(
      normalizeBuildingName("ჭავჭავაძის 25"),
      normalizeBuildingName("ჭავჭავაძის 45"),
    );
  });

  test("drops a Georgian initial", () => {
    assert.equal(
      normalizeBuildingName("ი. ჭავჭავაძის 37"),
      normalizeBuildingName("ჭავჭავაძის 37"),
    );
  });

  test("is unmoved by spacing and punctuation", () => {
    assert.equal(
      normalizeBuildingName("  პეკინის   30 "),
      normalizeBuildingName("პეკინის, 30"),
    );
  });
});

describe("findDuplicates: the pairs that were actually in the database", () => {
  const existing = [
    { id: "v1", name: "ვაჟა-ფშაველას 71", geo: VAZHA_A },
    { id: "c1", name: "ჭავჭავაძის 37, კორპ. A", geo: CHAV_A },
    { id: "c2", name: "ჭავჭავაძის 37, კორპ. B", geo: { lat: 41.7099, lng: 44.7625 } },
    { id: "a1", name: "აბაშიძის 24", geo: ABASHIDZE },
  ];

  test("ვაჟა-ფშაველას გამზ. 71 is caught, 250m away", () => {
    const hits = findDuplicates(
      { name: "ვაჟა-ფშაველას გამზ. 71", geo: VAZHA_B },
      existing,
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].building.id, "v1");
    assert.equal(hits[0].reason, "same-name");
  });

  test("ჭავჭავაძის გამზ. 37, კორპ. A is caught however far apart", () => {
    // The record that proved distance alone was never enough: one of the two
    // was mistyped, so they sat 1.5km apart while describing one entrance.
    // The name check caught it then and still does, now that the coordinates
    // it sat beside have been deleted along with the map.
    const hits = findDuplicates(
      { name: "ჭავჭავაძის გამზ. 37, კორპ. A", geo: CHAV_FAR },
      existing,
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].building.id, "c1");
    assert.equal(hits[0].reason, "same-name");
  });

  test("a bare ჭავჭავაძის 37 is caught as similar, in the same district", () => {
    const hits = findDuplicates({ name: "ჭავჭავაძის 37", geo: CHAV_A }, existing);
    assert.ok(hits.length >= 1);
    assert.ok(hits.some((h) => h.building.id === "c1"));
  });
});

describe("findDuplicates: what must NOT be flagged", () => {
  const existing = [
    { id: "c1", name: "ჭავჭავაძის 37, კორპ. A", geo: CHAV_A },
    { id: "a1", name: "აბაშიძის 24", geo: ABASHIDZE },
  ];

  test("the second entrance of the same building is allowed", () => {
    // 33m away and almost the same name, which is exactly what a real second
    // entrance looks like. Flagging this would train admins to ignore the box.
    const hits = findDuplicates(
      { name: "ჭავჭავაძის 37, კორპ. B", geo: { lat: 41.7099, lng: 44.7621 } },
      existing,
    );
    assert.equal(hits.length, 0);
  });

  test("a different street nearby is allowed", () => {
    const hits = findDuplicates(
      { name: "თამარაშვილის 15", geo: { lat: 41.7154, lng: 44.7601 } },
      existing,
    );
    assert.equal(hits.length, 0);
  });

  test("the same house number on another street is allowed", () => {
    const hits = findDuplicates(
      { name: "პეკინის 37", geo: { lat: 41.7218, lng: 44.7702 } },
      existing,
    );
    assert.equal(hits.length, 0);
  });

  test("a building being edited never matches itself", () => {
    const hits = findDuplicates(
      { name: "ჭავჭავაძის 37, კორპ. A", geo: CHAV_A },
      existing,
      "c1",
    );
    assert.equal(hits.length, 0);
  });

  test("no coordinates yet still catches a name collision", () => {
    const hits = findDuplicates(
      { name: "ჭავჭავაძის გამზ. 37, კორპ. A", geo: null },
      existing,
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].distanceM, null);
  });
});

describe("splitRequest: undoing the join registration made", () => {
  test("the building half is what becomes a building", () => {
    // The exact string `registerWithProfile` writes: what the client typed for
    // their building, then their flat, joined with " · ".
    const { building, unit } = splitRequest("ბარნოვის 1 · ბინა 5 სადარბაზო 4");
    assert.equal(building, "ბარნოვის 1");
    assert.equal(unit, "ბინა 5 სადარბაზო 4");
  });

  test("the flat is what kept truncating the admin's SMS", () => {
    // 🚨 The regression this exists to stop. The whole address was 38 units
    // against a 30-unit field, so a real message arrived as
    // "ახალი: ბარნოვის 1 · ბინა 5 სადა…". The building half is 10.
    const units = (t) =>
      [...t].reduce((n, c) => n + (c.codePointAt(0) > 0xffff ? 2 : 1), 0);
    const full = "ბარნოვის 1 · ბინა 5 სადარბაზო 4";
    assert.ok(units(full) > 30);
    assert.ok(units(splitRequest(full).building) <= 30);
  });

  test("no separator means the whole thing is the building", () => {
    // A hand-typed address, or one from before the join existed. Treating it
    // as the building is the safe way round: a wrong street name is visible
    // and editable, a flat number promoted into one is not.
    const { building, unit } = splitRequest("აბაშიძის 5");
    assert.equal(building, "აბაშიძის 5");
    assert.equal(unit, "");
  });

  test("a second separator stays with the flat", () => {
    // "ბინა 5 · სართული 2" must not silently lose its tail.
    const { building, unit } = splitRequest("პეკინის 30 · ბინა 5 · სართული 2");
    assert.equal(building, "პეკინის 30");
    assert.equal(unit, "ბინა 5 · სართული 2");
  });
});
