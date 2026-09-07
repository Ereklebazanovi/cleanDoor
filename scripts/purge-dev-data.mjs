/**
 * Remove development data from the project, leaving a clean base to test on.
 *
 * Everything in this database was generated for development (founder, 2026-08-19).
 * The purge still runs in PREVIEW mode by default and prints exactly what it
 * would touch, because a delete that turns out to be wrong has no undo and the
 * cost of looking first is five seconds.
 *
 *   node scripts/purge-dev-data.mjs            preview, changes nothing
 *   node scripts/purge-dev-data.mjs --apply    actually delete
 *   node scripts/purge-dev-data.mjs --apply --reset-sms      also clear the SMS log
 *   node scripts/purge-dev-data.mjs --apply --reset-billing  also clear KEPT users'
 *                                                            subscriptions and history
 *   node scripts/purge-dev-data.mjs --apply --customers      EVERY client goes, seeded
 *                                                            or hand-registered
 *
 * 🧑‍🤝‍🧑 `--customers` exists because `_seed` stopped being the whole truth.
 * The marker only lands on documents this repo's seed wrote; the accounts that
 * actually made the database messy were registered BY HAND through the real
 * signup form while testing, so they carry no marker and the purge kept them
 * every time. Founders' instruction, 2026-09-07: clear the clients out and walk
 * a clean test from zero.
 *
 * It dooms every `role: "user"`, marked or not. STAFF ARE NEVER TOUCHED - an
 * admin or courier account is a login somebody uses, not test data - and
 * neither are `buildings`, which are real addresses that took real work to
 * enter and are what a clean test needs to start from.
 *
 * 🧹 Deletes three kinds of thing, and the second is the one a naive purge
 * misses:
 *
 *   1. Documents carrying `_seed: true`.
 *   2. ORPHANS. The daily cron created real pickups and notifications FOR
 *      seeded subscribers, so they carry no seed marker of their own. Deleting
 *      only marked documents leaves ~1800 rows pointing at users who no longer
 *      exist, and every screen that joins on `userId` then shows "უცნობი".
 *   3. Firebase Auth accounts. Deleting `users/{uid}` does not remove the
 *      login; without this pass, 68 test accounts can still sign in.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
for (const line of readFileSync(resolve(ROOT, ".env.local"), "utf8").split(
  /\r?\n/,
)) {
  const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].trim();
}
const sa = JSON.parse(
  Buffer.from(process.env.FIREBASE_ADMIN_KEY_BASE64, "base64").toString("utf8"),
);
if (!getApps().length) {
  initializeApp({
    credential: cert({
      projectId: sa.project_id,
      clientEmail: sa.client_email,
      privateKey: sa.private_key,
    }),
  });
}
const db = getFirestore();
const auth = getAuth();

const APPLY = process.argv.includes("--apply");
const RESET_SMS = process.argv.includes("--reset-sms");
const RESET_BILLING = process.argv.includes("--reset-billing");
const ALL_CUSTOMERS = process.argv.includes("--customers");

/** Collections holding one row per user, keyed or referenced by uid. */
const USER_SCOPED = [
  { name: "pickups", field: "userId" },
  { name: "notifications", field: "userId" },
  { name: "bagRequests", field: "userId" },
  { name: "subscriptions", field: null }, // doc id IS the uid
];

/** Commits in chunks: Firestore rejects a batch over 500 outright. */
async function deleteRefs(refs) {
  if (!APPLY || refs.length === 0) return refs.length;
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + 400)) batch.delete(ref);
    await batch.commit();
  }
  return refs.length;
}

console.log(
  `\n═══ ${APPLY ? "🔥 წაშლა" : "👀 გადახედვა (არაფერი იშლება)"} ═══`,
);
console.log(
  ALL_CUSTOMERS
    ? "რეჟიმი: ყველა აბონენტი (--customers). ადმინი, კურიერები და კორპუსები რჩება.\n"
    : "რეჟიმი: მხოლოდ სატესტო (_seed). ხელით რეგისტრირებული აბონენტები რჩება.\n",
);

// ── Who goes ─────────────────────────────────────────────────────────────────
const usersSnap = await db.collection("users").get();
const doomed = new Set();
const kept = [];
for (const d of usersSnap.docs) {
  const u = d.data();
  // 🧑‍🤝‍🧑 `--customers` widens the net from "seeded" to "is a client at all".
  // The role check is what protects the staff: an admin or a courier is a
  // login somebody signs in with, and no flag on this script may take one.
  const isCustomer = ALL_CUSTOMERS && u.role === "user";
  if (u._seed === true || isCustomer) doomed.add(d.id);
  else kept.push({ uid: d.id, ...u });
}

console.log(`მომხმარებელი: ${usersSnap.size} სულ, ${doomed.size} წაიშლება\n`);
console.log("გადარჩება:");
for (const u of kept) {
  let email = "-";
  try {
    email = (await auth.getUser(u.uid)).email ?? "-";
  } catch {
    email = "(Auth-ში არაა)";
  }
  console.log(`  ✅ ${u.role.padEnd(8)} ${(u.name ?? "-").padEnd(20)} ${email}`);
}

// ── Per-collection sweep ─────────────────────────────────────────────────────
console.log("\n── კოლექციები ──");
let total = 0;

for (const { name, field } of USER_SCOPED) {
  const snap = await db.collection(name).get();
  const refs = [];
  let seeded = 0;
  let orphan = 0;
  for (const d of snap.docs) {
    const owner = field ? d.data()[field] : d.id;
    const isSeed = d.data()._seed === true;
    const isOrphan = doomed.has(owner);
    const isMine = RESET_BILLING && !doomed.has(owner);
    if (isSeed || isOrphan || isMine) {
      refs.push(d.ref);
      if (isSeed) seeded++;
      else if (isOrphan) orphan++;
    }
  }
  total += refs.length;
  console.log(
    `  ${name.padEnd(15)} ${String(snap.size).padStart(5)} სულ  →  ` +
      `${String(refs.length).padStart(5)} წაიშლება ` +
      `(სატესტო ${seeded}, ობოლი ${orphan})`,
  );
  await deleteRefs(refs);
}

// ── Flat collections: seed marker only ───────────────────────────────────────
for (const name of ["buildings", "leads"]) {
  const snap = await db.collection(name).get();
  const refs = snap.docs.filter((d) => d.data()._seed === true).map((d) => d.ref);
  total += refs.length;
  console.log(
    `  ${name.padEnd(15)} ${String(snap.size).padStart(5)} სულ  →  ${String(refs.length).padStart(5)} წაიშლება`,
  );
  await deleteRefs(refs);
}

// ── The users themselves, and their logins ───────────────────────────────────
const userRefs = [...doomed].map((uid) => db.collection("users").doc(uid));
total += userRefs.length;
console.log(`  ${"users".padEnd(15)} ${String(usersSnap.size).padStart(5)} სულ  →  ${String(userRefs.length).padStart(5)} წაიშლება`);
await deleteRefs(userRefs);

console.log(`\n── Firebase Auth (ლოგინები) ──`);
console.log(`  ${doomed.size} ანგარიში წაიშლება`);
if (APPLY && doomed.size > 0) {
  // deleteUsers takes at most 1000 per call and never throws on a missing uid.
  const uids = [...doomed];
  let removed = 0;
  for (let i = 0; i < uids.length; i += 1000) {
    const res = await auth.deleteUsers(uids.slice(i, i + 1000));
    removed += res.successCount;
  }
  console.log(`  წაიშალა: ${removed}`);
}

// ── Optional: the SMS log ────────────────────────────────────────────────────
if (RESET_SMS) {
  for (const name of ["sms", "smsDaily"]) {
    const snap = await db.collection(name).get();
    console.log(`  ${name.padEnd(15)} ${String(snap.size).padStart(5)} სულ  →  ყველა წაიშლება`);
    total += snap.size;
    await deleteRefs(snap.docs.map((d) => d.ref));
  }
}

console.log(
  `\n${
    APPLY
      ? `✅ წაიშალა ${total} ჩანაწერი.`
      : `👀 წაიშლებოდა ${total} ჩანაწერი. გასაშვებად: node scripts/purge-dev-data.mjs --apply${
          ALL_CUSTOMERS ? " --customers" : ""
        }`
  }\n`,
);
