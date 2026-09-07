/**
 * Georgian phone numbers — parsing, validation and display.
 *
 * PURE on purpose: no Firebase import, no `db`, nothing async. The register
 * form validates with it in the browser and the SMS layer normalises with it on
 * the server, and those two must never be able to disagree about what counts as
 * a reachable number. (`settings.ts` vs `settingsStore.ts` is the same split,
 * for the same reason.)
 *
 * 📞 The shape, as of the 2026-08-18 audit of production: every one of the 13
 * real numbers on file - 4 accounts and all 9 Early Access leads - was typed as
 * nine bare digits with no spaces, no `+`, no country code. So the common case
 * is `599123456`, and everything else here is defence against the hundredth
 * subscriber rather than a description of the first thirteen.
 *
 * ⚠️ Only MOBILE numbers can receive an SMS. A Tbilisi landline (`32…`) is a
 * perfectly valid nine-digit Georgian number that would silently swallow every
 * message we send it, which is why it is rejected rather than accepted.
 */

/** Why a number cannot receive an SMS. Each maps to a message below. */
export type PhoneProblem =
  | "empty"
  | "too-short"
  | "too-long"
  | "not-georgian"
  | "not-mobile";

export type PhoneParse =
  | { ok: true; /** `995XXXXXXXXX`, what the SMS provider is given. */ e164: string }
  | { ok: false; problem: PhoneProblem };

/** Georgian country code, without `+`. */
const CC = "995";

/** Mobile numbers are nine digits starting with 5; landlines start 3/4. */
const MOBILE_PREFIX = "5";

/** National significant number length, mobile and landline alike. */
const NSN_LENGTH = 9;

/**
 * Turn whatever a human typed into `995XXXXXXXXX`, or explain why it cannot be.
 *
 * Accepts every form seen in the wild: `599123456`, `+995 599 12 34 56`,
 * `(995) 599-123-456`, `00995599123456`. Letters, spaces and punctuation are
 * discarded before anything is decided, so formatting can never be the reason a
 * real client stops receiving notices.
 */
export function parsePhone(raw: string): PhoneParse {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (!digits) return { ok: false, problem: "empty" };

  // `00` is the international prefix outside the `+` convention. Strip it and
  // the rest is an ordinary country-coded number.
  let n = digits.startsWith("00") ? digits.slice(2) : digits;

  // A bare national number: prepend the country code. Checked BEFORE the
  // country-code branch, because a nine-digit number cannot also be a full one.
  if (n.length === NSN_LENGTH) n = CC + n;

  if (n.length < CC.length + NSN_LENGTH) return { ok: false, problem: "too-short" };
  if (n.length > CC.length + NSN_LENGTH) return { ok: false, problem: "too-long" };
  if (!n.startsWith(CC)) return { ok: false, problem: "not-georgian" };
  if (!n.startsWith(CC + MOBILE_PREFIX)) return { ok: false, problem: "not-mobile" };

  return { ok: true, e164: n };
}

/**
 * The SMS layer's view: a sendable number, or nothing.
 *
 * Deliberately loses the reason. A caller about to spend money on a message
 * only needs to know whether it can be delivered; the reason belongs in the
 * form, where somebody can still fix it.
 */
export function normalisePhone(raw: string): string | null {
  const parsed = parsePhone(raw);
  return parsed.ok ? parsed.e164 : null;
}

/**
 * What a phone FIELD holds: at most nine national digits, nothing else.
 *
 * The input half of `parsePhone`. The form shows `+995` as furniture beside the
 * box, so the box itself must never contain a country code, a `+`, a space or a
 * tenth digit - and a person pasting `+995 599 12 34 56` from a chat must still
 * end up with a usable field rather than a rejection.
 *
 * ⚠️ Deliberately PERMISSIVE where `parsePhone` is strict, and that is not a
 * disagreement between them: this one only decides what may be TYPED, and
 * whatever it produces is then put to `parsePhone` before it is stored or sent.
 * It will happily return `9` or `32212345`, because a half-typed number is not
 * yet a wrong number.
 *
 * A leading zero is dropped (`0599123456`, and `00995…` through the same rule)
 * because it is a trunk prefix nobody dials any more, and keeping it would push
 * the real ninth digit off the end of the field.
 */
export function toNationalDigits(raw: string): string {
  const digits = (raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const national = digits.startsWith(CC) ? digits.slice(CC.length) : digits;
  return national.slice(0, NSN_LENGTH);
}

/** How many digits a complete field holds. The form counts down to it. */
export const PHONE_DIGITS = NSN_LENGTH;

/** What the register and account forms say when a number will not work. */
export const PHONE_PROBLEM_MESSAGE: Record<PhoneProblem, string> = {
  empty: "შეიყვანეთ მობილურის ნომერი.",
  "too-short": "ნომერი არასრულია. მობილურის ნომერი 9 ციფრია.",
  "too-long": "ნომერი ძალიან გრძელია. მობილურის ნომერი 9 ციფრია.",
  "not-georgian": "მიუთითეთ ქართული ნომერი (995).",
  "not-mobile": "მიუთითეთ მობილურის ნომერი. ქალაქის ნომერზე შეტყობინება არ მიდის.",
};

/** Form-facing check: the Georgian message, or `null` when the number is fine. */
export function phoneErrorMessage(raw: string): string | null {
  const parsed = parsePhone(raw);
  return parsed.ok ? null : PHONE_PROBLEM_MESSAGE[parsed.problem];
}

/**
 * Readable form for screens: `599 12 34 56`. The country code is dropped
 * because every subscriber is local and repeating `995` on every row is noise.
 * Anything unparseable is shown exactly as stored, so an admin looking at a
 * broken record sees the broken record rather than a blank.
 */
export function formatPhone(raw: string): string {
  const parsed = parsePhone(raw);
  if (!parsed.ok) return raw;
  const n = parsed.e164.slice(CC.length); // 5XXXXXXXX
  return `${n.slice(0, 3)} ${n.slice(3, 5)} ${n.slice(5, 7)} ${n.slice(7, 9)}`;
}
