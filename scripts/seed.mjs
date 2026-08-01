/**
 * Clean Door — Seed / Simulator script (Firebase Admin SDK).
 *
 * Fills the database as if the app had lived for ~1 month across ~10 buildings,
 * so density, courier clustering and history screens have realistic data.
 *
 * WHAT IT CREATES
 *   - 3 fixed login accounts (admin/courier/user @test.com, password: password123)
 *   - 10 buildings across every density health state (healthy / loss / ready /
 *     forming / empty)
 *   - ~58 users spread over the buildings (active / paused / waitlist)
 *   - subscriptions + bag inventory for paying users
 *   - ~1 month of pickups (done + failed) plus today's queue for /staff
 *   - a few notifications for user@test.com
 *
 * SAFE TO RE-RUN: every generated doc carries `_seed: true`; the script deletes
 * previously-seeded docs first, so it never touches real data.
 *
 * HOW TO RUN (from the project root):
 *   1. Make sure `.env.local` has FIREBASE_ADMIN_KEY_BASE64 (already used by the app).
 *   2. npm run seed
 *
 * Then log in at /login with any of the three @test.com accounts (password123).
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── env ──────────────────────────────────────────────────────────────────────
function loadEnvLocal() {
  const p = resolve(__dirname, "..", ".env.local");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2].trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(m[1] in process.env)) process.env[m[1]] = val;
  }
}
loadEnvLocal();

const b64 = process.env.FIREBASE_ADMIN_KEY_BASE64;
if (!b64) {
  console.error(
    "✗ FIREBASE_ADMIN_KEY_BASE64 not found. Add it to .env.local (see .env.example).",
  );
  process.exit(1);
}
const sa = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));

if (!getApps().length) {
  initializeApp({
    credential: cert({
      projectId: sa.project_id,
      clientEmail: sa.client_email,
      privateKey: sa.private_key,
    }),
  });
}
const auth = getAuth();
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

// ── tiny helpers ─────────────────────────────────────────────────────────────
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = (arr) => arr[rand(0, arr.length - 1)];
const chance = (p) => Math.random() < p;
const pad2 = (n) => String(n).padStart(2, "0");
/** UTC calendar day (YYYY-MM-DD) for `daysAgo` days before now. */
function ymd(daysAgo) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

const FIRST = [
  "გიორგი", "ნინო", "დავითი", "მარიამი", "ლუკა", "ანა", "სანდრო", "თამარი",
  "ნიკა", "ელენე", "ლევანი", "სოფო", "ბექა", "ქეთი", "ირაკლი", "მაია",
  "ზურაბი", "თეა", "გელა", "ეკატერინე", "დათო", "სალომე", "ვახტანგი", "ლია",
];
const LAST = [
  "ბერიძე", "კაპანაძე", "გელაშვილი", "ლომიძე", "მაისურაძე", "წიკლაური",
  "ჯავახიშვილი", "ხარაძე", "გოგოლაძე", "ნადირაძე", "ცქიტიშვილი", "აბრამიშვილი",
  "თავაძე", "კვარაცხელია", "ჩხეიძე", "დოლიძე", "ფხაკაძე", "მამულაშვილი",
];
const FAIL_REASONS = ["no_bag", "no_access", "other"];
const FAIL_NOTES = [
  "პაკეტი კართან არ დამხვდა",
  "სადარბაზო დაკეტილი იყო",
  "ზარი არ მუშაობდა",
  "",
  "",
];

// ── building plan ────────────────────────────────────────────────────────────
// active/paused → live subscribers; waitlist → registrants without subscription.
const BUILDINGS = [
  { name: "ჭავჭავაძის 37, კორპ. A", address: "ილია ჭავჭავაძის გამზ. 37", lat: 41.7096, lng: 44.7621, status: "live",    active: 10, paused: 2, waitlist: 0 },
  { name: "ჭავჭავაძის 37, კორპ. B", address: "ილია ჭავჭავაძის გამზ. 37", lat: 41.7099, lng: 44.7625, status: "live",    active: 9,  paused: 1, waitlist: 0 },
  { name: "აბაშიძის 24",            address: "კ. აბაშიძის ქ. 24",         lat: 41.7112, lng: 44.7698, status: "live",    active: 8,  paused: 2, waitlist: 0 },
  { name: "ვაჟა-ფშაველას 71",       address: "ვაჟა-ფშაველას გამზ. 71",    lat: 41.7255, lng: 44.7489, status: "forming", active: 0,  paused: 0, waitlist: 6 },
  { name: "ვაჟა-ფშაველას 45",       address: "ვაჟა-ფშაველას გამზ. 45",    lat: 41.7240, lng: 44.7512, status: "forming", active: 0,  paused: 0, waitlist: 5 },
  { name: "პეკინის 30",             address: "პეკინის გამზ. 30",          lat: 41.7218, lng: 44.7702, status: "forming", active: 0,  paused: 0, waitlist: 8 },
  { name: "ნუცუბიძის 145",          address: "ნუცუბიძის ქ. 145",          lat: 41.7401, lng: 44.7392, status: "forming", active: 0,  paused: 0, waitlist: 3 },
  { name: "დელისის 8",              address: "დელისის ქ. 8",              lat: 41.7361, lng: 44.7440, status: "forming", active: 0,  paused: 0, waitlist: 0 },
  { name: "ყაზბეგის 12",            address: "ალ. ყაზბეგის გამზ. 12",     lat: 41.7188, lng: 44.7565, status: "live",    active: 2,  paused: 0, waitlist: 0 },
  { name: "თამარაშვილის 15",        address: "მ. თამარაშვილის ქ. 15",     lat: 41.7154, lng: 44.7601, status: "live",    active: 1,  paused: 0, waitlist: 0 },
];

// ── batched writer (auto-commits every 400 ops) ──────────────────────────────
class Writer {
  constructor() {
    this.batch = db.batch();
    this.n = 0;
    this.total = 0;
  }
  set(ref, data) {
    this.batch.set(ref, data);
    this.n++;
    this.total++;
    if (this.n >= 400) return this.flush();
  }
  async flush() {
    if (this.n === 0) return;
    await this.batch.commit();
    this.batch = db.batch();
    this.n = 0;
  }
}

async function deleteSeeded(col) {
  const snap = await db.collection(col).where("_seed", "==", true).get();
  let batch = db.batch();
  let c = 0;
  for (const doc of snap.docs) {
    batch.delete(doc.ref);
    if (++c >= 400) {
      await batch.commit();
      batch = db.batch();
      c = 0;
    }
  }
  if (c > 0) await batch.commit();
  return snap.size;
}

// ── data builders ────────────────────────────────────────────────────────────
let userSeq = 0;

function newUser(buildingId, buildingAddress) {
  const uid = db.collection("users").doc().id;
  return {
    uid,
    role: "user",
    name: `${pick(FIRST)} ${pick(LAST)}`,
    phone: `5${rand(10, 99)}${rand(100000, 999999)}`,
    email: `seed_user${++userSeq}@example.com`,
    buildingId,
    address: `${buildingAddress.split(",")[0]}, სად. ${rand(1, 4)}, ბ. ${rand(1, 90)}`,
    _seed: true,
  };
}

function eveningISO(dayYmd) {
  // ~19:00-22:00 local (Georgia UTC+4) → 15:00-18:00 UTC, same calendar day.
  return `${dayYmd}T${pad2(rand(15, 17))}:${pad2(rand(0, 59))}:00.000Z`;
}

/** One historical/today pickup. `today=true` biases toward pending. */
function pickupDoc(user, dayYmd, { today = false, forceDone = false } = {}) {
  const base = {
    userId: user.uid,
    buildingId: user.buildingId,
    addressSnapshot: user.address,
    date: `${dayYmd}T12:00:00.000Z`,
    photoUrl: "",
    _seed: true,
  };
  let status;
  if (forceDone) status = "done";
  else if (today) status = chance(0.6) ? "pending" : chance(0.75) ? "done" : "failed";
  else status = chance(0.1) ? "failed" : "done";

  if (status === "done") {
    return {
      ...base,
      status,
      photoUrl: `https://picsum.photos/seed/${user.uid}${dayYmd}/400/300`,
      completedAt: eveningISO(dayYmd),
    };
  }
  if (status === "failed") {
    const note = pick(FAIL_NOTES);
    return {
      ...base,
      status,
      failReason: pick(FAIL_REASONS),
      note: note || undefined,
      completedAt: eveningISO(dayYmd),
    };
  }
  return { ...base, status: "pending" };
}

async function seedPickups(writer, user, mode, { forceTodayDone = false } = {}) {
  // History: active users → last 28 days; paused users → older window only.
  for (let i = 28; i >= 1; i--) {
    if (mode === "paused" && i < 10) continue; // paused stopped ~10 days ago
    if (chance(0.06)) continue; // occasional gap day
    const day = ymd(i);
    await writer.set(db.collection("pickups").doc(`${user.uid}_${day}`), pickupDoc(user, day));
  }
  if (mode === "active") {
    const day = ymd(0);
    await writer.set(
      db.collection("pickups").doc(`${user.uid}_${day}`),
      pickupDoc(user, day, { today: true, forceDone: forceTodayDone }),
    );
  }
}

/**
 * A subscription mid-month.
 *
 * `paidUntil` is not decoration: a document without it counts as unpaid, so the
 * daily generator would flip every seeded client to `past_due` and the demo
 * database would show no service at all. Dates are spread from "expires
 * tomorrow" to "just paid" so the portal's renewal warning and the admin's
 * expiry column have something real to render.
 */
function subscriptionDoc(status) {
  const daysRemaining = rand(1, 30);
  const paidUntil = new Date(
    Date.now() + daysRemaining * 86_400_000,
  ).toISOString();
  return {
    status,
    tbcRecurringId: "seed_mock",
    planId: "daily",
    paidMonths: rand(1, 6),
    paidUntil,
    lastPaymentAt: new Date(
      Date.now() - (30 - daysRemaining) * 86_400_000,
    ).toISOString(),
    ...(status === "paused"
      ? { pausedAt: new Date(Date.now() - rand(1, 5) * 86_400_000).toISOString() }
      : {}),
    _seed: true,
  };
}

function inventoryDoc() {
  // ~20% low stock to exercise low-bag warnings (admin + portal).
  const bags = chance(0.2) ? rand(0, 5) : rand(8, 30);
  return { bags, updatedAt: new Date().toISOString(), _seed: true };
}

// ── fixed test accounts ──────────────────────────────────────────────────────
async function ensureAccount(email, password, profile) {
  let user;
  try {
    user = await auth.createUser({ email, password, emailVerified: true });
  } catch (e) {
    if (e.code === "auth/email-already-exists") {
      user = await auth.getUserByEmail(email);
      await auth.updateUser(user.uid, { password });
    } else throw e;
  }
  await db.collection("users").doc(user.uid).set({ ...profile, email, _seed: true });
  return user.uid;
}

// ── main ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log(`\n▶ Seeding project "${sa.project_id}" …\n`);

  console.log("· clearing previous seed data …");
  for (const col of ["pickups", "notifications", "subscriptions", "inventory", "users", "buildings", "leads"]) {
    const n = await deleteSeeded(col);
    if (n) console.log(`  - ${col}: removed ${n}`);
  }

  const writer = new Writer();

  // Buildings first (need their ids).
  console.log("· creating buildings …");
  const buildingIds = [];
  for (const b of BUILDINGS) {
    const ref = db.collection("buildings").doc();
    buildingIds.push(ref.id);
    await writer.set(ref, {
      name: b.name,
      address: b.address,
      geo: { lat: b.lat, lng: b.lng },
      status: b.status,
      _seed: true,
    });
  }
  await writer.flush();

  // Fixed accounts. user@test.com lives in the first (healthy, live) building.
  console.log("· creating fixed test accounts …");
  const homeBuilding = BUILDINGS[0];
  const homeBuildingId = buildingIds[0];
  await ensureAccount("admin@test.com", "password123", {
    role: "admin", name: "ადმინი ტესტი", phone: "555000001", buildingId: "", address: "-",
  });
  await ensureAccount("courier@test.com", "password123", {
    role: "courier", name: "კურიერი ტესტი", phone: "555000002", buildingId: "", address: "-",
  });
  const testUid = await ensureAccount("user@test.com", "password123", {
    role: "user", name: "გიორგი მომხმარებელი", phone: "555000003",
    buildingId: homeBuildingId,
    address: `${homeBuilding.address}, სად. 2, ბ. 15`,
  });
  const testUser = {
    uid: testUid,
    buildingId: homeBuildingId,
    address: `${homeBuilding.address}, სად. 2, ბ. 15`,
  };
  // A loggable waitlist account: lives in a `forming` building with NO
  // subscription, so /portal shows the waitlist state + neighbour count.
  const waitlistIdx = BUILDINGS.findIndex((b) => b.name === "ვაჟა-ფშაველას 71");
  const waitlistBuilding = BUILDINGS[waitlistIdx];
  const waitlistBuildingId = buildingIds[waitlistIdx];
  await ensureAccount("waitlist@test.com", "password123", {
    role: "user", name: "ნინო მოლოდინი", phone: "555000004",
    buildingId: waitlistBuildingId,
    address: `${waitlistBuilding.address}, სად. 1, ბ. 8`,
  });
  // Give user@test.com an active subscription, inventory, full history + today done.
  await writer.set(db.collection("subscriptions").doc(testUid), subscriptionDoc("active"));
  await writer.set(db.collection("inventory").doc(testUid), { bags: 12, updatedAt: new Date().toISOString(), _seed: true });
  await seedPickups(writer, testUser, "active", { forceTodayDone: true });
  // A couple of notifications so the bell has content.
  for (let i = 0; i < 3; i++) {
    await writer.set(db.collection("notifications").doc(), {
      userId: testUid,
      type: "pickup_done",
      body: `ვიზიტი შესრულებულია ${pad2(rand(19, 21))}:${pad2(rand(0, 59))}-ზე ✅`,
      createdAt: new Date(Date.now() - i * 86_400_000).toISOString(),
      read: i > 0,
      _seed: true,
    });
  }

  // Synthetic users per building.
  console.log("· creating users, subscriptions, inventory, pickups …");
  let counts = { active: 0, paused: 0, waitlist: 0, pickups: 0 };
  for (let bi = 0; bi < BUILDINGS.length; bi++) {
    const b = BUILDINGS[bi];
    const buildingId = buildingIds[bi];

    for (let i = 0; i < b.active; i++) {
      const u = newUser(buildingId, b.address);
      await writer.set(db.collection("users").doc(u.uid), u);
      await writer.set(db.collection("subscriptions").doc(u.uid), subscriptionDoc("active"));
      await writer.set(db.collection("inventory").doc(u.uid), inventoryDoc());
      await seedPickups(writer, u, "active");
      counts.active++;
    }
    for (let i = 0; i < b.paused; i++) {
      const u = newUser(buildingId, b.address);
      await writer.set(db.collection("users").doc(u.uid), u);
      await writer.set(db.collection("subscriptions").doc(u.uid), subscriptionDoc("paused"));
      await writer.set(db.collection("inventory").doc(u.uid), inventoryDoc());
      await seedPickups(writer, u, "paused");
      counts.paused++;
    }
    for (let i = 0; i < b.waitlist; i++) {
      const u = newUser(buildingId, b.address);
      await writer.set(db.collection("users").doc(u.uid), u); // no subscription → waitlist
      counts.waitlist++;
    }
  }
  // Early-access leads: a mix of covered streets and NEW addresses, so the
  // admin leads page doubles as a demand map preview.
  console.log("· creating leads …");
  const LEAD_ADDRESSES = [
    "ილია ჭავჭავაძის გამზ. 41",
    "პეკინის გამზ. 12",
    "ვაჟა-ფშაველას გამზ. 33",
    "ალ. ყაზბეგის გამზ. 26",
    "ირ. აბაშიძის ქ. 10",
    "პაოლო იაშვილის ქ. 5",
    "მიცკევიჩის ქ. 18",
    "გამსახურდიას გამზ. 22",
  ];
  for (let i = 0; i < LEAD_ADDRESSES.length; i++) {
    await writer.set(db.collection("leads").doc(), {
      name: `${pick(FIRST)} ${pick(LAST)}`,
      email: `seed_lead${i + 1}@example.com`,
      phone: `5${rand(10, 99)}${rand(100000, 999999)}`,
      address: `${LEAD_ADDRESSES[i]}, ბ. ${rand(1, 60)}`,
      createdAt: new Date(Date.now() - rand(0, 20) * 86_400_000).toISOString(),
      source: "early-access",
      _seed: true,
    });
  }
  await writer.flush();

  console.log(`\n✓ Done. Wrote ~${writer.total} documents.\n`);
  console.log("  Accounts (password123):");
  console.log("    • admin@test.com    → /admin");
  console.log("    • courier@test.com  → /staff");
  console.log(`    • user@test.com     → /portal  (home: ${homeBuilding.name})`);
  console.log(`    • waitlist@test.com → /portal  (waitlist: ${waitlistBuilding.name})`);
  console.log(`\n  Buildings: ${BUILDINGS.length}  |  users → active ${counts.active}, paused ${counts.paused}, waitlist ${counts.waitlist}`);
  console.log("  Density states covered: healthy, loss, ready-to-open, forming, empty.\n");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("\n✗ Seed failed:", e);
    process.exit(1);
  });
