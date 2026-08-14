/**
 * Clean Door — the runtime settings the founders may change themselves.
 *
 * ⚙️ These three numbers moved out of the bundle and into a Firestore document
 * so a business decision stops needing a deploy. That trade buys speed and
 * introduces one new risk: the app now runs on a value typed by someone who is
 * not looking at the code, in a document nothing validates on write except the
 * panel itself.
 *
 * `coerceSettings` is the seatbelt, and this file is what holds it shut. Its
 * contract is narrow and absolute: whatever comes out of the database, the app
 * gets three usable whole numbers. Never a throw, never a partial object, never
 * a NaN reaching a comparison. If that ever stops being true, the failure is
 * not a wrong threshold on one screen, it is the density map, the renewal
 * reminder and the courier's day all reading nonsense at once.
 *
 * Run with: npm run test:settings
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  coerceSettings,
  isValidSetting,
  settingsEqual,
  DEFAULT_SETTINGS,
  SETTINGS_BOUNDS,
} from "@/lib/settings.ts";

describe("coerceSettings: nothing stored", () => {
  test("an absent document is the values the app shipped with", () => {
    assert.deepEqual(coerceSettings(null), DEFAULT_SETTINGS);
    assert.deepEqual(coerceSettings(undefined), DEFAULT_SETTINGS);
    assert.deepEqual(coerceSettings({}), DEFAULT_SETTINGS);
  });

  test("a document of unrelated fields changes nothing", () => {
    assert.deepEqual(
      coerceSettings({ updatedAt: "2026-08-11T00:00:00.000Z" }),
      DEFAULT_SETTINGS,
    );
  });
});

describe("coerceSettings: good values", () => {
  test("stored numbers win over the defaults", () => {
    const stored = { viable: 12, renewalNoticeDays: 7, starterBags: 20 };
    assert.deepEqual(coerceSettings(stored), stored);
  });

  test("the bounds themselves are accepted, not rejected", () => {
    // An off-by-one here would quietly refuse the most extreme setting the
    // panel offers, and the panel would look broken to the one person allowed
    // to use it.
    for (const [key, { min, max }] of Object.entries(SETTINGS_BOUNDS)) {
      assert.equal(coerceSettings({ [key]: min })[key], min, `${key} min`);
      assert.equal(coerceSettings({ [key]: max })[key], max, `${key} max`);
    }
  });
});

describe("coerceSettings: rubbish in the document", () => {
  test("🚨 a NaN never reaches a comparison", () => {
    // `active >= NaN` is false for every input, so a single NaN would mark
    // every building unprofitable and every client comfortable at once.
    assert.equal(coerceSettings({ viable: NaN }).viable, DEFAULT_SETTINGS.viable);
  });

  test("infinities fall back", () => {
    assert.equal(coerceSettings({ viable: Infinity }).viable, DEFAULT_SETTINGS.viable);
    assert.equal(coerceSettings({ viable: -Infinity }).viable, DEFAULT_SETTINGS.viable);
  });

  test("a string that looks like a number is still not a number", () => {
    assert.equal(coerceSettings({ viable: "12" }).viable, DEFAULT_SETTINGS.viable);
  });

  test("null, objects and arrays fall back", () => {
    assert.equal(coerceSettings({ viable: null }).viable, DEFAULT_SETTINGS.viable);
    assert.equal(coerceSettings({ viable: {} }).viable, DEFAULT_SETTINGS.viable);
    assert.equal(coerceSettings({ viable: [12] }).viable, DEFAULT_SETTINGS.viable);
  });

  test("🚨 zero and negatives fall back rather than being clamped in", () => {
    // A `viable` of 0 marks every empty building "ready to open", which is the
    // one verdict on the density screen that costs money to act on.
    assert.equal(coerceSettings({ viable: 0 }).viable, DEFAULT_SETTINGS.viable);
    assert.equal(coerceSettings({ viable: -5 }).viable, DEFAULT_SETTINGS.viable);
  });

  test("a value past the ceiling falls back", () => {
    assert.equal(
      coerceSettings({ renewalNoticeDays: 400 }).renewalNoticeDays,
      DEFAULT_SETTINGS.renewalNoticeDays,
    );
  });

  test("a fraction is rounded to a whole neighbour", () => {
    assert.equal(coerceSettings({ viable: 10.4 }).viable, 10);
    assert.equal(coerceSettings({ viable: 10.6 }).viable, 11);
  });

  test("🚨 one bad field never takes the good ones down with it", () => {
    // The whole reason each key is coerced independently: a typo in one input
    // must not silently revert the other two to defaults the founders did not
    // choose and would have no way to notice.
    const mixed = coerceSettings({
      viable: 14,
      renewalNoticeDays: -3,
      starterBags: 25,
    });
    assert.equal(mixed.viable, 14);
    assert.equal(mixed.renewalNoticeDays, DEFAULT_SETTINGS.renewalNoticeDays);
    assert.equal(mixed.starterBags, 25);
  });

  test("a primitive where a document belongs does not throw", () => {
    assert.deepEqual(coerceSettings(42), DEFAULT_SETTINGS);
    assert.deepEqual(coerceSettings("nonsense"), DEFAULT_SETTINGS);
  });
});

describe("isValidSetting", () => {
  test("accepts whole numbers inside the range", () => {
    assert.equal(isValidSetting("viable", 10), true);
  });

  test("rejects what the panel must not store", () => {
    assert.equal(isValidSetting("viable", 0), false);
    assert.equal(isValidSetting("viable", 10.5), false);
    assert.equal(isValidSetting("viable", NaN), false);
    assert.equal(isValidSetting("renewalNoticeDays", 99), false);
  });

  test("starterBags may be zero, because giving none is a real policy", () => {
    assert.equal(isValidSetting("starterBags", 0), true);
  });
});

describe("settingsEqual", () => {
  test("is true for the same three numbers", () => {
    assert.equal(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS }), true);
  });

  test("is false when any one of them differs", () => {
    for (const key of Object.keys(SETTINGS_BOUNDS)) {
      const changed = { ...DEFAULT_SETTINGS, [key]: DEFAULT_SETTINGS[key] + 1 };
      assert.equal(settingsEqual(DEFAULT_SETTINGS, changed), false, key);
    }
  });
});

describe("the defaults themselves", () => {
  test("every default is a value the panel would accept", () => {
    // Otherwise the app boots on a number its own editor calls invalid, and the
    // admin cannot save the screen without changing something they never meant
    // to touch.
    for (const key of Object.keys(SETTINGS_BOUNDS)) {
      assert.equal(isValidSetting(key, DEFAULT_SETTINGS[key]), true, key);
    }
  });

  test("the notice window is shorter than a billing cycle", () => {
    // A warning that can start before the month does is not a warning.
    assert.ok(SETTINGS_BOUNDS.renewalNoticeDays.max < 30);
  });
});
