/**
 * Clean Door — Firestore Security Rules tests.
 *
 * Why this file exists: `scripts/simulate-e2e.mjs` proves the product works,
 * but it drives the Admin SDK, which bypasses rules entirely. Nothing in the
 * repo had ever exercised `firestore.rules` from a browser's point of view,
 * and this app is almost all client SDK — only three API routes exist, so the
 * rules are not a second line of defence, they are the only one.
 *
 * Run with:
 *   npm run emulators      (terminal 1)
 *   npm run test:rules     (terminal 2)
 *
 * The rules text is read straight off disk, so what is tested here is exactly
 * what `firebase deploy --only firestore:rules` would upload.
 */
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";

// Must match `npm run emulators` (firebase.json → emulators.firestore.port) and
// the project id it is started with, because firebase.json sets
// singleProjectMode.
const PROJECT_ID = "cleandoor-9d21e";
const HOST = "127.0.0.1";
// ⚠️ Every test starts with `clearFirestore()`. Pointed at the emulator that
// `npm run dev:emu` is using, the suite wipes the seeded accounts and whatever
// state a browser session had built up. RULES_TEST_PORT points it at a second,
// throwaway emulator instead.
const PORT = Number(process.env.RULES_TEST_PORT ?? 8080);

/** @type {import("@firebase/rules-unit-testing").RulesTestEnvironment} */
let env;

// ─────────────────────────────────────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────────────────────────────────────

const ALICE = "u_alice"; // ordinary subscriber — the attacker in most tests
const BOB = "u_bob"; // an unrelated subscriber — the victim
const COURIER = "u_courier";
const ADMIN = "u_admin";
const GHOST = "u_ghost"; // signed in, but has no users/{uid} document yet

const NOW = new Date("2026-08-02T18:00:00.000Z");
const TODAY = NOW.toISOString();
const FAR_FUTURE = "2030-01-01T00:00:00.000Z";

/** UTC day bounds, copied from src/lib/pickups.ts so the query shape matches. */
function dayBoundsUTC(day) {
  const start = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
  );
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { startISO: start.toISOString(), endISO: end.toISOString() };
}

function userDoc(role, buildingId = "b_live") {
  return {
    role,
    name: "სატესტო მომხმარებელი",
    phone: "+995555000000",
    email: "test@example.com",
    buildingId,
    address: "ბინა 12",
  };
}

/** Seeds a known world with rules switched off (the Admin SDK's view). */
async function seed() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    await setDoc(doc(db, "users", ALICE), userDoc("user"));
    await setDoc(doc(db, "users", BOB), userDoc("user"));
    await setDoc(doc(db, "users", COURIER), userDoc("courier"));
    await setDoc(doc(db, "users", ADMIN), userDoc("admin"));

    await setDoc(doc(db, "buildings", "b_live"), {
      name: "ჭავჭავაძის 37",
      address: "ჭავჭავაძის 37, თბილისი",
      geo: { lat: 41.71, lng: 44.77 },
      status: "live",
    });
    await setDoc(doc(db, "buildings", "b_forming"), {
      name: "აბაშიძის 12",
      address: "აბაშიძის 12, თბილისი",
      geo: { lat: 41.71, lng: 44.76 },
      status: "forming",
    });

    for (const uid of [ALICE, BOB]) {
      await setDoc(doc(db, "subscriptions", uid), {
        status: "active",
        tbcRecurringId: "",
        planId: "standard",
        paidMonths: 1,
        paidUntil: FAR_FUTURE,
      });
      await setDoc(doc(db, "inventory", uid), { bags: 10, updatedAt: TODAY });
      await setDoc(doc(db, "pickups", `p_${uid}`), {
        userId: uid,
        buildingId: "b_live",
        addressSnapshot: "ჭავჭავაძის 37, ბინა 12",
        date: TODAY,
        status: "pending",
      });
      await setDoc(doc(db, "notifications", `n_${uid}`), {
        userId: uid,
        type: "pickup_done",
        body: "ვიზიტი შესრულებულია",
        createdAt: TODAY,
        read: false,
      });
      await setDoc(doc(db, "bagRequests", `r_${uid}`), {
        userId: uid,
        buildingId: "b_live",
        addressSnapshot: "ჭავჭავაძის 37, ბინა 12",
        status: "open",
        createdAt: TODAY,
      });
      await setDoc(doc(db, "payments", `cd_${uid}`), {
        uid,
        provider: "flitt",
        amount: 7000,
        currency: "GEL",
        merchantId: 1549901,
        sandbox: true,
        state: "open",
        createdAt: TODAY,
        expiresAt: FAR_FUTURE,
      });
      await setDoc(doc(db, "payments", `cd_${uid}`, "events", "e1"), {
        order_status: "created",
        receivedAt: TODAY,
      });
    }

    await setDoc(doc(db, "leads", "l_public"), {
      name: "ლიდი",
      email: "lead@example.com",
      phone: "+995555111111",
      address: "ვაკე",
      createdAt: TODAY,
      source: "early-access",
    });
  });
}

/** Firestore as a signed-in user. */
const as = (uid) => env.authenticatedContext(uid).firestore();
/** Firestore as an anonymous visitor (the landing page). */
const anon = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: HOST,
      port: PORT,
      rules: readFileSync("firestore.rules", "utf8"),
    },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

// ─────────────────────────────────────────────────────────────────────────────
// 1. Billing — the money. subscriptions/{uid} is the single source of truth for
//    whether a client has paid; src/lib/billing.ts rests entirely on paidUntil.
//    If a browser can write it, the product is free.
// ─────────────────────────────────────────────────────────────────────────────

describe("billing: subscriptions are never client-writable", () => {
  test("a user cannot grant themselves paid time", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "subscriptions", ALICE), {
        paidUntil: FAR_FUTURE,
      }),
    );
  });

  test("a user cannot create a subscription from scratch", async () => {
    await assertFails(
      setDoc(doc(as(GHOST), "subscriptions", GHOST), {
        status: "active",
        tbcRecurringId: "",
        planId: "standard",
        paidMonths: 99,
        paidUntil: FAR_FUTURE,
      }),
    );
  });

  test("a user cannot flip their own status to active", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "subscriptions", ALICE), { status: "active" }),
    );
  });

  test("even an admin cannot write subscriptions from the browser", async () => {
    // Deliberate: every mutation goes through /api/subscription (Admin SDK) so
    // the billing arithmetic lives in one place and is auditable.
    await assertFails(
      updateDoc(doc(as(ADMIN), "subscriptions", ALICE), {
        paidUntil: FAR_FUTURE,
      }),
    );
  });

  test("a user reads their own subscription", async () => {
    await assertSucceeds(getDoc(doc(as(ALICE), "subscriptions", ALICE)));
  });

  test("a user cannot read a neighbour's subscription", async () => {
    await assertFails(getDoc(doc(as(ALICE), "subscriptions", BOB)));
  });

  test("an admin lists every subscription (admin billing screen)", async () => {
    await assertSucceeds(getDocs(collection(as(ADMIN), "subscriptions")));
  });

  test("a user cannot list every subscription", async () => {
    await assertFails(getDocs(collection(as(ALICE), "subscriptions")));
  });
});

// 💳 payments/{orderId} is what a card callback is checked against: the amount
// the client was asked to pay. A browser that could write it could lower its
// own price; one that could create it could invent an order to settle.
describe("billing: the credit log is server-written, admin-read", () => {
  /** One credit on ALICE, the way /api/subscription writes it. */
  async function seedCredit() {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "subscriptions", ALICE, "credits", "c1"), {
        days: 3,
        reason: "missed_visit",
        by: ADMIN,
        at: TODAY,
      });
    });
  }

  test("🎁 an admin lists a client's credits (subscribeCredits)", async () => {
    await seedCredit();
    await assertSucceeds(
      getDocs(query(collection(as(ADMIN), "subscriptions", ALICE, "credits"), orderBy("at", "desc"))),
    );
  });

  test("🎁 a client cannot write a credit for themselves", async () => {
    await assertFails(
      addDoc(collection(as(ALICE), "subscriptions", ALICE, "credits"), {
        days: 30,
        reason: "other",
        by: ALICE,
        at: TODAY,
      }),
    );
  });

  test("🎁 not even an admin's browser writes one: only the route does", async () => {
    await assertFails(
      addDoc(collection(as(ADMIN), "subscriptions", ALICE, "credits"), {
        days: 3,
        reason: "missed_visit",
        by: ADMIN,
        at: TODAY,
      }),
    );
  });

  test("🎁 a client cannot read the log, theirs or a neighbour's", async () => {
    await seedCredit();
    await assertFails(getDocs(collection(as(ALICE), "subscriptions", ALICE, "credits")));
    await assertFails(getDocs(collection(as(BOB), "subscriptions", ALICE, "credits")));
  });
});

describe("billing: the card-payment ledger is server-only", () => {
  test("a user cannot lower the amount of their own order", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "payments", `cd_${ALICE}`), { amount: 1 }),
    );
  });

  test("a user cannot invent an order", async () => {
    await assertFails(
      setDoc(doc(as(ALICE), "payments", "cd_invented"), {
        uid: ALICE,
        provider: "flitt",
        amount: 1,
        currency: "GEL",
        merchantId: 1549901,
        sandbox: false,
        state: "paid",
        createdAt: TODAY,
        expiresAt: FAR_FUTURE,
      }),
    );
  });

  test("a user cannot even read their own order", async () => {
    await assertFails(getDoc(doc(as(ALICE), "payments", `cd_${ALICE}`)));
  });

  test("a user cannot list the ledger", async () => {
    await assertFails(getDocs(collection(as(ALICE), "payments")));
  });

  test("a user cannot forge a report from Flitt", async () => {
    await assertFails(
      setDoc(doc(as(ALICE), "payments", `cd_${ALICE}`, "events", "forged"), {
        order_status: "approved",
      }),
    );
  });

  test("an admin reads the ledger and its reports", async () => {
    await assertSucceeds(getDocs(collection(as(ADMIN), "payments")));
    await assertSucceeds(
      getDocs(collection(as(ADMIN), "payments", `cd_${ALICE}`, "events")),
    );
  });

  test("even an admin cannot write it from the browser", async () => {
    await assertFails(
      updateDoc(doc(as(ADMIN), "payments", `cd_${ALICE}`), { state: "paid" }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Privilege escalation — can a client make itself staff?
// ─────────────────────────────────────────────────────────────────────────────

describe("roles: a client cannot promote itself", () => {
  test("registration as role 'user' is allowed", async () => {
    await assertSucceeds(
      setDoc(doc(as(GHOST), "users", GHOST), userDoc("user")),
    );
  });

  test("registering straight as 'admin' is rejected", async () => {
    await assertFails(
      setDoc(doc(as(GHOST), "users", GHOST), userDoc("admin")),
    );
  });

  test("registering straight as 'courier' is rejected", async () => {
    await assertFails(
      setDoc(doc(as(GHOST), "users", GHOST), userDoc("courier")),
    );
  });

  test("a user cannot create somebody else's profile", async () => {
    await assertFails(setDoc(doc(as(ALICE), "users", GHOST), userDoc("user")));
  });

  test("a user cannot raise their own role", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "users", ALICE), { role: "admin" }),
    );
  });

  test("a courier cannot raise their own role", async () => {
    await assertFails(
      updateDoc(doc(as(COURIER), "users", COURIER), { role: "admin" }),
    );
  });

  test("a user edits their own name, phone and address", async () => {
    await assertSucceeds(
      updateDoc(doc(as(ALICE), "users", ALICE), {
        name: "ახალი სახელი",
        phone: "+995555999999",
        address: "ბინა 14",
      }),
    );
  });

  // 🚨 F-04 (review, 2026-10-22). The building decides whether a client
  // may pay at all; a client choosing their own would walk past the waitlist.
  // ALICE lives in `b_live` (see `userDoc`), so the target must be a DIFFERENT
  // building: writing the value she already has changes nothing and is allowed.
  test("a user cannot move themselves to another building", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "users", ALICE), { buildingId: "b_elsewhere" }),
    );
  });

  test("a user cannot change their own email on the profile", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "users", ALICE), { email: "other@example.com" }),
    );
  });

  test("a user cannot slip a building change in with a name change", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "users", ALICE), {
        name: "ახალი სახელი",
        buildingId: "b_elsewhere",
      }),
    );
  });

  test("an admin moves a client to another building", async () => {
    await assertSucceeds(
      updateDoc(doc(as(ADMIN), "users", ALICE), { buildingId: "b_elsewhere" }),
    );
  });

  test("an admin changes somebody's role", async () => {
    await assertSucceeds(
      updateDoc(doc(as(ADMIN), "users", ALICE), { role: "courier" }),
    );
  });

  test("a user cannot delete their own profile", async () => {
    await assertFails(deleteDoc(doc(as(ALICE), "users", ALICE)));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Tenant isolation — can a client read a neighbour's data?
// ─────────────────────────────────────────────────────────────────────────────

describe("access: how the assistant gets into the entrance", () => {
  const CODE = {
    method: "code",
    code: "2580",
    note: "ჭიშკარი 147#",
    updatedAt: "2026-10-26T10:00:00.000Z",
  };

  test("registration may carry it (registerWithProfile)", async () => {
    await assertSucceeds(
      setDoc(doc(as(GHOST), "users", GHOST), { ...userDoc("user"), access: CODE }),
    );
  });

  test("registration with a malformed one is refused", async () => {
    await assertFails(
      setDoc(doc(as(GHOST), "users", GHOST), {
        ...userDoc("user"),
        access: { ...CODE, method: "ladder" },
      }),
    );
  });

  test("a client saves their own (updateUserAccess)", async () => {
    await assertSucceeds(updateDoc(doc(as(ALICE), "users", ALICE), { access: CODE }));
    await assertSucceeds(
      updateDoc(doc(as(ALICE), "users", ALICE), {
        access: { method: "chip", updatedAt: CODE.updatedAt },
      }),
    );
  });

  test("a client cannot set a neighbour's", async () => {
    await assertFails(updateDoc(doc(as(ALICE), "users", BOB), { access: CODE }));
  });

  test("the shape is enforced: method, lengths, no extra keys, a timestamp", async () => {
    const ref = doc(as(ALICE), "users", ALICE);
    await assertFails(updateDoc(ref, { access: { ...CODE, method: "window" } }));
    await assertFails(updateDoc(ref, { access: { ...CODE, code: "1".repeat(41) } }));
    await assertFails(updateDoc(ref, { access: { ...CODE, note: "ა".repeat(201) } }));
    await assertFails(updateDoc(ref, { access: { ...CODE, buildingId: "b_live" } }));
    await assertFails(updateDoc(ref, { access: { method: "code", code: "2580" } }));
    await assertFails(updateDoc(ref, { access: "2580" }));
  });

  test("an admin fills it in for a client, held to the same shape", async () => {
    await assertSucceeds(updateDoc(doc(as(ADMIN), "users", BOB), { access: CODE }));
    await assertFails(
      updateDoc(doc(as(ADMIN), "users", BOB), { access: { ...CODE, method: "x" } }),
    );
  });

  test("a courier can neither read nor write it", async () => {
    await assertFails(updateDoc(doc(as(COURIER), "users", BOB), { access: CODE }));
    await assertFails(getDoc(doc(as(COURIER), "users", BOB)));
  });
});

describe("isolation: one client cannot see another", () => {
  test("a user reads their own profile", async () => {
    await assertSucceeds(getDoc(doc(as(ALICE), "users", ALICE)));
  });

  test("a user cannot read a neighbour's profile", async () => {
    await assertFails(getDoc(doc(as(ALICE), "users", BOB)));
  });

  test("an anonymous visitor cannot read any profile", async () => {
    await assertFails(getDoc(doc(anon(), "users", ALICE)));
  });

  test("a user cannot list the whole client base", async () => {
    await assertFails(
      getDocs(query(collection(as(ALICE), "users"), orderBy("name"))),
    );
  });

  test("an admin lists the whole client base", async () => {
    await assertSucceeds(
      getDocs(query(collection(as(ADMIN), "users"), orderBy("name"))),
    );
  });

  test("an admin reads one client's profile (CRM detail view)", async () => {
    await assertSucceeds(getDoc(doc(as(ADMIN), "users", BOB)));
  });

  test("a courier cannot read a client's profile", async () => {
    // A courier needs today's route, not the name, phone and email of every
    // client in the city. /staff reads the flat from the visit instead.
    await assertFails(getDoc(doc(as(COURIER), "users", BOB)));
    await assertFails(getDocs(collection(as(COURIER), "users")));
  });

  test("a courier still reads their own profile (AuthContext)", async () => {
    await assertSucceeds(getDoc(doc(as(COURIER), "users", COURIER)));
  });

  test("a signed-in user with no profile document is refused", async () => {
    // roleOf() does a get() on users/{uid}; a missing document must deny,
    // not crash into an allow.
    await assertFails(getDoc(doc(as(GHOST), "users", ALICE)));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Bag balance — the `inventory` collection, removed 2026-08-19.
//
// The rule went with it, so the path is now simply undeclared. That is a
// stronger guarantee than the rule ever gave, and "undeclared paths stay
// closed" already proves it at the bottom of this file. Kept as one case rather
// than none, because deleting a collection is exactly when someone might add a
// permissive wildcard above it by accident.
// ─────────────────────────────────────────────────────────────────────────────

describe("inventory is gone and stays gone", () => {
  test("nobody can write to the collection that used to exist", async () => {
    for (const who of [anon(), as(ALICE), as(COURIER), as(ADMIN)]) {
      await assertFails(
        setDoc(doc(who, "inventory", ALICE), { bags: 999, updatedAt: TODAY }),
      );
    }
  });

  test("nobody can read it either", async () => {
    await assertFails(getDoc(doc(as(ALICE), "inventory", ALICE)));
    await assertFails(getDocs(collection(as(ADMIN), "inventory")));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Pickups — a client must not be able to mark their own visit done, and the
//    courier's day queue must actually be readable by a courier.
// ─────────────────────────────────────────────────────────────────────────────

describe("pickups: clients read, staff write", () => {
  test("a user reads their own visit", async () => {
    await assertSucceeds(getDoc(doc(as(ALICE), "pickups", `p_${ALICE}`)));
  });

  test("a user cannot read a neighbour's visit", async () => {
    await assertFails(getDoc(doc(as(ALICE), "pickups", `p_${BOB}`)));
  });

  test("a user lists their own history (subscribeMyPickups)", async () => {
    await assertSucceeds(
      getDocs(
        query(collection(as(ALICE), "pickups"), where("userId", "==", ALICE)),
      ),
    );
  });

  test("a user cannot query the whole day (rules are not filters)", async () => {
    const { startISO, endISO } = dayBoundsUTC(NOW);
    await assertFails(
      getDocs(
        query(
          collection(as(ALICE), "pickups"),
          where("date", ">=", startISO),
          where("date", "<", endISO),
          orderBy("date"),
        ),
      ),
    );
  });

  test("a courier reads the day queue (subscribeDayPickups)", async () => {
    const { startISO, endISO } = dayBoundsUTC(NOW);
    await assertSucceeds(
      getDocs(
        query(
          collection(as(COURIER), "pickups"),
          where("date", ">=", startISO),
          where("date", "<", endISO),
          orderBy("date"),
        ),
      ),
    );
  });

  test("a user cannot mark their own visit done", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "pickups", `p_${ALICE}`), {
        status: "done",
        completedAt: TODAY,
      }),
    );
  });

  test("a courier marks a visit done", async () => {
    await assertSucceeds(
      updateDoc(doc(as(COURIER), "pickups", `p_${ALICE}`), {
        status: "done",
        completedAt: TODAY,
      }),
    );
  });

  // Exactly what `markPickupFailed` writes: four fields, all on the list.
  test("a courier marks a visit failed (markPickupFailed)", async () => {
    await assertSucceeds(
      updateDoc(doc(as(COURIER), "pickups", `p_${ALICE}`), {
        status: "failed",
        failReason: "no_bag",
        note: "კარი დაკეტილი იყო",
        completedAt: TODAY,
      }),
    );
  });

  /** A visit already closed today, the way `markPickupDone`/`Failed` leave it. */
  async function closeVisit(uid, status) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), "pickups", `p_${uid}`), {
        status,
        completedAt: TODAY,
        ...(status === "failed" ? { failReason: "no_bag", note: "" } : {}),
      });
    });
  }

  /** Exactly what `reopenPickup` in src/lib/pickups.ts writes. */
  const REOPEN = {
    status: "pending",
    completedAt: deleteField(),
    failReason: deleteField(),
    note: deleteField(),
  };

  test("↩️ a courier reopens a visit closed by mistake (reopenPickup)", async () => {
    await closeVisit(ALICE, "done");
    await assertSucceeds(updateDoc(doc(as(COURIER), "pickups", `p_${ALICE}`), REOPEN));
    await closeVisit(BOB, "failed");
    await assertSucceeds(updateDoc(doc(as(COURIER), "pickups", `p_${BOB}`), REOPEN));
  });

  test("↩️ a user cannot reopen their own closed visit", async () => {
    await closeVisit(ALICE, "failed");
    await assertFails(updateDoc(doc(as(ALICE), "pickups", `p_${ALICE}`), REOPEN));
  });

  test("a courier cannot change userId or date on a visit", async () => {
    await assertFails(
      updateDoc(doc(as(COURIER), "pickups", `p_${ALICE}`), {
        userId: BOB,
      }),
    );
    await assertFails(
      updateDoc(doc(as(COURIER), "pickups", `p_${ALICE}`), {
        date: FAR_FUTURE,
      }),
    );
    await assertFails(
      updateDoc(doc(as(COURIER), "pickups", `p_${ALICE}`), {
        status: "done",
        completedAt: TODAY,
        userId: BOB,
      }),
    );
    await assertFails(
      updateDoc(doc(as(COURIER), "pickups", `p_${ALICE}`), {
        status: "done",
        completedAt: TODAY,
        date: FAR_FUTURE,
      }),
    );
  });

  test("a courier cannot set status to 'canceled'", async () => {
    await assertFails(
      updateDoc(doc(as(COURIER), "pickups", `p_${ALICE}`), {
        status: "canceled",
      }),
    );
  });

  test("a user cannot invent a visit", async () => {
    await assertFails(
      addDoc(collection(as(ALICE), "pickups"), {
        userId: ALICE,
        buildingId: "b_live",
        addressSnapshot: "ჭავჭავაძის 37",
        date: TODAY,
        status: "done",
      }),
    );
  });

  test("a courier cannot invent a visit either (admin creates them)", async () => {
    await assertFails(
      addDoc(collection(as(COURIER), "pickups"), {
        userId: ALICE,
        buildingId: "b_live",
        addressSnapshot: "ჭავჭავაძის 37",
        date: TODAY,
        status: "pending",
      }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Notifications — readable only by their owner, and the owner may only flip
//    the `read` flag, never rewrite the text.
// ─────────────────────────────────────────────────────────────────────────────

describe("problemReports: a client writes, an admin reads and closes", () => {
  /** Exactly what `createProblemReport` writes. */
  const report = (overrides = {}) => ({
    userId: ALICE,
    pickupId: `p_${ALICE}`,
    text: "კარი დაკეტილი არ იყო",
    createdAt: TODAY,
    status: "open",
    ...overrides,
  });
  const reports = (who) => collection(as(who), "problemReports");

  async function seedReport() {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "problemReports", "pr1"), report());
    });
  }

  test("🗣 a client reports a problem with their own visit", async () => {
    await assertSucceeds(addDoc(reports(ALICE), report()));
  });

  test("the length limits are in characters, Georgian included", async () => {
    await assertSucceeds(addDoc(reports(ALICE), report({ text: "ხუთი!" })));
    await assertSucceeds(addDoc(reports(ALICE), report({ text: "ა".repeat(1000) })));
    await assertFails(addDoc(reports(ALICE), report({ text: "ოთხი" })));
    await assertFails(addDoc(reports(ALICE), report({ text: "ა".repeat(1001) })));
  });

  test("not in somebody else's name, and not about a neighbour's door", async () => {
    await assertFails(addDoc(reports(ALICE), report({ userId: BOB })));
    await assertFails(addDoc(reports(ALICE), report({ pickupId: `p_${BOB}` })));
    await assertFails(addDoc(reports(ALICE), report({ pickupId: "p_nonexistent" })));
  });

  test("exactly the five fields, and only ever open", async () => {
    await assertFails(addDoc(reports(ALICE), report({ status: "closed" })));
    await assertFails(addDoc(reports(ALICE), report({ priority: "urgent" })));
    const { createdAt: _drop, ...missing } = report();
    void _drop;
    await assertFails(addDoc(reports(ALICE), missing));
    await assertFails(addDoc(collection(anon(), "problemReports"), report()));
  });

  test("a client cannot read reports back, theirs or anyone's", async () => {
    await seedReport();
    await assertFails(getDoc(doc(as(ALICE), "problemReports", "pr1")));
    await assertFails(getDocs(query(reports(ALICE), where("userId", "==", ALICE))));
    await assertFails(getDocs(query(reports(BOB), where("status", "==", "open"))));
    await assertFails(getDocs(query(reports(COURIER), where("status", "==", "open"))));
  });

  test("a client cannot edit or withdraw a report", async () => {
    await seedReport();
    await assertFails(updateDoc(doc(as(ALICE), "problemReports", "pr1"), { text: "სხვა რამ მოხდა" }));
    await assertFails(deleteDoc(doc(as(ALICE), "problemReports", "pr1")));
  });

  test("an admin lists the open ones and closes one", async () => {
    await seedReport();
    await assertSucceeds(getDocs(query(reports(ADMIN), where("status", "==", "open"))));
    await assertSucceeds(
      updateDoc(doc(as(ADMIN), "problemReports", "pr1"), {
        status: "closed",
        closedBy: ADMIN,
        closedAt: TODAY,
      }),
    );
  });

  test("an admin closes, but does not rewrite what the client said", async () => {
    await seedReport();
    await assertFails(updateDoc(doc(as(ADMIN), "problemReports", "pr1"), { text: "edited" }));
    await assertFails(
      updateDoc(doc(as(ADMIN), "problemReports", "pr1"), { status: "open", closedBy: ADMIN }),
    );
    await assertFails(deleteDoc(doc(as(ADMIN), "problemReports", "pr1")));
  });
});

describe("notifications: own mailbox only", () => {
  test("a user reads their own notification", async () => {
    await assertSucceeds(
      getDoc(doc(as(ALICE), "notifications", `n_${ALICE}`)),
    );
  });

  test("a user cannot read a neighbour's notification", async () => {
    await assertFails(getDoc(doc(as(ALICE), "notifications", `n_${BOB}`)));
  });

  test("a user lists their own mailbox", async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(as(ALICE), "notifications"),
          where("userId", "==", ALICE),
        ),
      ),
    );
  });

  test("a user marks their own notification read", async () => {
    await assertSucceeds(
      updateDoc(doc(as(ALICE), "notifications", `n_${ALICE}`), { read: true }),
    );
  });

  test("a user cannot rewrite the text of their notification", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "notifications", `n_${ALICE}`), {
        body: "ყალბი ტექსტი",
      }),
    );
  });

  test("a user cannot mark a neighbour's notification read", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "notifications", `n_${BOB}`), { read: true }),
    );
  });

  test("a user cannot post a notification to themselves", async () => {
    await assertFails(
      addDoc(collection(as(ALICE), "notifications"), {
        userId: ALICE,
        type: "subscription",
        body: "თქვენი თვე გაგრძელდა",
        createdAt: TODAY,
        read: false,
      }),
    );
  });

  test("a courier cannot create a notification from the browser", async () => {
    await assertFails(
      addDoc(collection(as(COURIER), "notifications"), {
        userId: ALICE,
        type: "pickup_done",
        body: "ვიზიტი შესრულებულია",
        createdAt: TODAY,
        read: false,
      }),
    );
  });

  test("an admin cannot create a notification from the browser", async () => {
    await assertFails(
      addDoc(collection(as(ADMIN), "notifications"), {
        userId: ALICE,
        type: "waitlist",
        body: "თქვენს კორპუსში სერვისი იხსნება",
        createdAt: TODAY,
        read: false,
      }),
    );
  });

  test("nobody deletes a notification", async () => {
    await assertFails(deleteDoc(doc(as(ADMIN), "notifications", `n_${ALICE}`)));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Bag requests — a client may ask, and may not serve themselves.
// ─────────────────────────────────────────────────────────────────────────────

describe("bagRequests: ask, do not fulfil", () => {
  test("a user files a request for themselves", async () => {
    await assertSucceeds(
      addDoc(collection(as(ALICE), "bagRequests"), {
        userId: ALICE,
        buildingId: "b_live",
        addressSnapshot: "ჭავჭავაძის 37, ბინა 12",
        status: "open",
        createdAt: TODAY,
      }),
    );
  });

  test("a user cannot file a request in somebody else's name", async () => {
    await assertFails(
      addDoc(collection(as(ALICE), "bagRequests"), {
        userId: BOB,
        buildingId: "b_live",
        addressSnapshot: "ჭავჭავაძის 37, ბინა 5",
        status: "open",
        createdAt: TODAY,
      }),
    );
  });

  test("a user cannot file a request already marked fulfilled", async () => {
    await assertFails(
      addDoc(collection(as(ALICE), "bagRequests"), {
        userId: ALICE,
        buildingId: "b_live",
        addressSnapshot: "ჭავჭავაძის 37, ბინა 12",
        status: "fulfilled",
        createdAt: TODAY,
      }),
    );
  });

  test("a user lists their own requests", async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(as(ALICE), "bagRequests"),
          where("userId", "==", ALICE),
        ),
      ),
    );
  });

  test("a user cannot read the whole open queue", async () => {
    await assertFails(
      getDocs(
        query(
          collection(as(ALICE), "bagRequests"),
          where("status", "==", "open"),
          orderBy("createdAt"),
        ),
      ),
    );
  });

  test("an admin reads the open queue (subscribeOpenBagRequests)", async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(as(ADMIN), "bagRequests"),
          where("status", "==", "open"),
          orderBy("createdAt"),
        ),
      ),
    );
  });

  /** Exactly what `subscribeFulfilledBagRequests` asks for on /admin. */
  const handedOutSince = (db) =>
    query(
      collection(db, "bagRequests"),
      where("fulfilledAt", ">=", "2026-07-01T00:00:00.000Z"),
      orderBy("fulfilledAt", "desc"),
    );

  /** BOB's request, handed over by the courier the way /api/bags/fulfil leaves it. */
  async function fulfilBobs() {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), "bagRequests", `r_${BOB}`), {
        status: "fulfilled",
        fulfilledAt: TODAY,
        fulfilledBy: COURIER,
      });
    });
  }

  test("📦 an admin lists who handed out what (subscribeFulfilledBagRequests)", async () => {
    await fulfilBobs();
    const snap = await assertSucceeds(getDocs(handedOutSince(as(ADMIN))));
    if (snap.size !== 1) throw new Error(`expected 1 fulfilled request, got ${snap.size}`);
  });

  test("📦 a user cannot list other clients' handed-out requests", async () => {
    await fulfilBobs();
    await assertFails(getDocs(handedOutSince(as(ALICE))));
    await assertFails(
      getDocs(query(collection(as(ALICE), "bagRequests"), where("status", "==", "fulfilled"))),
    );
    await assertFails(getDoc(doc(as(ALICE), "bagRequests", `r_${BOB}`)));
  });

  test("a user cannot mark their own request fulfilled", async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), "bagRequests", `r_${ALICE}`), {
        status: "fulfilled",
        fulfilledAt: TODAY,
      }),
    );
  });

  test("a courier cannot update a bagRequest from the browser", async () => {
    await assertFails(
      updateDoc(doc(as(COURIER), "bagRequests", `r_${ALICE}`), {
        status: "fulfilled",
        fulfilledAt: TODAY,
      }),
    );
  });

  test("an admin updates a bagRequest", async () => {
    await assertSucceeds(
      updateDoc(doc(as(ADMIN), "bagRequests", `r_${ALICE}`), {
        status: "fulfilled",
        fulfilledAt: TODAY,
      }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Buildings and leads — the public edge of the database.
//
//    The invariant defended here: a client can ASK for a building but can never
//    CREATE one. Free-text addresses would split one building into several and
//    the density count that gates the whole business model would never add up.
// ─────────────────────────────────────────────────────────────────────────────

describe("config: the business numbers, admin-writable only", () => {
  // ⚙️ `config/app` holds the density threshold, the renewal notice window and
  // the starter package count. It is world-readable on purpose (every screen
  // needs it, including the portal, and it holds no secrets), but a client who
  // could WRITE it would move the line the whole business is priced on.

  test("any screen reads the settings, signed in or not", async () => {
    await assertSucceeds(getDoc(doc(anon(), "config", "app")));
    await assertSucceeds(getDoc(doc(as(ALICE), "config", "app")));
  });

  test("🚨 a client cannot lower the density threshold", async () => {
    // Setting `viable` to 1 would mark every building "ready to open" and send
    // a courier down a route that loses money on every visit.
    await assertFails(
      setDoc(doc(as(ALICE), "config", "app"), { viable: 1 }),
    );
  });

  test("a courier cannot change the settings either", async () => {
    await assertFails(
      setDoc(doc(as(COURIER), "config", "app"), { renewalNoticeDays: 1 }),
    );
  });

  test("an admin saves the panel", async () => {
    await assertSucceeds(
      setDoc(doc(as(ADMIN), "config", "app"), {
        viable: 12,
        renewalNoticeDays: 7,
        starterBags: 10,
        updatedAt: TODAY,
      }),
    );
  });

  test("an anonymous visitor cannot write settings", async () => {
    await assertFails(setDoc(doc(anon(), "config", "app"), { viable: 1 }));
  });
});

describe("public edge: buildings and leads", () => {
  test("the registration dropdown reads buildings before sign-in", async () => {
    await assertSucceeds(
      getDocs(query(collection(anon(), "buildings"), orderBy("name"))),
    );
  });

  test("a user cannot create a building", async () => {
    await assertFails(
      setDoc(doc(as(ALICE), "buildings", "b_fake"), {
        name: "ჩემი კორპუსი",
        address: "სადმე",
        geo: { lat: 41.7, lng: 44.8 },
        status: "live",
      }),
    );
  });

  test("a user cannot open their own building for service", async () => {
    // The density gate: only an admin decides when a location goes live.
    await assertFails(
      updateDoc(doc(as(ALICE), "buildings", "b_forming"), { status: "live" }),
    );
  });

  test("an admin creates a building", async () => {
    await assertSucceeds(
      setDoc(doc(as(ADMIN), "buildings", "b_new"), {
        name: "ახალი კორპუსი",
        address: "ვაკე",
        geo: { lat: 41.7, lng: 44.8 },
        status: "forming",
      }),
    );
  });

  test("the landing form files an early-access lead", async () => {
    await assertSucceeds(
      addDoc(collection(anon(), "leads"), {
        name: "ნინო",
        email: "nino@example.com",
        phone: "+995555222222",
        address: "აბაშიძის 12",
        createdAt: TODAY,
        source: "early-access",
      }),
    );
  });

  test("a lead with a malformed email is rejected", async () => {
    await assertFails(
      addDoc(collection(anon(), "leads"), {
        name: "ნინო",
        email: "not-an-email",
        phone: "+995555222222",
        address: "აბაშიძის 12",
        createdAt: TODAY,
        source: "early-access",
      }),
    );
  });

  test("a lead carrying extra fields is rejected", async () => {
    await assertFails(
      addDoc(collection(anon(), "leads"), {
        name: "ნინო",
        email: "nino@example.com",
        phone: "+995555222222",
        address: "აბაშიძის 12",
        createdAt: TODAY,
        source: "early-access",
        role: "admin",
      }),
    );
  });

  test("an anonymous visitor cannot file a building-request lead", async () => {
    await assertFails(
      addDoc(collection(anon(), "leads"), {
        name: "ნინო",
        email: "nino@example.com",
        phone: "+995555222222",
        address: "აბაშიძის 12",
        createdAt: TODAY,
        source: "building-request",
        userId: ALICE,
      }),
    );
  });

  test("a registrant files a building-request under their own uid", async () => {
    await assertSucceeds(
      addDoc(collection(as(ALICE), "leads"), {
        name: "ალისა",
        email: "alice@example.com",
        phone: "+995555000000",
        address: "აბაშიძის 12, ბინა 4",
        createdAt: TODAY,
        source: "building-request",
        userId: ALICE,
      }),
    );
  });

  test("a registrant cannot file one under somebody else's uid", async () => {
    await assertFails(
      addDoc(collection(as(ALICE), "leads"), {
        name: "ალისა",
        email: "alice@example.com",
        phone: "+995555000000",
        address: "აბაშიძის 12, ბინა 4",
        createdAt: TODAY,
        source: "building-request",
        userId: BOB,
      }),
    );
  });

  test("nobody but an admin reads the lead list", async () => {
    await assertFails(getDocs(collection(anon(), "leads")));
    await assertFails(getDocs(collection(as(ALICE), "leads")));
  });

  test("an admin reads the lead list", async () => {
    await assertSucceeds(getDocs(collection(as(ADMIN), "leads")));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 9. Collections nobody declared. Firestore denies unmatched paths by default;
//    this pins that down so a future rule change cannot quietly open a hole.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// SMS — closed to every client, including the admin.
//
// 💸 Two collections, two different reasons, one rule.
//
//   `sms` is a log of who we texted and what we said. Every row pairs a
//   subscriber's phone number with a message body, and no screen needs that
//   raw: the admin's delivery statistics come from a server route, aggregated.
//
//   `smsDaily` is the spending ceiling. A counter a client could write is not a
//   ceiling, it is a suggestion - lower it and the cap is gone, raise it and the
//   balance is.
//
// The Admin SDK bypasses these rules entirely, which is the point: only code
// holding the service-account key may touch either one.
// ─────────────────────────────────────────────────────────────────────────────

describe("sms log and daily cap are closed to everyone", () => {
  const REF = "rnw-3f9c2b1d4e5f6071";

  test("a subscriber cannot read the messages sent to them", async () => {
    await assertFails(getDoc(doc(as(ALICE), "sms", REF)));
  });

  test("an admin cannot read the log either", async () => {
    // Deliberate. The numbers an admin needs are aggregated server-side; direct
    // access would put every subscriber's phone number one console away.
    await assertFails(getDoc(doc(as(ADMIN), "sms", REF)));
  });

  test("a courier cannot read the log", async () => {
    await assertFails(getDoc(doc(as(COURIER), "sms", REF)));
  });

  test("nobody can forge a delivery record", async () => {
    // The delivery rate in the contract is computed from this collection.
    for (const who of [anon(), as(ALICE), as(COURIER), as(ADMIN)]) {
      await assertFails(
        setDoc(doc(who, "sms", REF), { delivery: "Delivered", to: "995599123456" }),
      );
    }
  });

  test("nobody can raise or reset the daily cap", async () => {
    for (const who of [anon(), as(ALICE), as(COURIER), as(ADMIN)]) {
      await assertFails(setDoc(doc(who, "smsDaily", "2026-09-18"), { reserved: 0 }));
    }
  });

  test("nobody can read how much of the cap is spent", async () => {
    await assertFails(getDoc(doc(as(ADMIN), "smsDaily", "2026-09-18")));
  });
});

describe("the password-reset rate limit is closed to everyone", () => {
  const KEY = "0f".repeat(32);

  test("nobody reads it, not even an admin", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "passwordResets", KEY), {
        lastAt: TODAY,
        day: "2026-08-02",
        count: 5,
      });
    });
    for (const who of [anon(), as(ALICE), as(COURIER), as(ADMIN)]) {
      await assertFails(getDoc(doc(who, "passwordResets", KEY)));
    }
    await assertFails(getDocs(collection(as(ADMIN), "passwordResets")));
  });

  test("nobody resets their own counter", async () => {
    for (const who of [anon(), as(ALICE), as(ADMIN)]) {
      await assertFails(
        setDoc(doc(who, "passwordResets", KEY), { lastAt: TODAY, day: "2026-08-02", count: 0 }),
      );
    }
  });
});

describe("auditLogs: the admin history is append-only", () => {
  /** A line as `addAuditLine` writes it. */
  const line = (uid, extra = {}) => ({
    createdAt: serverTimestamp(),
    actorUid: uid,
    action: "building_courier",
    text: "კორპუსს „ჭავჭავაძის 37“ მიება კურიერი ლევანი.",
    ...extra,
  });

  test("an admin writes a line together with the change it describes", async () => {
    const db = as(ADMIN);
    const batch = writeBatch(db);
    batch.update(doc(db, "buildings", "b_live"), { courierId: COURIER });
    batch.set(doc(collection(db, "auditLogs")), line(ADMIN));
    await assertSucceeds(batch.commit());
  });

  test("an admin's line may name whose account it is about", async () => {
    await assertSucceeds(
      addDoc(collection(as(ADMIN), "auditLogs"), line(ADMIN, { action: "client_building", targetUid: ALICE })),
    );
  });

  test("a refused line takes the change down with it", async () => {
    const db = as(ADMIN);
    const batch = writeBatch(db);
    batch.update(doc(db, "buildings", "b_live"), { courierId: COURIER });
    batch.set(doc(collection(db, "auditLogs")), line(BOB)); // not who is signed in
    await assertFails(batch.commit());
    await env.withSecurityRulesDisabled(async (ctx) => {
      const b = await getDoc(doc(ctx.firestore(), "buildings", "b_live"));
      if (b.data().courierId === COURIER) throw new Error("the change landed without its line");
    });
  });

  test("nobody writes in somebody else's name", async () => {
    await assertFails(addDoc(collection(as(ADMIN), "auditLogs"), line(COURIER)));
  });

  test("nobody chooses the time", async () => {
    await assertFails(
      addDoc(collection(as(ADMIN), "auditLogs"), line(ADMIN, { createdAt: new Date("2026-01-01") })),
    );
  });

  test("only the actions the browser performs, and no extra fields", async () => {
    await assertFails(
      addDoc(collection(as(ADMIN), "auditLogs"), line(ADMIN, { action: "card_refunded" })),
    );
    await assertFails(
      addDoc(collection(as(ADMIN), "auditLogs"), line(ADMIN, { note: "x" })),
    );
    await assertFails(
      addDoc(collection(as(ADMIN), "auditLogs"), line(ADMIN, { text: "" })),
    );
    await assertFails(
      addDoc(collection(as(ADMIN), "auditLogs"), line(ADMIN, { text: "ა".repeat(301) })),
    );
  });

  test("clients and couriers neither write nor read it", async () => {
    for (const uid of [ALICE, COURIER]) {
      await assertFails(addDoc(collection(as(uid), "auditLogs"), line(uid)));
      await assertFails(getDocs(collection(as(uid), "auditLogs")));
    }
    await assertFails(getDocs(collection(anon(), "auditLogs")));
  });

  test("an admin reads it, newest first", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "auditLogs", "l1"), {
        createdAt: NOW,
        actorUid: ADMIN,
        action: "building_opened",
        text: "გაიხსნა კორპუსი.",
      });
    });
    await assertSucceeds(
      getDocs(query(collection(as(ADMIN), "auditLogs"), orderBy("createdAt", "desc"))),
    );
  });

  test("no line is ever changed or deleted, an admin's included", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "auditLogs", "l1"), {
        createdAt: NOW,
        actorUid: ADMIN,
        action: "building_opened",
        text: "გაიხსნა კორპუსი.",
      });
    });
    await assertFails(updateDoc(doc(as(ADMIN), "auditLogs", "l1"), { text: "სხვა" }));
    await assertFails(deleteDoc(doc(as(ADMIN), "auditLogs", "l1")));
  });
});

describe("undeclared paths stay closed", () => {
  test("an admin cannot write to an unknown collection", async () => {
    await assertFails(
      setDoc(doc(as(ADMIN), "config", "flags"), { anything: true }),
    );
  });

  test("an anonymous visitor cannot write to an unknown collection", async () => {
    await assertFails(setDoc(doc(anon(), "config", "flags"), { x: 1 }));
  });
});
