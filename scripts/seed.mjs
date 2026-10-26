/**
 * Clean Door — Seed / Simulator script (Firebase Admin SDK).
 *
 * Fills the database as if the app had lived for months across 10 buildings, so
 * the courier's round, the collection queue and the history screens have
 * something real to show. One client is not a route: with a single stop the
 * screen that groups a day by district and street has nothing to group.
 *
 * WHAT IT CREATES
 *   - 11 fixed login accounts, all password123: admin@test.com,
 *     courier@test.com (+courier2, +courier3), and one client per state worth
 *     seeing (healthy / ending in 2 days / lapsed / paused / no subscription /
 *     waitlisted / no building)
 *   - 10 buildings, 5 live and 5 forming, across Vake and Saburtalo
 *   - ~58 users spread over them (active / paused / waitlist)
 *   - subscriptions for paying clients
 *   - months of pickups (done + failed) plus today's queue for /staff
 *   - 3 open package requests: two on today's route, one on a lapsed account
 *   - a few notifications for user@test.com
 *
 * 👤 Log in as courier@test.com to see what a courier sees. An admin account on
 * `/staff` shows the same list but the admin menu around it, which is the whole
 * screen except the part being tested.
 *
 * ☎️ PHONES ARE DELIBERATELY UNSENDABLE. Every seeded number is `32XXXXXXX`, a
 * Tbilisi landline, which `parsePhone` rejects as "not-mobile" so `notifyUser`
 * records "no-phone" and stops. They used to be `5XXXXXXXX`, which this app
 * accepts as a perfectly good mobile: seeding a demo therefore armed the 08:00
 * run to text thirty STRANGERS the next morning about a subscription they had
 * never bought, and to bill us for it. `npm run audit:phones` will list them as
 * unusable, which is exactly what they are.
 *
 * To receive a real message during a test, use an account you made by hand with
 * your own number. Nothing seeded should ever reach a handset.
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
//
// 🗺️ `district` is what orders the courier's day since the map was deleted on
// 2026-09-05, so a seeded building without one lands at the END of the route
// under "უბანი მითითებული არ არის". The whole demo used to look like that,
// which made the one thing this data exists to show - Vake first, then
// Saburtalo, up the street inside each - impossible to see.
//
// The street stems match `scripts/set-districts.mjs`, which is what classifies
// buildings an admin adds by hand.
//
// ⚠️ თამარაშვილის 15 is deliberately left WITHOUT a district. Two reasons: I am
// not certain which of the two it belongs to (it runs along the boundary), and
// a demo with one incomplete record shows what an incomplete record does to a
// courier's screen. Give it a district here and in `set-districts.mjs` once
// somebody who knows the city says which.
const BUILDINGS = [
  { name: "ჭავჭავაძის 37, კორპ. A", address: "ილია ჭავჭავაძის გამზ. 37", district: "vake",      status: "live",    active: 10, paused: 2, waitlist: 0 },
  { name: "ჭავჭავაძის 37, კორპ. B", address: "ილია ჭავჭავაძის გამზ. 37", district: "vake",      status: "live",    active: 9,  paused: 1, waitlist: 0 },
  { name: "აბაშიძის 24",            address: "კ. აბაშიძის ქ. 24",         district: "vake",      status: "live",    active: 8,  paused: 2, waitlist: 0 },
  { name: "ვაჟა-ფშაველას 71",       address: "ვაჟა-ფშაველას გამზ. 71",    district: "saburtalo", status: "forming", active: 0,  paused: 0, waitlist: 6 },
  { name: "ვაჟა-ფშაველას 45",       address: "ვაჟა-ფშაველას გამზ. 45",    district: "saburtalo", status: "forming", active: 0,  paused: 0, waitlist: 5 },
  { name: "პეკინის 30",             address: "პეკინის გამზ. 30",          district: "saburtalo", status: "forming", active: 0,  paused: 0, waitlist: 8 },
  { name: "ნუცუბიძის 145",          address: "ნუცუბიძის ქ. 145",          district: "saburtalo", status: "forming", active: 0,  paused: 0, waitlist: 3 },
  { name: "დელისის 8",              address: "დელისის ქ. 8",              district: "saburtalo", status: "forming", active: 0,  paused: 0, waitlist: 0 },
  { name: "ყაზბეგის 12",            address: "ალ. ყაზბეგის გამზ. 12",     district: "saburtalo", status: "live",    active: 2,  paused: 0, waitlist: 0 },
  { name: "თამარაშვილის 15",        address: "მ. თამარაშვილის ქ. 15",     district: null,        status: "live",    active: 1,  paused: 0, waitlist: 0 },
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

/**
 * 🔑 How the courier gets in (`users/{uid}.access`, see src/lib/access.ts),
 * mixed the way a real street is: mostly keypads, some chip-only doors, the
 * odd guard or open door, and one in ten never answered, so the courier's
 * card, the portal reminder and the admin's per-building count all have
 * something to show.
 */
function seedAccess() {
  const roll = Math.random();
  const updatedAt = new Date().toISOString();
  if (roll < 0.1) return undefined;
  if (roll < 0.65) {
    const access = { method: "code", code: String(rand(1000, 9999)), updatedAt };
    if (Math.random() < 0.25) access.note = `ჭიშკარი ${rand(100, 999)}#`;
    return access;
  }
  if (roll < 0.82) return { method: "chip", updatedAt };
  if (roll < 0.93) return { method: "guard", note: "დაცვა პირველ სართულზე", updatedAt };
  return { method: "open", updatedAt };
}

function newUser(buildingId, buildingAddress) {
  const uid = db.collection("users").doc().id;
  return {
    uid,
    role: "user",
    name: `${pick(FIRST)} ${pick(LAST)}`,
    // ☎️ A Tbilisi LANDLINE, and that is the point. Seeded numbers used to be
    // `5XXXXXXXX`, which is a valid Georgian mobile as far as this app is
    // concerned: the 08:00 run would have texted thirty strangers about a
    // subscription they never bought, the morning after a demo was seeded.
    // `32X` fails `parsePhone` with "not-mobile", so `notifyUser` records
    // "no-phone" and sends nothing. See the note on PHONES below.
    phone: `32${rand(1000000, 9999999)}`,
    email: `seed_user${++userSeq}@example.com`,
    buildingId,
    address: `${buildingAddress.split(",")[0]}, სად. ${rand(1, 4)}, ბ. ${rand(1, 90)}`,
    ...withAccess(seedAccess()),
    _seed: true,
  };
}

function withAccess(access) {
  return access ? { access } : {};
}

/**
 * When a seeded visit was completed.
 *
 * ⏰ 10:00-12:00 Tbilisi (06:00-08:00 UTC), which is the round the product
 * actually sells. It used to seed 19:00-22:00, from back when Clean Door was
 * an evening service: every historical visit in the demo said the courier came
 * at twenty past eight in the evening, on screens built to prove the morning
 * round works.
 */
function visitTimeISO(dayYmd) {
  return `${dayYmd}T${pad2(rand(6, 7))}:${pad2(rand(0, 59))}:00.000Z`;
}

/**
 * One historical/today pickup. `today=true` biases toward pending.
 *
 * ⚠️ No `photoUrl`. The founders killed photo proof on 2026-07-30 and nothing
 * reads the field any more; seeding it put a picsum URL on every visit and made
 * the demo database look like the feature still existed.
 */
function pickupDoc(user, dayYmd, { today = false, forceDone = false } = {}) {
  const base = {
    userId: user.uid,
    buildingId: user.buildingId,
    addressSnapshot: user.address,
    date: `${dayYmd}T12:00:00.000Z`,
    _seed: true,
  };
  let status;
  if (forceDone) status = "done";
  else if (today) status = chance(0.6) ? "pending" : chance(0.75) ? "done" : "failed";
  else status = chance(0.1) ? "failed" : "done";

  if (status === "done") {
    return { ...base, status, completedAt: visitTimeISO(dayYmd) };
  }
  if (status === "failed") {
    const note = pick(FAIL_NOTES);
    return {
      ...base,
      status,
      failReason: pick(FAIL_REASONS),
      note: note || undefined,
      completedAt: visitTimeISO(dayYmd),
    };
  }
  return { ...base, status: "pending" };
}

/**
 * How much lived-in history a client gets.
 *
 * The named accounts get four months, because that is where the history screen,
 * the month groupings and the streak counters are actually inspected. The
 * synthetic crowd gets five weeks: they exist to make the route, the density
 * page and the admin lists realistic, and giving 60 of them four months each
 * would quadruple the write volume for data nobody scrolls to.
 */
const HISTORY_DAYS_NAMED = 120;
const HISTORY_DAYS_CROWD = 35;

/**
 * Fill in a client's past visits.
 *
 * `stopDaysAgo` is when service ended for this client (they paused, or their
 * month lapsed): no visit is written more recently than that, because a courier
 * does not call on somebody who is not being served. That is what makes a
 * paused or expired account look truthful rather than merely flagged.
 */
async function seedPickups(
  writer,
  user,
  { days = HISTORY_DAYS_CROWD, stopDaysAgo = 0, today = "none" } = {},
) {
  for (let i = days; i >= 1; i--) {
    if (i < stopDaysAgo) continue;
    if (chance(0.06)) continue; // occasional gap day
    const day = ymd(i);
    await writer.set(db.collection("pickups").doc(`${user.uid}_${day}`), pickupDoc(user, day));
  }
  if (today !== "none") {
    const day = ymd(0);
    await writer.set(
      db.collection("pickups").doc(`${user.uid}_${day}`),
      pickupDoc(user, day, { today: true, forceDone: today === "done" }),
    );
  }
}

const iso = (daysFromNow) =>
  new Date(Date.now() + daysFromNow * 86_400_000).toISOString();

/**
 * A subscription.
 *
 * `paidUntil` is not decoration: a document without it counts as unpaid, so the
 * daily generator would flip every seeded client to `past_due` and the demo
 * database would show no service at all.
 *
 * `daysLeft` is explicit rather than random for the named accounts, because the
 * states worth testing (a month ending in two days, a month that lapsed last
 * week) cannot be reached any other way without waiting a real month. The
 * synthetic crowd still gets a random spread so the admin lists look alive.
 */
function subscriptionDoc(
  status,
  { daysLeft = rand(1, 30), pausedDaysAgo = null, months = null } = {},
) {
  return {
    status,
    tbcRecurringId: "seed_mock",
    planId: "daily",
    paidMonths: months ?? rand(1, 6),
    paidUntil: iso(daysLeft),
    lastPaymentAt: iso(daysLeft - 30),
    ...(status === "paused"
      ? { pausedAt: iso(-(pausedDaysAgo ?? rand(1, 5))) }
      : {}),
    _seed: true,
  };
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
  for (const col of ["pickups", "notifications", "subscriptions", "bagRequests", "users", "buildings", "leads"]) {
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
      // Omitted rather than written as null: a missing district is the shape a
      // legacy document actually has, and that is the path being demonstrated.
      ...(b.district ? { district: b.district } : {}),
      status: b.status,
      // ⚠️ `geo` is no longer written. Coordinates drove a Leaflet map that was
      // deleted on 2026-09-05; nothing has read the field since, and seeding it
      // made the demo database look like the map was still there.
      _seed: true,
    });
  }
  await writer.flush();

  // ── Named test accounts ───────────────────────────────────────────────────
  //
  // One per state a tester needs to SEE. Billing states in particular cannot be
  // reached by clicking: a month that ends in two days, or one that lapsed last
  // week, would otherwise take a real month of waiting. So they are seeded
  // directly, and every one of them is a real login.
  console.log("· creating named test accounts …");
  const homeBuilding = BUILDINGS[0];
  const homeBuildingId = buildingIds[0];
  const secondBuilding = BUILDINGS[1];
  const secondBuildingId = buildingIds[1];
  const waitlistIdx = BUILDINGS.findIndex((b) => b.name === "ვაჟა-ფშაველას 71");
  const waitlistBuilding = BUILDINGS[waitlistIdx];
  const waitlistBuildingId = buildingIds[waitlistIdx];

  const STAFF = [
    { email: "admin@test.com", role: "admin", name: "ადმინი ტესტი", phone: "322000001" },
    { email: "courier@test.com", role: "courier", name: "ლევანი კურიერი", phone: "322000002" },
    { email: "courier2@test.com", role: "courier", name: "ბექა კურიერი", phone: "322000012" },
    { email: "courier3@test.com", role: "courier", name: "ანა კურიერი", phone: "322000013" },
  ];
  for (const s of STAFF) {
    await ensureAccount(s.email, "password123", {
      role: s.role, name: s.name, phone: s.phone, buildingId: "", address: "-",
    });
  }

  /**
   * `sub: null` means no subscription document at all, which is a different
   * state from an expired one and drives a different screen.
   * `stopDaysAgo` keeps the visit history honest: service stops when the money
   * or the pause says it stops.
   */
  const CLIENTS = [
    {
      email: "user@test.com", name: "გიორგი მომხმარებელი", phone: "322000003",
      buildingId: homeBuildingId, address: `${homeBuilding.address}, სად. 2, ბ. 15`,
      today: "done",
      sub: { status: "active", daysLeft: 18, months: 4 },
      access: { method: "code", code: "2580", note: "ჭიშკარი 147#" },
      note: "ჯანსაღი აქტიური, 4 თვე ისტორია",
    },
    {
      email: "user2@test.com", name: "თამარი ვადიანი", phone: "322000005",
      buildingId: homeBuildingId, address: `${homeBuilding.address}, სად. 1, ბ. 42`,
      today: "pending",
      sub: { status: "active", daysLeft: 2, months: 3 },
      access: { method: "chip" },
      note: "ვადა 2 დღეში იწურება → შეხსენების UI",
    },
    {
      email: "user3@test.com", name: "ირაკლი ვადაგასული", phone: "322000006",
      buildingId: secondBuildingId, address: `${secondBuilding.address}, სად. 3, ბ. 7`,
      today: "none", stopDaysAgo: 4,
      // Stored as `active` with a date in the past, ON PURPOSE. That is exactly
      // what a real lapse looks like the morning after: nothing runs at the
      // moment a month ends, so the document still says active until the daily
      // generator repairs it. The portal already shows the truth (status is
      // derived from the date), and the first generation run flips the stored
      // one and reports it. Seeding it as `past_due` would hide that whole
      // mechanism from the tester.
      sub: { status: "active", daysLeft: -4, months: 2 },
      note: "ვადა 4 დღის წინ ამოიწურა → განახლების ღილაკი",
    },
    {
      email: "paused@test.com", name: "ელენე პაუზაზე", phone: "322000007",
      buildingId: homeBuildingId, address: `${homeBuilding.address}, სად. 4, ბ. 3`,
      today: "none", stopDaysAgo: 6,
      sub: { status: "paused", daysLeft: 11, pausedDaysAgo: 6, months: 5 },
      access: { method: "guard" },
      note: "6 დღეა პაუზაზე → resume პაუზის დღეებს დაუმატებს",
    },
    {
      email: "new@test.com", name: "სანდრო ახალი", phone: "322000008",
      buildingId: homeBuildingId, address: `${homeBuilding.address}, სად. 2, ბ. 61`,
      today: "none", history: 0, sub: null,
      note: "ცოცხალ კორპუსში, გამოწერის გარეშე → „გამოწერის დაწყება\"",
    },
    {
      email: "waitlist@test.com", name: "ნინო მოლოდინი", phone: "322000004",
      buildingId: waitlistBuildingId, address: `${waitlistBuilding.address}, სად. 1, ბ. 8`,
      today: "none", history: 0, sub: null,
      note: "forming კორპუსი → მოლოდინის სია + მეზობლების რაოდენობა",
    },
    {
      // buildingId "" is its own state: this person's building was not on the
      // list, so they typed it and an admin still has to create it. The portal
      // must show "address being checked", never the full service UI.
      email: "pending@test.com", name: "ლაშა მისამართი", phone: "322000009",
      buildingId: "", address: "ბ. 22",
      today: "none", history: 0, sub: null,
      note: "კორპუსის გარეშე → „მისამართი მოწმდება\" + ლიდი ადმინთან",
    },
  ];

  const named = [];
  for (const c of CLIENTS) {
    const uid = await ensureAccount(c.email, "password123", {
      role: "user", name: c.name, phone: c.phone,
      buildingId: c.buildingId, address: c.address,
      // new@, waitlist@, pending@ and user3@ have none: the portal reminder.
      ...withAccess(c.access && { ...c.access, updatedAt: new Date().toISOString() }),
    });
    const user = { uid, buildingId: c.buildingId, address: c.address };
    named.push({ ...c, uid });

    if (c.sub) {
      await writer.set(
        db.collection("subscriptions").doc(uid),
        subscriptionDoc(c.sub.status, c.sub),
      );
    }
    await seedPickups(writer, user, {
      days: c.history ?? HISTORY_DAYS_NAMED,
      stopDaysAgo: c.stopDaysAgo ?? 0,
      today: c.today,
    });
  }

  const testUid = named[0].uid;
  // Notifications so the bell has content on the main account, plus the
  // renewal warning on the account whose month is about to end.
  for (let i = 0; i < 3; i++) {
    await writer.set(db.collection("notifications").doc(), {
      userId: testUid,
      type: "pickup_done",
      body: `ვიზიტი შესრულებულია ${pad2(rand(10, 11))}:${pad2(rand(0, 59))}-ზე ✅`,
      createdAt: new Date(Date.now() - i * 86_400_000).toISOString(),
      read: i > 0,
      _seed: true,
    });
  }
  await writer.set(db.collection("notifications").doc(), {
    userId: named[1].uid,
    type: "subscription",
    // The catalogue's own wording. It used to end "…რომ საღამოს სიმშვიდე არ
    // შეწყდეს", which sold an evening service the product stopped being.
    body: "გამოწერის ვადა იწურება. განაახლეთ, რომ ვიზიტები არ შეწყდეს.",
    createdAt: new Date().toISOString(),
    read: false,
    _seed: true,
  });
  await writer.set(db.collection("notifications").doc(), {
    userId: named[2].uid,
    type: "subscription",
    body: "გამოწერის ვადა ამოიწურა. ვიზიტები დროებით შეჩერებულია, განახლება ერთი ღილაკითაა შესაძლებელი.",
    createdAt: iso(-4),
    read: false,
    _seed: true,
  });

  // Open bag requests, so neither the admin's queue nor the courier's header
  // is empty. This is the signal that replaced automatic bag counting.
  //
  // 📦 Three, covering both halves of the flow since 2026-09-06. The first two
  // clients have a visit today, so they appear on `/staff` as "დასარიგებელია: 2
  // შეკვრა" with a button on the flat. The third is the LAPSED account, who
  // gets no visit and therefore no courier: their request can only sit on the
  // admin's card growing older, which is the case that card exists for.
  for (const c of named.slice(0, 3)) {
    await writer.set(db.collection("bagRequests").doc(), {
      userId: c.uid,
      buildingId: c.buildingId,
      addressSnapshot: c.address,
      status: "open",
      createdAt: iso(-rand(0, 2)),
      _seed: true,
    });
  }

  // Synthetic users per building.
  console.log("· creating users, subscriptions, pickups …");
  let counts = { active: 0, paused: 0, waitlist: 0, pickups: 0 };
  for (let bi = 0; bi < BUILDINGS.length; bi++) {
    const b = BUILDINGS[bi];
    const buildingId = buildingIds[bi];

    for (let i = 0; i < b.active; i++) {
      const u = newUser(buildingId, b.address);
      await writer.set(db.collection("users").doc(u.uid), u);
      await writer.set(db.collection("subscriptions").doc(u.uid), subscriptionDoc("active"));
      // Every active crowd client gets today's visit, so /staff opens on a full
      // evening route rather than a handful of rows.
      await seedPickups(writer, u, { today: "auto" });
      counts.active++;
    }
    for (let i = 0; i < b.paused; i++) {
      const u = newUser(buildingId, b.address);
      await writer.set(db.collection("users").doc(u.uid), u);
      const pausedDaysAgo = rand(3, 10);
      await writer.set(
        db.collection("subscriptions").doc(u.uid),
        subscriptionDoc("paused", { pausedDaysAgo }),
      );
      await seedPickups(writer, u, { stopDaysAgo: pausedDaysAgo });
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

  // A `building-request` lead: someone whose building was not on the list and
  // typed it in. Deliberately NOT a building, so the admin gate is testable:
  // the free text stays a lead until an admin creates the real building.
  await writer.set(db.collection("leads").doc(), {
    name: named[6].name,
    email: named[6].email,
    phone: named[6].phone,
    address: "თევდორე მღვდლის ქ. 14 · ბ. 22",
    createdAt: iso(-2),
    source: "building-request",
    userId: named[6].uid,
    _seed: true,
  });
  await writer.flush();

  console.log(`\n✓ Done. Wrote ~${writer.total} documents.\n`);
  console.log("  ყველა პაროლი: password123\n");
  console.log("  ადმინი / კურიერები:");
  for (const s of STAFF) {
    console.log(`    • ${s.email.padEnd(20)} ${s.role === "admin" ? "→ /admin" : "→ /staff"}`);
  }
  console.log("\n  აბონენტები (→ /portal):");
  for (const c of CLIENTS) {
    console.log(`    • ${c.email.padEnd(20)} ${c.note}`);
  }
  console.log(
    `\n  კორპუსი: ${BUILDINGS.length}  |  აბონენტი → აქტიური ${counts.active}, პაუზაზე ${counts.paused}, მოლოდინში ${counts.waitlist}`,
  );
  console.log(
    `  ისტორია: ${HISTORY_DAYS_NAMED} დღე დასახელებულ ექაუნთებზე, ${HISTORY_DAYS_CROWD} დღე დანარჩენებზე.`,
  );
  console.log("  სიმჭიდროვის მდგომარეობები: healthy, loss, ready-to-open, forming, empty.");
  console.log("\n  სატესტო სცენარი: იხ. TESTING.md\n");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("\n✗ Seed failed:", e);
    process.exit(1);
  });
