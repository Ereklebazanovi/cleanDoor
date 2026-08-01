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
 * "19:42" — always 24-hour.
 *
 * The old call produced "07:58 PM" whenever the locale fell back, which is
 * doubly wrong here: the brand sells a fixed EVENING time, and a 12-hour clock
 * makes the one number the product is built around ambiguous.
 */
export function formatGeorgianTime(value: Date | string): string {
  const d = toDate(value);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** "17.07.2026" — dense admin tables. */
export function formatGeorgianNumericDate(value: Date | string): string {
  const d = toDate(value);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}
