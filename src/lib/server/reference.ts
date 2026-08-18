/**
 * SMS references — the 20-character name a message answers to.
 *
 * 🔗 SMSOffice will only send a delivery report for a message that carried a
 * `reference`, and that field is capped at 20 characters. Our natural
 * idempotency key is nowhere near that small: a Firebase uid alone is 28
 * characters before the event name and the period are added. Dropping the
 * reference was never an option - the contract commits us to a delivery rate,
 * and a message with no reference is a message whose fate we cannot learn.
 *
 * So the long key stays inside and a short, DETERMINISTIC signature of it goes
 * out. Deterministic is the whole trick: the same event always produces the
 * same reference, which makes one string do two jobs at once.
 *
 *   · the lock      `create()` on this id fails if the message already exists,
 *                   which is what stops a repeated cron run or a double-tapped
 *                   admin button from spending money twice.
 *   · the address   the delivery report arrives carrying only `reference`, and
 *                   it lands on the document directly. No query, no index, no
 *                   chance of matching the wrong row.
 *
 * Lowercase hex on purpose. Base64url would pack more bits per character, but
 * it is case-sensitive, and a provider that upper-cased a reference in transit
 * would break every lookup with no visible cause. Hex cannot be damaged that
 * way, and 16 hex characters is 64 bits: at this product's lifetime volume the
 * chance of two events colliding is far below the chance of the bank changing
 * its API.
 */
import { createHash } from "node:crypto";

/**
 * Short per-event tag, three characters. Purely for human eyes: it is what
 * makes a row on SMSOffice's own campaign page readable without opening our
 * database. Never parsed, never trusted, never used for logic.
 */
export type EventCode = string;

/** 3 (code) + 1 (dash) + 16 (hash) = exactly the 20 the provider allows. */
const HASH_CHARS = 16;
const CODE_CHARS = 3;
export const REFERENCE_MAX = 20;

/**
 * Build the outward-facing reference for one event.
 *
 * `key` is the full internal identity of the message, e.g.
 * `renewal_<uid>_2026-09-18`. It must contain everything that makes the message
 * unique and nothing that changes between two runs of the same event - a
 * timestamp in here would silently disable idempotency and bill us twice.
 */
export function smsReference(code: EventCode, key: string): string {
  const tag = code.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, CODE_CHARS);
  if (tag.length !== CODE_CHARS) {
    // A programming error, not a runtime condition: codes are constants in the
    // event catalogue. Failing loudly here beats shipping a short reference
    // that quietly collides with another event's.
    throw new Error(
      `smsReference: event code must be ${CODE_CHARS} alphanumeric characters, got ${JSON.stringify(code)}`,
    );
  }
  const hash = createHash("sha256").update(key).digest("hex").slice(0, HASH_CHARS);
  return `${tag}-${hash}`;
}

/**
 * Normalise a reference arriving from outside before it is used as a lookup.
 *
 * The delivery report is an unauthenticated request from another company's
 * system: whatever it sends is untrusted input, not a document id. Trimming and
 * lower-casing absorbs harmless transport damage; the shape check refuses
 * everything else, so a malformed value can never be turned into a Firestore
 * path.
 */
export function parseReference(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const ref = raw.trim().toLowerCase();
  return /^[a-z0-9]{3}-[0-9a-f]{16}$/.test(ref) ? ref : null;
}
