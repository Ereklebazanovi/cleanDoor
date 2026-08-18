/**
 * READ-ONLY phone audit. Writes nothing, changes nothing.
 *
 * Reads users/{uid}.phone from production and reports how many numbers could
 * actually receive an SMS. Numbers are MASKED in the output (995 5** ** ** 56)
 * so a full personal number never lands in a log or a chat transcript.
 *
 * Run:  node audit-phones.mjs
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ── env ──────────────────────────────────────────────────────────────────────
for (const line of readFileSync(resolve(PROJECT, ".env.local"), "utf8").split(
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

// ── the candidate normaliser (the thing being tested) ────────────────────────
/** Georgian mobile: 9 digits starting with 5, country code 995. */
function normalise(raw) {
  if (typeof raw !== "string") return { ok: false, why: "not-a-string" };
  const digits = raw.replace(/\D/g, "");
  if (!digits) return { ok: false, why: "no-digits" };
  let n = digits;
  if (n.startsWith("00995")) n = n.slice(2);
  if (n.length === 9 && n.startsWith("5")) n = `995${n}`;
  if (n.length !== 12) return { ok: false, why: `wrong-length-${n.length}` };
  if (!n.startsWith("995")) return { ok: false, why: "not-995" };
  if (!n.startsWith("9955")) return { ok: false, why: "not-mobile" };
  return { ok: true, e164: n };
}

const mask = (n) => `${n.slice(0, 6)}***${n.slice(-2)}`;

// ── run ──────────────────────────────────────────────────────────────────────
const snap = await db.collection("users").get();

const stats = { total: 0, valid: 0, invalid: 0, empty: 0 };
const byRole = {};
// Seeded accounts carry `_seed: true` and got their numbers from a generator,
// so they prove nothing about the format a human types. Only the real rows do.
const byOrigin = { real: { total: 0, valid: 0 }, seed: { total: 0, valid: 0 } };
const realSamples = [];
const reasons = {};
const problems = [];
const seen = new Map(); // e164 -> count, to catch duplicates

for (const doc of snap.docs) {
  const u = doc.data();
  stats.total++;
  const role = u.role ?? "?";
  byRole[role] = byRole[role] ?? { total: 0, valid: 0 };
  byRole[role].total++;

  const origin = u._seed === true ? "seed" : "real";
  byOrigin[origin].total++;

  const raw = (u.phone ?? "").trim();
  if (origin === "real") {
    realSamples.push({
      role,
      shape: raw ? raw.replace(/\d/g, "#") : "(ცარიელი)",
      len: raw.replace(/\D/g, "").length,
    });
  }
  if (!raw) {
    stats.empty++;
    reasons["(ცარიელი)"] = (reasons["(ცარიელი)"] ?? 0) + 1;
    problems.push({ uid: doc.id, role, raw: "(ცარიელი)", why: "empty" });
    continue;
  }

  const r = normalise(raw);
  if (r.ok) {
    stats.valid++;
    byRole[role].valid++;
    byOrigin[origin].valid++;
    seen.set(r.e164, (seen.get(r.e164) ?? 0) + 1);
  } else {
    stats.invalid++;
    reasons[r.why] = (reasons[r.why] ?? 0) + 1;
    // Show the SHAPE, not the number: digits become #, everything else stays.
    problems.push({
      uid: doc.id,
      role,
      shape: raw.replace(/\d/g, "#"),
      len: raw.replace(/\D/g, "").length,
      why: r.why,
    });
  }
}

console.log("\n═══ ნომრების აუდიტი (read-only) ═══\n");
console.log(`ანგარიში სულ:      ${stats.total}`);
console.log(`✅ გასაგზავნი:      ${stats.valid}`);
console.log(`❌ არავარგისი:      ${stats.invalid}`);
console.log(`⬜ ცარიელი:         ${stats.empty}`);

console.log("\n── წარმოშობის მიხედვით (მთავარი ციფრი) ──");
console.log(
  `  🧪 სატესტო (_seed)  ${byOrigin.seed.valid}/${byOrigin.seed.total} ვარგისი`,
);
console.log(
  `  👤 რეალური         ${byOrigin.real.valid}/${byOrigin.real.total} ვარგისი  ← ეს არის ერთადერთი, რაც მტკიცდება`,
);

console.log("\n── რეალური ჩანაწერების ფორმები (# = ციფრი) ──");
const shapes = {};
for (const s of realSamples) {
  const k = `${s.shape} (ციფრი: ${s.len})`;
  shapes[k] = (shapes[k] ?? 0) + 1;
}
for (const [k, n] of Object.entries(shapes).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(n).padStart(3)} × ${k}`);
}

console.log("\n── როლების მიხედვით ──");
for (const [role, v] of Object.entries(byRole)) {
  console.log(`  ${role.padEnd(10)} ${v.valid}/${v.total} ვარგისი`);
}

console.log("\n── ჩავარდნის მიზეზები ──");
for (const [why, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(n).padStart(3)} × ${why}`);
}

const dupes = [...seen.entries()].filter(([, n]) => n > 1);
console.log("\n── დუბლიკატი ნომრები ──");
if (dupes.length === 0) console.log("  არცერთი");
for (const [n, c] of dupes) console.log(`  ${mask(n)} × ${c} ანგარიში`);

// ── leads: the only sizeable pool of numbers a stranger actually typed ───────
const leadsSnap = await db.collection("leads").get();
const leadShapes = {};
let leadsValid = 0;
for (const doc of leadsSnap.docs) {
  const raw = (doc.data().phone ?? "").trim();
  const r = normalise(raw);
  if (r.ok) leadsValid++;
  const k = `${raw ? raw.replace(/\d/g, "#") : "(ცარიელი)"} (ციფრი: ${raw.replace(/\D/g, "").length}) ${r.ok ? "✅" : `❌ ${r.why}`}`;
  leadShapes[k] = (leadShapes[k] ?? 0) + 1;
}
console.log(`\n── leads (ხელით აკრეფილი) ${leadsValid}/${leadsSnap.size} ვარგისი ──`);
for (const [k, n] of Object.entries(leadShapes).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(n).padStart(3)} × ${k}`);
}

console.log("\n── პრობლემური ჩანაწერების ფორმა (# = ციფრი) ──");
for (const p of problems.slice(0, 40)) {
  console.log(
    `  ${p.role.padEnd(8)} ${(p.shape ?? p.raw).padEnd(22)} ციფრი:${String(p.len ?? 0).padStart(2)}  ${p.why}`,
  );
}
if (problems.length > 40) console.log(`  ... და კიდევ ${problems.length - 40}`);
console.log("");
