/**
 * Clean Door — the admin history's sentences (`@/lib/audit`).
 *
 * The lines themselves are written by Firestore and the API routes, and the
 * rules that guard them are tested in rules.test.mjs. This file checks what
 * a line SAYS.
 *
 * Run with: npm run test:audit
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AUDIT_ACTIONS,
  AUDIT_TEXT,
  AUDIT_TEXT_MAX,
  formatGel,
} from "@/lib/audit.ts";

const SETTINGS = { viable: 4, renewalNoticeDays: 5, starterBags: 10 };

describe("the sentences", () => {
  test("every sentence, with sample values, is plain Georgian without a long dash", () => {
    const samples = [
      AUDIT_TEXT.buildingCreated("ჭავჭავაძე 37"),
      AUDIT_TEXT.buildingDeleted("ჭავჭავაძე 37"),
      AUDIT_TEXT.buildingOpened("ჭავჭავაძე 37", 12, 11),
      AUDIT_TEXT.buildingClosed("ჭავჭავაძე 37"),
      AUDIT_TEXT.courierAssigned("ჭავჭავაძე 37", "ლევანი"),
      AUDIT_TEXT.courierRemoved("ჭავჭავაძე 37"),
      AUDIT_TEXT.clientBuilding("ჭავჭავაძე 37"),
      AUDIT_TEXT.clientBuilding(null),
      AUDIT_TEXT.clientAccess(),
      AUDIT_TEXT.paymentRecorded(),
      AUDIT_TEXT.paymentReversed(),
      AUDIT_TEXT.daysCredited(3, "missed_visit"),
      AUDIT_TEXT.cardRefunded(2333, 1, "company_fault"),
      AUDIT_TEXT.subscriptionCanceled(),
      AUDIT_TEXT.subscriptionUncanceled(),
      AUDIT_TEXT.subscriptionPaused(),
      AUDIT_TEXT.subscriptionResumed(),
      AUDIT_TEXT.staffCreated("courier"),
      AUDIT_TEXT.roleChanged("კურიერი", "ადმინისტრატორი"),
      AUDIT_TEXT.clientDeleted(),
      AUDIT_TEXT.settingsChanged(SETTINGS, { ...SETTINGS, viable: 6 }),
    ];
    for (const s of samples) {
      assert.ok(typeof s === "string" && s.length > 0);
      assert.ok(!/[—–]/.test(s), `long dash in: ${s}`);
      assert.ok(s.length <= AUDIT_TEXT_MAX);
    }
  });

  test("names are quoted, money is in lari", () => {
    assert.equal(AUDIT_TEXT.buildingClosed("ვაჟა 12"), "დაიხურა კორპუსი „ვაჟა 12“.");
    assert.equal(
      AUDIT_TEXT.courierAssigned("ვაჟა 12", "ლევანი"),
      "კორპუსს „ვაჟა 12“ მიება კურიერი ლევანი.",
    );
    assert.equal(
      AUDIT_TEXT.cardRefunded(6000, 30, "company_fault"),
      "ბარათზე დაბრუნდა 60 ₾, 30 დღე (კომპანიის მიზეზით).",
    );
    assert.equal(AUDIT_TEXT.daysCredited(2, "other"), "დაემატა 2 დღე (სხვა მიზეზი).");
    assert.equal(
      AUDIT_TEXT.buildingOpened("ვაჟა 12", 0, 0),
      "გაიხსნა კორპუსი „ვაჟა 12“. მოლოდინში არავინ იყო.",
    );
    assert.equal(
      AUDIT_TEXT.buildingOpened("ვაჟა 12", 12, 11),
      "გაიხსნა კორპუსი „ვაჟა 12“. მოლოდინში იყო 12, SMS გაეგზავნა 11-ს.",
    );
    assert.equal(AUDIT_TEXT.staffCreated("admin"), "შეიქმნა ადმინისტრატორის ანგარიში.");
  });

  test("formatGel: whole lari without decimals, tetri with two", () => {
    assert.equal(formatGel(6000), "60");
    assert.equal(formatGel(2333), "23.33");
    assert.equal(formatGel(250), "2.50");
  });

  test("a very long building name is clipped to what the rules accept", () => {
    const long = "ა".repeat(400);
    const s = AUDIT_TEXT.buildingCreated(long);
    assert.equal(s.length, AUDIT_TEXT_MAX);
    assert.ok(s.endsWith("…"));
  });
});

describe("settingsChanged", () => {
  test("nothing changed: no line at all", () => {
    assert.equal(AUDIT_TEXT.settingsChanged(SETTINGS, { ...SETTINGS }), null);
  });

  test("only what changed, before → after, in the panel's own words", () => {
    assert.equal(
      AUDIT_TEXT.settingsChanged(SETTINGS, { ...SETTINGS, renewalNoticeDays: 7 }),
      "პარამეტრები შეიცვალა: შეხსენების დღეები 5 → 7.",
    );
    assert.equal(
      AUDIT_TEXT.settingsChanged(SETTINGS, { viable: 6, renewalNoticeDays: 5, starterBags: 8 }),
      "პარამეტრები შეიცვალა: კორპუსის ზღვარი 4 → 6, საწყისი პაკეტები 10 → 8.",
    );
  });
});

describe("the rules and the code agree", () => {
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  const block = rules.slice(rules.indexOf("match /auditLogs/"));
  const allowed = [...block.slice(0, block.indexOf("allow update")).matchAll(/'([a-z_]+)'/g)]
    .map((m) => m[1])
    .filter((a) => AUDIT_ACTIONS.includes(a));

  test("every action the browser may write is a known action", () => {
    assert.ok(allowed.length > 0);
    for (const a of allowed) assert.ok(AUDIT_ACTIONS.includes(a), a);
  });

  test("the browser is allowed exactly the seven actions it performs", () => {
    assert.deepEqual(new Set(allowed), new Set([
      "building_created", "building_deleted", "building_courier",
      "client_building", "client_access", "role_changed", "settings_changed",
    ]));
  });
});
