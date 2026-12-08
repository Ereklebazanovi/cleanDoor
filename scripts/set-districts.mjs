/**
 * Give the five pre-existing buildings a district.
 *
 * 🏙️ Coordinates were replaced by "Vake or Saburtalo" on 2026-09-05, and the
 * buildings created before that carry neither a district nor any way for the
 * admin panel to add one: the form creates and deletes, it does not edit
 * (deliberately, editing was left out). A record with no district sorts to the END
 * of the courier's day, which is correct behaviour and a bad state to leave
 * five buildings in.
 *
 * Matched on the STREET, not the building name, because the street is the part
 * that decides. Anything the table below does not recognise is left alone and
 * reported rather than guessed at.
 *
 *   node scripts/set-districts.mjs            preview, changes nothing
 *   node scripts/set-districts.mjs --apply    write
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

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
const APPLY = process.argv.includes("--apply");

/**
 * Street stem to district. Stems, so "ჭავჭავაძის 37" and "ჭავჭავაძის გამზ. 37"
 * both match without listing every way an avenue gets abbreviated.
 */
const STREETS = [
  ["ჭავჭავაძ", "vake"],
  ["აბაშიძ", "vake"],
  ["ბარნოვ", "vake"],
  ["ყაზბეგ", "saburtalo"],
  ["ვაჟა-ფშაველ", "saburtalo"],
  ["ვაჟა ფშაველ", "saburtalo"],
  ["პეკინ", "saburtalo"],
  ["ნუცუბიძ", "saburtalo"],
  ["გამრეკელ", "saburtalo"],
];

const districtOf = (text) =>
  STREETS.find(([stem]) => text.includes(stem))?.[1] ?? null;

const snap = await db.collection("buildings").get();
console.log(`\n═══ ${APPLY ? "🔥 ჩაწერა" : "👀 გადახედვა"} ═══\n`);

let written = 0;
const unknown = [];

for (const doc of snap.docs) {
  const b = doc.data();
  const label = b.name ?? doc.id;
  if (b.district) {
    console.log(`  ⏭  ${label}  (უკვე აქვს: ${b.district})`);
    continue;
  }
  const district = districtOf(`${b.name ?? ""} ${b.address ?? ""}`);
  if (!district) {
    unknown.push(label);
    console.log(`  ❓ ${label}  ← ვერ ვცანი ქუჩა, არ შევეხე`);
    continue;
  }
  console.log(`  ✅ ${label}  →  ${district}`);
  if (APPLY) {
    await doc.ref.update({ district });
    written++;
  }
}

if (unknown.length > 0) {
  console.log(
    `\n⚠️  ${unknown.length} კორპუსს უბანი ვერ მივუწერე. ` +
      `ისინი კურიერის სიის ბოლოში დარჩებიან, სანამ ხელით არ გასწორდება.`,
  );
}
console.log(
  APPLY
    ? `\n✅ ჩაიწერა: ${written}\n`
    : `\n👀 ცვლილება არ განხორციელებულა. გასაშვებად: node scripts/set-districts.mjs --apply\n`,
);
