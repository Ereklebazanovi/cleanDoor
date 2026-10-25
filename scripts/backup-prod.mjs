/**
 * A full, READ-ONLY copy of production: every Firestore document (all root
 * collections, recursively into subcollections) and every Firebase Auth
 * account, in one JSON file OUTSIDE the repository.
 *
 *   npm run backup:prod                 → ../cleandoor-backups/prod-<date>.json
 *   npm run backup:prod -- <file.json>  → that file
 *
 * 🛟 Firestore itself keeps 7 days of point-in-time recovery and 14 daily
 * backups (enabled 2026-10-25), but neither covers Auth: the logins live in
 * Firebase Auth, not in Firestore. This is the copy of them, with password
 * hashes, so accounts can be re-imported with `firebase auth:import`. Run it
 * monthly and before anything that deletes production data.
 *
 * ⚠️ The file holds personal data and password hashes. It never goes into git
 * (it is written outside the repo on purpose) or into a chat.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(
  process.argv[2] ??
    resolve(ROOT, "..", "cleandoor-backups", `prod-${new Date().toISOString().slice(0, 10)}.json`),
);
mkdirSync(dirname(OUT), { recursive: true });
for (const line of readFileSync(resolve(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].trim();
}
if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error("emulator env set; refusing");
const sa = JSON.parse(Buffer.from(process.env.FIREBASE_ADMIN_KEY_BASE64, "base64").toString("utf8"));
initializeApp({ credential: cert({ projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key }) });
const db = getFirestore();
const auth = getAuth();

const plain = (v) =>
  v instanceof Timestamp ? { __timestamp: v.toDate().toISOString() }
  : Array.isArray(v) ? v.map(plain)
  : v && typeof v === "object" && v.constructor === Object
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
    : v;

async function dumpCollection(col) {
  const out = {};
  for (const d of (await col.get()).docs) {
    const sub = {};
    for (const s of await d.ref.listCollections()) sub[s.id] = await dumpCollection(s);
    out[d.id] = { data: plain(d.data()), ...(Object.keys(sub).length ? { subcollections: sub } : {}) };
  }
  return out;
}

const firestore = {};
for (const col of await db.listCollections()) firestore[col.id] = await dumpCollection(col);

const users = [];
let page;
do {
  page = await auth.listUsers(1000, page?.pageToken);
  users.push(...page.users.map((u) => u.toJSON()));
} while (page.pageToken);

writeFileSync(
  OUT,
  JSON.stringify({ project: sa.project_id, takenAt: new Date().toISOString(), firestore, auth: users }, null, 2),
);
const counts = Object.fromEntries(Object.entries(firestore).map(([k, v]) => [k, Object.keys(v).length]));
console.log("project:", sa.project_id);
console.log("collections:", JSON.stringify(counts));
console.log("auth accounts:", users.length, "| with password hash:", users.filter((u) => u.passwordHash).length);
console.log("written:", OUT);
