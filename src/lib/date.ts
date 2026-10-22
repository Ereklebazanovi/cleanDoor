/**
 * Clean Door — Georgian date and time formatting.
 *
 * 🚨 Why this file exists instead of `toLocaleDateString("ka-GE", …)`:
 * that call does not format Georgian, it ASKS THE BROWSER to. When the
 * browser's ICU data does not carry the `ka` locale it silently falls back to
 * English, and the product starts printing "July 17" and "07:58 PM" in the
 * middle of Georgian copy. That was observed in a real headless Chrome on this
 * project, which means it can happen on a customer's device too, and a premium
 * Georgian service cannot ship a date that depends on which browser opened it.
 *
 * So the names are hard-coded and the arithmetic is ours. Same output on every
 * device, no locale data required.
 *
 * All helpers accept an ISO string or a `Date`, and read the LOCAL calendar
 * (matching the behaviour they replaced). Only weekday labels take a `utc`
 * option, for the portal ribbon whose day keys are UTC.
 */

const MONTHS = [
  "იანვარი",
  "თებერვალი",
  "მარტი",
  "აპრილი",
  "მაისი",
  "ივნისი",
  "ივლისი",
  "აგვისტო",
  "სექტემბერი",
  "ოქტომბერი",
  "ნოემბერი",
  "დეკემბერი",
] as const;

/**
 * The same twelve months in the ablative, for a sentence that says when
 * something BEGINS: "7 სექტემბრიდან", not "7 სექტემბერი".
 *
 * 🗣 A list and not a rule. Georgian declension is not something this project
 * is going to compute - `formatPaidUntil` prints "ვადა: 28 სექტემბერი" with a
 * colon precisely to dodge it - but the founders' own sentence for the
 * activation message is "7 სექტემბრიდან ჩაირთვება მომსახურება", and twelve
 * literal strings are not a grammar engine. They are twelve words that will
 * never change.
 */
const MONTHS_FROM = [
  "იანვრიდან",
  "თებერვლიდან",
  "მარტიდან",
  "აპრილიდან",
  "მაისიდან",
  "ივნისიდან",
  "ივლისიდან",
  "აგვისტოდან",
  "სექტემბრიდან",
  "ოქტომბრიდან",
  "ნოემბრიდან",
  "დეკემბრიდან",
] as const;

/**
 * The dative, for "on" a day: "იწურება 24 ოქტომბერს".
 *
 * 🗣 The code used to glue a suffix onto the nominative instead -
 * `${formatPaidUntil(…)}-ს` - which printed "24 ოქტომბერი-ს" to clients. Found
 * by the Codex review of 2026-10-22 (F-07). Same principle as `MONTHS_FROM`:
 * twelve literal words, not a declension rule.
 */
const MONTHS_ON = [
  "იანვარს",
  "თებერვალს",
  "მარტს",
  "აპრილს",
  "მაისს",
  "ივნისს",
  "ივლისს",
  "აგვისტოს",
  "სექტემბერს",
  "ოქტომბერს",
  "ნოემბერს",
  "დეკემბერს",
] as const;

/**
 * The terminative, for "until" a day: "აქტიურია 20 ნოემბრამდე", the usual way
 * to say a thing is valid THROUGH that day. It replaces a glued `-მდე` that
 * printed "ნოემბერი-მდე" (F-07).
 */
const MONTHS_UNTIL = [
  "იანვრამდე",
  "თებერვლამდე",
  "მარტამდე",
  "აპრილამდე",
  "მაისამდე",
  "ივნისამდე",
  "ივლისამდე",
  "აგვისტომდე",
  "სექტემბრამდე",
  "ოქტომბრამდე",
  "ნოემბრამდე",
  "დეკემბრამდე",
] as const;

/** Which form of the month a sentence needs. Each is a list above. */
export type MonthCase = "nominative" | "on" | "until";

const MONTHS_BY_CASE: Record<MonthCase, readonly string[]> = {
  nominative: MONTHS,
  on: MONTHS_ON,
  until: MONTHS_UNTIL,
};

const MONTHS_SHORT = [
  "იან",
  "თებ",
  "მარ",
  "აპრ",
  "მაი",
  "ივნ",
  "ივლ",
  "აგვ",
  "სექ",
  "ოქტ",
  "ნოე",
  "დეკ",
] as const;

/** Index 0 is Sunday, matching `Date.prototype.getDay()`. */
const WEEKDAYS = [
  "კვირა",
  "ორშაბათი",
  "სამშაბათი",
  "ოთხშაბათი",
  "ხუთშაბათი",
  "პარასკევი",
  "შაბათი",
] as const;

const WEEKDAYS_SHORT = ["კვი", "ორშ", "სამ", "ოთხ", "ხუთ", "პარ", "შაბ"] as const;

const toDate = (value: Date | string): Date =>
  value instanceof Date ? value : new Date(value);

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** "17 ივლისი" */
export function formatGeorgianDate(value: Date | string): string {
  const d = toDate(value);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "17 ივლ" — for tight rows where the full month name would wrap. */
export function formatGeorgianDateShort(value: Date | string): string {
  const d = toDate(value);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

/** "ივლისი 2026" — month headings and "member since". */
export function formatGeorgianMonthYear(value: Date | string): string {
  const d = toDate(value);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "ორშაბათი" / "ორშ". `utc` reads the UTC weekday, for UTC-keyed day cells. */
export function formatGeorgianWeekday(
  value: Date | string,
  { short = false, utc = false }: { short?: boolean; utc?: boolean } = {},
): string {
  const d = toDate(value);
  const index = utc ? d.getUTCDay() : d.getDay();
  return (short ? WEEKDAYS_SHORT : WEEKDAYS)[index];
}

/** "17, ორშაბათი" */
export function formatGeorgianDayWeekday(value: Date | string): string {
  const d = toDate(value);
  return `${d.getDate()}, ${WEEKDAYS[d.getDay()]}`;
}

/**
 * "11:15" — always 24-hour, and always the Tbilisi wall clock.
 *
 * 🚨 There was a `formatGeorgianTime` here that read the LOCAL clock, and it
 * was deleted on 2026-09-20 rather than fixed, because the bug it caused was a
 * bug of choosing the wrong one of two functions. It is correct in a Tbilisi
 * browser and four hours wrong in a Vercel function, where the runtime is UTC,
 * and both call it: a courier closed a visit at 11:15, their own screen said
 * 11:15, and the notification the client received said "ვიზიტი შესრულებულია
 * 07:15-ზე" - three hours before a window that opens at 10:00. There is now
 * one function and it cannot be held the wrong way round.
 *
 * Every time in this product is a Tbilisi fact: the visit window, the moment a
 * courier closed a door, the hour a notice was written. None of them mean
 * anything in the reader's own zone, so none of them are rendered in it.
 *
 * (The 12-hour clock was the earlier reason this file exists at all:
 * `toLocaleTimeString` produced "07:58 PM" whenever the ICU locale fell back.)
 *
 * Georgia has no daylight saving, so the offset is a constant and not a lookup.
 */
export function formatTbilisiTime(value: Date | string): string {
  const d = new Date(toDate(value).getTime() + TBILISI_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** "17.07.2026" — dense admin tables. */
export function formatGeorgianNumericDate(value: Date | string): string {
  const d = toDate(value);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Day keys
//
// A "day key" is a bare `YYYY-MM-DD` and it is NOT an instant. It answers the
// question a person asks ("which day does the service start?"), which has no
// hour in it and must not acquire one: an instant would be read against
// whatever clock the reader happens to have, and the same promise would print
// as two different days on a phone in Tbilisi and a server in Virginia.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tbilisi is UTC+4 all year: Georgia does not observe daylight saving.
 *
 * The only clock a client reads, and therefore the only one a promise may be
 * made in. Kept here rather than in the two files that need it, because two
 * copies would disagree on the day somebody decided Georgia had summer time.
 */
export const TBILISI_OFFSET_MS = 4 * 3600_000;

/** Which calendar day it is in Tbilisi, whatever clock the caller is on. */
export function tbilisiDayKey(value: Date | string, addDays = 0): string {
  const local = new Date(toDate(value).getTime() + TBILISI_OFFSET_MS);
  local.setUTCDate(local.getUTCDate() + addDays);
  return `${local.getUTCFullYear()}-${pad2(local.getUTCMonth() + 1)}-${pad2(local.getUTCDate())}`;
}

/**
 * Midnight Tbilisi at the start of a day key, as a real instant.
 *
 * This is where a day key turns back into a moment, and the only place it
 * should: `paidUntil` is compared against the wall clock by the daily run.
 */
export function tbilisiMidnightISO(dayKey: string, addDays = 0): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Date(
    Date.UTC(y, m - 1, d + addDays) - TBILISI_OFFSET_MS,
  ).toISOString();
}

/**
 * "7 სექტემბერი" from a day key, read as that calendar day and no other.
 * `form` picks the case the sentence needs: "7 სექტემბერს", "7 სექტემბრამდე".
 */
export function formatGeorgianDayKey(
  dayKey: string,
  form: MonthCase = "nominative",
): string {
  const [, m, d] = dayKey.split("-").map(Number);
  return `${d} ${MONTHS_BY_CASE[form][m - 1]}`;
}

/** "7 სექტემბრიდან" from a day key — when something begins. */
export function formatGeorgianDayKeyFrom(dayKey: string): string {
  const [, m, d] = dayKey.split("-").map(Number);
  return `${d} ${MONTHS_FROM[m - 1]}`;
}
