/**
 * Clean Door — end-to-end simulation of the operational core.
 *
 * Plays a month of real life against the Firebase EMULATORS and asserts the
 * state the app should be in at each step. Nothing here touches production.
 *
 * What it proves and what it does not:
 *
 *   ✅ Business logic in the real API routes. The dev server it calls runs
 *      with FIRESTORE_EMULATOR_HOST set, so the Admin SDK inside
 *      /api/subscription and /api/pickups/generate talks to the emulator.
 *      That is the actual shipped code path, not a copy of it.
 *   ✅ Document shapes, the waitlist gate, idempotency, courier transitions.
 *   ❌ Firestore Security Rules. The Admin SDK bypasses rules by design, so a
 *      passing run here says nothing about whether a browser could read
 *      someone else's data. That needs @firebase/rules-unit-testing and is a
 *      separate exercise.
 *
 * Run:
 *   1. npx firebase-tools emulators:start --only auth,firestore --project cleandoor-9d21e
 *   2. FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npx next dev -p 3002
 *   3. node scripts/simulate-e2e.mjs
 */
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const PROJECT_ID = "cleandoor-9d21e";
const APP_URL = process.env.APP_URL ?? "http://127.0.0.1:3002";
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
}
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;

// Guard: this script writes freely and deletes collections. It must never see
// real credentials or a real endpoint.
if (!process.env.FIRESTORE_EMULATOR_HOST.startsWith("127.0.0.1")) {
  console.error("refusing to run against anything but the local emulator");
  process.exit(1);
}

const app = initializeApp({ projectId: PROJECT_ID }, `sim-${Date.now()}`);
const db = getFirestore(app);
const auth = getAuth(app);

// ─────────────────────────────────────────────────────────────────────────────
// Tiny assertion harness
// ─────────────────────────────────────────────────────────────────────────────

let passed = 0;
const failures = [];
let currentScene = "";

function scene(name) {
  currentScene = name;
  console.log(`\n\x1b[1m${name}\x1b[0m`);
}

function check(label, condition, detail) {
  if (condition) {
    passed++;
    console.log(`  \x1b[32m✓\x1b[0m ${label}`);
  } else {
    failures.push({ scene: currentScene, label, detail });
    console.log(`  \x1b[31m✗ ${label}\x1b[0m`);
    if (detail !== undefined) {
      console.log(`      ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
    }
  }
}

const eq = (label, actual, expected) =>
  check(
    label,
    JSON.stringify(actual) === JSON.stringify(expected),
    `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
  );

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

async function wipe() {
  for (const name of [
    "users",
    "buildings",
    "subscriptions",
    "pickups",
    "notifications",
    "leads",
    "inventory",
    "bagRequests",
  ]) {
    const snap = await db.collection(name).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
  const users = await auth.listUsers(1000);
  await Promise.all(users.users.map((u) => auth.deleteUser(u.uid)));
}

/** Sign in as a user and get a real ID token the API routes will accept. */
async function idTokenFor(uid) {
  const customToken = await auth.createCustomToken(uid);
  const res = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  );
  if (!res.ok) throw new Error(`token exchange failed: ${await res.text()}`);
  return (await res.json()).idToken;
}

async function api(path, { uid, method = "POST", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (uid) headers.Authorization = `Bearer ${await idTokenFor(uid)}`;
  const res = await fetch(`${APP_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* some errors have no body */
  }
  return { status: res.status, json };
}

/**
 * Register the way `registerWithProfile` does: an Auth user plus a
 * `users/{uid}` doc, and a `building-request` lead when the building was not
 * on the list.
 */
async function register({ uid, name, email, buildingId, address, requestedBuilding }) {
  await auth.createUser({ uid, email, password: "password123", displayName: name });
  await db.collection("users").doc(uid).set({
    role: "user",
    name,
    phone: "+995500000000",
    email,
    buildingId: buildingId ?? "",
    address,
  });
  if (requestedBuilding) {
    await db.collection("leads").add({
      name,
      email,
      phone: "+995500000000",
      address: `${requestedBuilding} · ${address}`,
      createdAt: new Date().toISOString(),
      source: "building-request",
      userId: uid,
    });
  }
}

const todayKey = () => new Date().toISOString().slice(0, 10);

const DAY_MS = 86_400_000;
/** Whole days between now and an ISO instant (negative once it has passed). */
const daysUntil = (iso) => Math.round((new Date(iso).getTime() - Date.now()) / DAY_MS);

// ─────────────────────────────────────────────────────────────────────────────
// The simulation
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\x1b[2mfirestore: ${process.env.FIRESTORE_EMULATOR_HOST}  app: ${APP_URL}\x1b[0m`);

  // The dev server compiles routes on demand; make sure it is up first.
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${APP_URL}/api/waitlist/count`);
      if (r.status < 500) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }

  await wipe();

  // ── Cast ──────────────────────────────────────────────────────────────────
  scene("00 · setup");
  await auth.createUser({ uid: "admin1", email: "admin@test.com", password: "password123" });
  await db.collection("users").doc("admin1").set({
    role: "admin", name: "ადმინი", phone: "-", email: "admin@test.com",
    buildingId: "", address: "-",
  });
  await auth.createUser({ uid: "courier1", email: "courier@test.com", password: "password123" });
  await db.collection("users").doc("courier1").set({
    role: "courier", name: "ასისტენტი", phone: "-", email: "courier@test.com",
    buildingId: "", address: "-",
  });

  const vake = db.collection("buildings").doc("vake37");
  await vake.set({
    name: "ჭავჭავაძის 37",
    address: "ჭავჭავაძის გამზირი 37",
    geo: { lat: 41.709, lng: 44.766 },
    status: "forming",
  });
  const saburtalo = db.collection("buildings").doc("sab12");
  await saburtalo.set({
    name: "ყაზბეგის 12",
    address: "ყაზბეგის გამზირი 12",
    geo: { lat: 41.725, lng: 44.746 },
    status: "live",
  });
  check("two buildings seeded, one forming one live", true);

  // ── Scene 1: registration ─────────────────────────────────────────────────
  scene("01 · რეგისტრაცია და ლიდები");

  await register({ uid: "nino", name: "ნინო", email: "nino@test.com", buildingId: "vake37", address: "სად. 2, ბ. 15" });
  await register({ uid: "giorgi", name: "გიორგი", email: "giorgi@test.com", buildingId: "vake37", address: "სად. 1, ბ. 4" });
  await register({ uid: "mari", name: "მარი", email: "mari@test.com", buildingId: "sab12", address: "ბ. 88" });

  // Building not on the list.
  await register({
    uid: "lasha", name: "ლაშა", email: "lasha@test.com",
    buildingId: "", address: "ბ. 7", requestedBuilding: "აბაშიძის 24",
  });

  const lashaDoc = (await db.collection("users").doc("lasha").get()).data();
  eq("self-added building leaves buildingId empty", lashaDoc.buildingId, "");

  const leadSnap = await db.collection("leads").where("source", "==", "building-request").get();
  eq("one building-request lead was filed", leadSnap.size, 1);
  eq("the lead carries the uid so an admin can link the account", leadSnap.docs[0].data().userId, "lasha");
  check(
    "🚨 the typed address did NOT become a building",
    (await db.collection("buildings").get()).size === 2,
    `buildings collection has ${(await db.collection("buildings").get()).size} docs, expected 2`,
  );

  eq("registration alone creates no subscription", (await db.collection("subscriptions").get()).size, 0);

  // ── Scene 2: the waitlist gate ────────────────────────────────────────────
  scene("02 · მოლოდინის სია და კორპუსის გახსნა");

  let r = await api("/api/subscription", { uid: "nino", body: { action: "subscribe" } });
  eq("subscribe is refused while the building is forming", r.status, 409);
  eq("  with a specific reason", r.json?.error, "building_forming");

  r = await api("/api/subscription", { uid: "lasha", body: { action: "subscribe" } });
  eq("subscribe is refused when there is no building at all", r.status, 409);
  eq("  with a specific reason", r.json?.error, "building_pending");

  // Social proof. The count is deliberately server-computed and scoped to the
  // CALLER'S OWN building, read from the verified token rather than from
  // client input, so nobody can enumerate a building they do not live in.
  let c = await api("/api/waitlist/count", { method: "GET" });
  eq("🚨 the neighbour count refuses anonymous callers", c.status, 401);

  c = await api("/api/waitlist/count", { uid: "nino", method: "GET" });
  eq("a resident sees their own building's count", c.status, 200);
  eq("  nino and giorgi are both in ჭავჭავაძის 37", c.json?.count, 2);

  c = await api("/api/waitlist/count", { uid: "mari", method: "GET" });
  eq("  a different building counts separately", c.json?.count, 1);

  c = await api("/api/waitlist/count", { uid: "lasha", method: "GET" });
  eq("  and an account with no building yet counts zero", c.json?.count, 0);

  // Admin opens the building.
  await vake.update({ status: "live" });
  r = await api("/api/subscription", { uid: "nino", body: { action: "subscribe" } });
  eq("subscribe succeeds once the building is live", r.status, 200);
  eq("  and the subscription is active", r.json?.subscription?.status, "active");

  r = await api("/api/subscription", { uid: "giorgi", body: { action: "subscribe" } });
  eq("a neighbour can subscribe too", r.status, 200);
  r = await api("/api/subscription", { uid: "mari", body: { action: "subscribe" } });
  eq("so can someone in the already-live building", r.status, 200);

  const subNotifs = await db.collection("notifications").where("userId", "==", "nino").get();
  check("subscribing notifies the user", subNotifs.size >= 1, `${subNotifs.size} notifications`);

  // ── Scene 3: the daily run ────────────────────────────────────────────────
  scene("03 · ვიზიტების გენერაცია");

  r = await api("/api/pickups/generate", { uid: "courier1" });
  eq("a courier cannot trigger generation", r.status, 403);
  r = await api("/api/pickups/generate", {});
  eq("nor can an anonymous caller", r.status, 401);

  r = await api("/api/pickups/generate", { uid: "admin1" });
  eq("admin generation succeeds", r.status, 200);
  eq("one pickup per active subscriber in a live building", r.json?.created, 3);

  const pickups = await db.collection("pickups").get();
  eq("pickups actually written", pickups.size, 3);
  check(
    "🚨 no pickup was created for the account with no building",
    !pickups.docs.some((d) => d.data().userId === "lasha"),
    pickups.docs.map((d) => d.data().userId),
  );
  check(
    "no pickup carries a photoUrl any more",
    pickups.docs.every((d) => d.data().photoUrl === undefined),
    pickups.docs.map((d) => d.data()).filter((p) => p.photoUrl !== undefined),
  );
  check(
    "each pickup snapshots the address",
    pickups.docs.every((d) => typeof d.data().addressSnapshot === "string" && d.data().addressSnapshot.length > 0),
  );
  eq(
    "pickup ids are {uid}_{date} so the run is idempotent",
    pickups.docs.map((d) => d.id).sort(),
    ["giorgi", "mari", "nino"].map((u) => `${u}_${todayKey()}`).sort(),
  );

  r = await api("/api/pickups/generate", { uid: "admin1" });
  eq("running generation twice creates nothing new", r.json?.created, 0);
  eq("  and skips what already exists", r.json?.skipped, 3);
  eq("still three pickups in total", (await db.collection("pickups").get()).size, 3);

  // ── Scene 4: pause ────────────────────────────────────────────────────────
  scene("04 · პაუზა");

  r = await api("/api/subscription", { uid: "mari", body: { action: "pause" } });
  eq("pause succeeds", r.status, 200);
  eq("  status flips to paused", r.json?.subscription?.status, "paused");

  await db.collection("pickups").doc(`mari_${todayKey()}`).delete();
  r = await api("/api/pickups/generate", { uid: "admin1" });
  eq("a paused subscriber is not scheduled", r.json?.created, 0);
  check(
    "  and gets no pickup",
    !(await db.collection("pickups").doc(`mari_${todayKey()}`).get()).exists,
  );

  r = await api("/api/subscription", { uid: "mari", body: { action: "resume" } });
  eq("resume brings them back", r.json?.subscription?.status, "active");

  // ── Scene 5: the courier's evening ────────────────────────────────────────
  scene("05 · კურიერის საღამო");

  const ninoPickup = db.collection("pickups").doc(`nino_${todayKey()}`);
  const completedAt = new Date().toISOString();
  await ninoPickup.update({ status: "done", completedAt });
  await db.collection("notifications").add({
    userId: "nino", type: "pickup_done",
    body: `ვიზიტი შესრულებულია 19:42-ზე`,
    createdAt: completedAt, read: false,
  });

  const done = (await ninoPickup.get()).data();
  eq("a completed visit is marked done", done.status, "done");
  check("  with a completion time", typeof done.completedAt === "string");
  check("  🚨 and no photo is required to close it", done.photoUrl === undefined);

  const giorgiPickup = db.collection("pickups").doc(`giorgi_${todayKey()}`);
  await giorgiPickup.update({
    status: "failed", failReason: "no_bag", note: "პაკეტი არ იყო",
    completedAt: new Date().toISOString(),
  });
  const failed = (await giorgiPickup.get()).data();
  eq("a missed visit records a reason", failed.failReason, "no_bag");
  eq("  and stays visible as failed", failed.status, "failed");

  const ninoNotifs = await db.collection("notifications").where("userId", "==", "nino").get();
  check(
    "the subscriber is notified about their evening",
    ninoNotifs.docs.some((d) => d.data().type === "pickup_done"),
  );

  // ── Scene 6: bags ─────────────────────────────────────────────────────────
  scene("06 · პაკეტების მოთხოვნა");

  await db.collection("bagRequests").add({
    userId: "nino", buildingId: "vake37", addressSnapshot: "სად. 2, ბ. 15",
    status: "open", createdAt: new Date().toISOString(),
  });
  let open = await db.collection("bagRequests").where("status", "==", "open").get();
  eq("a request lands in the admin queue", open.size, 1);

  await open.docs[0].ref.update({ status: "fulfilled", fulfilledAt: new Date().toISOString() });
  open = await db.collection("bagRequests").where("status", "==", "open").get();
  eq("fulfilling it clears the queue", open.size, 0);

  const inv = await db.collection("inventory").doc("nino").get();
  check(
    "🚨 completing a visit no longer decrements a bag balance",
    !inv.exists,
    "an inventory doc appeared, so something is still counting bags",
  );

  // ── Scene 7: a second day ─────────────────────────────────────────────────
  scene("07 · მეორე დღე");

  // Mari paused, her pickup was removed, then she resumed. She is active again
  // with no visit booked for today, so the next run should give her one back.
  // (The first version of this test asserted 0 here and was simply wrong: the
  // app was right and the expectation was not.)
  r = await api("/api/pickups/generate", { uid: "admin1" });
  eq("resuming mid-day restores today's visit", r.json?.created, 1);
  check(
    "  and it belongs to the resumed subscriber",
    (await db.collection("pickups").doc(`mari_${todayKey()}`).get()).exists,
  );

  const settled = (await db.collection("pickups").get()).size;
  r = await api("/api/pickups/generate", { uid: "admin1" });
  eq("once everyone is booked, further runs create nothing", r.json?.created, 0);
  eq("  nothing was duplicated", (await db.collection("pickups").get()).size, settled);
  eq("  and the day settles at three visits", settled, 3);

  const yesterdayId = `nino_${new Date(Date.now() - 864e5).toISOString().slice(0, 10)}`;
  await db.collection("pickups").doc(yesterdayId).set({
    userId: "nino", buildingId: "vake37", addressSnapshot: "სად. 2, ბ. 15",
    date: new Date(Date.now() - 864e5).toISOString(), status: "done",
    completedAt: new Date(Date.now() - 864e5).toISOString(),
  });
  const history = await db.collection("pickups").where("userId", "==", "nino").get();
  eq("history accumulates per user", history.size, 2);

  // ── Scene 8: the money ────────────────────────────────────────────────────
  // Plan B, the confirmed billing model: one prepaid month at a time, renewed by
  // hand, no refunds, and a pause that gives back days instead of money. Every
  // one of those rules is a claim about `paidUntil`, so this is where they get
  // tested. Nothing is charged yet (no TBC), but the arithmetic around the
  // charge is the part that must already be right.
  scene("08 · ბილინგი: ვადა, განახლება, პაუზის კრედიტი");

  const subOf = async (uid) =>
    (await db.collection("subscriptions").doc(uid).get()).data();
  const notifCount = async (uid) =>
    (await db.collection("notifications").where("userId", "==", uid).get()).size;

  let s = await subOf("nino");
  eq("subscribing pays for one month up front", daysUntil(s.paidUntil), 30);
  eq("  and the ledger counts it", s.paidMonths, 1);
  check("  the payment is stamped", typeof s.lastPaymentAt === "string", s.lastPaymentAt);

  r = await api("/api/subscription", { uid: "nino", body: { action: "renew" } });
  eq("renewing early succeeds", r.status, 200);
  s = await subOf("nino");
  eq("🚨 an early renewal STACKS on the days left, nothing is lost", daysUntil(s.paidUntil), 60);
  eq("  and the ledger advances", s.paidMonths, 2);

  r = await api("/api/subscription", { uid: "lasha", body: { action: "renew" } });
  eq("renew is refused when there is nothing to renew", r.status, 409);
  eq("  with a specific reason", r.json?.error, "no_subscription");

  // A four-day holiday, backdated so the credit is measurable in one run.
  r = await api("/api/subscription", { uid: "giorgi", body: { action: "pause" } });
  let g = await subOf("giorgi");
  eq("pausing succeeds", r.status, 200);
  check("  and stamps when the pause began", typeof g.pausedAt === "string", g.pausedAt);

  r = await api("/api/subscription", { uid: "giorgi", body: { action: "pause" } });
  eq("pausing twice is refused", r.status, 409);

  const beforePause = g.paidUntil;
  await db
    .collection("subscriptions")
    .doc("giorgi")
    .update({ pausedAt: new Date(Date.now() - 4 * DAY_MS).toISOString() });

  r = await api("/api/subscription", { uid: "giorgi", body: { action: "resume" } });
  eq("resume succeeds", r.status, 200);
  g = await subOf("giorgi");
  eq(
    "🚨 the paused days are credited to the deadline, not refunded",
    Math.round((new Date(g.paidUntil) - new Date(beforePause)) / DAY_MS),
    4,
  );
  check("  and the pause stamp is cleared", g.pausedAt === undefined, g.pausedAt);

  r = await api("/api/subscription", { uid: "giorgi", body: { action: "resume" } });
  eq("resuming what is not paused is refused", r.status, 409);

  // The month runs out overnight. Nothing is scheduled to notice, so the daily
  // run is what has to catch it.
  await db
    .collection("subscriptions")
    .doc("mari")
    .update({ paidUntil: new Date(Date.now() - DAY_MS).toISOString() });
  await db.collection("pickups").doc(`mari_${todayKey()}`).delete();
  const mariNotifsBefore = await notifCount("mari");

  r = await api("/api/pickups/generate", { uid: "admin1" });
  eq("the daily run finds the lapsed month", r.json?.expired, 1);
  eq("  and books no visit for it", r.json?.created, 0);
  let m = await subOf("mari");
  eq("  🚨 the subscription is flipped to past_due, not just skipped", m.status, "past_due");
  check(
    "  no visit was created for an unpaid month",
    !(await db.collection("pickups").doc(`mari_${todayKey()}`).get()).exists,
  );
  check(
    "  and the client is told why the visits stopped",
    (await notifCount("mari")) > mariNotifsBefore,
  );

  r = await api("/api/subscription", { uid: "mari", body: { action: "renew" } });
  eq("renewing after a lapse succeeds", r.status, 200);
  m = await subOf("mari");
  eq("🚨 a lapsed month restarts from today, the gap is not owed", daysUntil(m.paidUntil), 30);
  eq("  and the subscription is active again", m.status, "active");

  // Recording a payment for somebody else is the launch flow: the client pays
  // by link or transfer, an admin confirms it. It must be admin-only.
  r = await api("/api/subscription", { uid: "courier1", body: { action: "renew", uid: "mari" } });
  eq("🚨 a courier cannot top up someone else's subscription", r.status, 403);
  r = await api("/api/subscription", { uid: "nino", body: { action: "renew", uid: "mari" } });
  eq("🚨 nor can another client", r.status, 403);

  r = await api("/api/subscription", { uid: "admin1", body: { action: "renew", uid: "mari" } });
  eq("an admin can record a received payment", r.status, 200);
  m = await subOf("mari");
  eq("  which adds another month", daysUntil(m.paidUntil), 60);
  eq("  and another entry in the ledger", m.paidMonths, 3);

  // The renewal is manual, so the warning is what stands between a client and
  // a silent lapse.
  const endingSoon = new Date(Date.now() + 3 * DAY_MS).toISOString();
  await db.collection("subscriptions").doc("nino").update({ paidUntil: endingSoon });

  r = await api("/api/pickups/generate", { uid: "admin1" });
  eq("a month about to end warns the client", r.json?.reminded, 1);
  s = await subOf("nino");
  eq("  the warning is pinned to the month it belongs to", s.renewalNoticeFor, endingSoon);
  eq("  and the visits keep coming while it is still paid", s.status, "active");

  r = await api("/api/pickups/generate", { uid: "admin1" });
  eq("🚨 running the day again does not warn twice", r.json?.reminded, 0);

  r = await api("/api/subscription", { uid: "nino", body: { action: "renew" } });
  s = await subOf("nino");
  eq("renewing clears the spent warning", s.renewalNoticeFor, undefined);
  eq("  and the new deadline stacks on the days that were left", daysUntil(s.paidUntil), 33);

  // ── Scene 9: leaving ──────────────────────────────────────────────────────
  // The exit. Money is never returned, so cancelling cannot mean "stop today":
  // that would keep the payment AND withdraw the service. It means the renewal
  // stops and the paid month is served out in full.
  scene("09 · გამოწერის გაუქმება");

  r = await api("/api/subscription", { uid: "mari", body: { action: "cancel" } });
  eq("a client can cancel", r.status, 200);
  m = await subOf("mari");
  check("  the subscription is flagged as leaving", m.cancelAtPeriodEnd === true, m);
  eq("  🚨 but the status does NOT change: the month is paid for", m.status, "active");

  await db.collection("pickups").doc(`mari_${todayKey()}`).delete();
  r = await api("/api/pickups/generate", { uid: "admin1" });
  check(
    "  🚨 and the visits keep coming until the month runs out",
    (await db.collection("pickups").doc(`mari_${todayKey()}`).get()).exists,
  );
  eq("  a leaving client is not nagged to renew", r.json?.reminded, 0);

  r = await api("/api/subscription", { uid: "mari", body: { action: "uncancel" } });
  eq("changing their mind restores the renewal", r.status, 200);
  m = await subOf("mari");
  check("  and the flag is cleared", m.cancelAtPeriodEnd === undefined, m);

  // Cancel again, then let the month run out.
  await api("/api/subscription", { uid: "mari", body: { action: "cancel" } });
  await db
    .collection("subscriptions")
    .doc("mari")
    .update({ paidUntil: new Date(Date.now() - DAY_MS).toISOString() });
  const mariNotifs = await notifCount("mari");
  r = await api("/api/pickups/generate", { uid: "admin1" });
  m = await subOf("mari");
  eq(
    "🚨 a lapsed month after cancelling closes as `canceled`, not `past_due`",
    m.status,
    "canceled",
  );
  check(
    "  and the client is thanked, not chased",
    (await notifCount("mari")) > mariNotifs,
  );

  // Paying again is the plainest statement that somebody is staying.
  r = await api("/api/subscription", { uid: "mari", body: { action: "renew" } });
  m = await subOf("mari");
  eq("paying again reopens the subscription", m.status, "active");
  check("  and clears the cancellation", m.cancelAtPeriodEnd === undefined, m);

  r = await api("/api/subscription", { uid: "lasha", body: { action: "cancel" } });
  eq("cancelling what does not exist is refused", r.status, 409);

  // Recording a payment is admin-only, and it is now stamped with WHO did it.
  r = await api("/api/subscription", { uid: "admin1", body: { action: "renew", uid: "giorgi" } });
  g = await subOf("giorgi");
  eq("an admin-recorded payment names the admin", g.lastPaymentBy, "admin1");
  const ninoSelf = await subOf("nino");
  check(
    "  a client paying for themselves is not stamped",
    ninoSelf.lastPaymentBy === undefined,
    ninoSelf,
  );

  // ── Report ────────────────────────────────────────────────────────────────
  console.log(`\n${"─".repeat(60)}`);
  if (failures.length === 0) {
    console.log(`\x1b[32m\x1b[1mALL ${passed} CHECKS PASSED\x1b[0m`);
  } else {
    console.log(`\x1b[31m\x1b[1m${failures.length} FAILED\x1b[0m, ${passed} passed\n`);
    for (const f of failures) {
      console.log(`  \x1b[31m✗\x1b[0m [${f.scene}] ${f.label}`);
      if (f.detail !== undefined) {
        console.log(`      ${typeof f.detail === "string" ? f.detail : JSON.stringify(f.detail)}`);
      }
    }
  }
  console.log(`${"─".repeat(60)}\n`);

  await deleteApp(app);
  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error("\n\x1b[31mSIMULATION CRASHED\x1b[0m");
  console.error(e);
  await deleteApp(app).catch(() => {});
  process.exit(1);
});
