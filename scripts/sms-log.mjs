/**
 * READ-ONLY view of the SMS log. Writes nothing, sends nothing, costs nothing.
 *
 * The `sms` collection is closed to every client by Firestore rules, including
 * admins, because every row pairs a subscriber's phone number with the text we
 * sent them. That is the right call, and it leaves nobody able to answer the
 * one question that matters day to day: did the messages arrive?
 *
 * This is that answer. Numbers are MASKED so a full personal number never lands
 * in a terminal history or a chat transcript.
 *
 * Run:  npm run sms:log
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

const mask = (n = "") => (n.length > 8 ? `${n.slice(0, 6)}***${n.slice(-2)}` : n);
const short = (iso) => (iso ? iso.slice(5, 16).replace("T", " ") : "-");

/** What each event code is, for reading the log without opening the catalogue. */
const CODE = {
  rnw: "ვადა იწურება",
  exp: "ვადა ამოიწურა",
  cls: "დასრულდა",
  act: "პირველი ჩართვა",
  pay: "გადახდა",
  pau: "პაუზა",
  res: "განახლება",
  can: "გაუქმება",
  unc: "გაუქმ. გაუქმება",
  bop: "კორპუსი გაიხსნა",
  pkd: "ვიზიტი შესრულდა",
  pkf: "ვიზიტი ჩავარდა",
  bag: "პაკეტები",
};

const STATUS = {
  dry: "🎭 რეპეტიცია",
  sent: "📤 გაიგზავნა",
  failed: "❌ ჩავარდა",
  reserved: "⏳ დაჯავშნილი",
};

// Sorted in memory rather than by query: this project avoids composite indexes
// on principle, and the collection is small enough that it never matters.
const snap = await db.collection("sms").get();
const rows = snap.docs
  .map((d) => ({ ref: d.id, ...d.data() }))
  .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));

console.log(`\n═══ SMS ლოგი (${rows.length} ჩანაწერი) ═══\n`);

if (rows.length === 0) {
  console.log("  ცარიელია. ჯერ არცერთი შეტყობინება არ დაჯავშნილა.");
  console.log("  თუ SMS_MODE=dry ჩართულია, გაუშვი დღიური გენერაცია /admin-ზე.\n");
  process.exit(0);
}

// ── The one number the contract is measured against ──────────────────────────
const byStatus = {};
const byDelivery = {};
for (const r of rows) {
  byStatus[r.status ?? "?"] = (byStatus[r.status ?? "?"] ?? 0) + 1;
  if (r.delivery) byDelivery[r.delivery] = (byDelivery[r.delivery] ?? 0) + 1;
}

console.log("── სტატუსი ──");
for (const [k, n] of Object.entries(byStatus).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(n).padStart(4)}  ${STATUS[k] ?? k}`);
}

const sent = byStatus.sent ?? 0;
console.log("\n── მიწოდება (callback-იდან) ──");
if (Object.keys(byDelivery).length === 0) {
  console.log(
    sent > 0
      ? "  ⚠️ არცერთი უწყისი არ მოსულა. callback-ის მისამართი გადასამოწმებელია."
      : "  (ჯერ არაფერი გაგზავნილა)",
  );
} else {
  for (const [k, n] of Object.entries(byDelivery)) {
    console.log(`  ${String(n).padStart(4)}  ${k}`);
  }
  const delivered = byDelivery.Delivered ?? 0;
  if (sent > 0) {
    const pct = Math.round((delivered / sent) * 100);
    console.log(`\n  📊 მიწოდების პროცენტი: ${pct}%  (${delivered}/${sent})`);
    console.log(`     კონტრაქტში წერია 50-70%.`);
  }
}

// ── The daily ceiling ────────────────────────────────────────────────────────
const days = await db.collection("smsDaily").get();
if (!days.empty) {
  console.log("\n── დღიური ჭერი (თბილისის დღე) ──");
  for (const d of days.docs.sort((a, b) => b.id.localeCompare(a.id)).slice(0, 5)) {
    console.log(`  ${d.id}  ${d.data().reserved ?? 0} / ${process.env.SMS_DAILY_CAP ?? 200}`);
  }
}

console.log("\n── ბოლო 25 ჩანაწერი ──");
for (const r of rows.slice(0, 25)) {
  console.log(
    `  ${short(r.createdAt)}  ${(CODE[r.code] ?? r.code ?? "?").padEnd(16)}` +
      `${(STATUS[r.status] ?? r.status ?? "?").padEnd(14)}` +
      `${mask(r.to).padEnd(14)}${r.delivery ? `[${r.delivery}] ` : ""}${r.text ?? ""}`,
  );
}
console.log("");
