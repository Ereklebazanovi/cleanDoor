/**
 * Clean Door — the handful of numbers the founders may change themselves.
 *
 * Everything here was a constant compiled into the bundle, which meant a
 * business decision ("open a building at 12 neighbours, not 10") required a
 * developer, a deploy, and however many days the developer took to answer. The
 * numbers below are the ones that are SAFE to move at runtime: each changes
 * what a screen says or when a reminder fires, and none of them can retroactively
 * alter a subscription somebody already paid for.
 *
 * ⚠️ Two numbers are deliberately NOT here:
 *
 *   · `CYCLE_DAYS` (30). It is baked into every `paidUntil` already written.
 *     Changing it would not extend or shorten those, it would only make the
 *     next renewal disagree with the last, so the panel would be offering a
 *     lever that half-works.
 *   · The price (70 ₾). It lives in the terms page and the landing copy, which
 *     are a contract with the client and a legal text. A number that changes in
 *     the admin panel but not in the contract is worse than one that cannot
 *     change at all.
 *
 * Pure: no Firebase import, so the daily generator (server, Admin SDK) and the
 * screens (client SDK) can share one definition of what a valid setting is.
 * The Firestore access lives in `settingsStore.ts`.
 */

/** The document these live in: `config/app`. */
export const SETTINGS_DOC = { collection: "config", id: "app" } as const;

export interface AppSettings {
  /**
   * How many serviced homes justify sending an assistant to a building every
   * evening. Drives the density map, the "open it" verdict and the progress
   * bars, until that screen was deleted on 2026-09-05.
   */
  viable: number;
  /**
   * How many days before a paid month ends the client is warned. Drives the
   * daily generator's reminder and the "ვადა იწურება" state on the admin
   * screens. See `@/lib/billing`.
   */
  renewalNoticeDays: number;
  /**
   * How many branded packages a new subscriber is given free. Founders'
   * decision; re-orders are paid.
   */
  starterBags: number;
}

/**
 * What the app runs on when the config document is missing, unreadable or
 * malformed. These are the values that were compiled in before the panel
 * existed, so an empty database behaves exactly like the old build.
 */
export const DEFAULT_SETTINGS: AppSettings = {
  viable: 10,
  renewalNoticeDays: 5,
  starterBags: 10,
};

/**
 * The range each setting is allowed to take, and why it stops where it does.
 *
 * Bounds rather than free numbers because the panel is aimed at people who do
 * ⚠️ `viable` is no longer shown at /admin/settings. The density map it drove
 * was deleted on 2026-09-05, so the number decided nothing while still
 * inviting a founder to tune it. The field stays in the model rather than
 * being ripped out a fortnight before launch, and `coerceSettings` keeps
 * clamping it, so a stored value can neither break a screen nor surprise
 * anyone who opens the document.
 *
 * not read stack traces. A `viable` of 0 marks every empty building "ready to
 * open"; a `renewalNoticeDays` larger than the cycle warns every client every
 * day from the moment they pay. Both are typos, not decisions, and the app
 * should refuse them at the edge instead of behaving strangely afterwards.
 */
export const SETTINGS_BOUNDS: Record<
  keyof AppSettings,
  { min: number; max: number; label: string; hint: string }
> = {
  viable: {
    min: 1,
    max: 100,
    label: "კორპუსის ზღვარი",
    hint: "რამდენი აბონენტი უნდა დაგროვდეს, რომ კორპუსის გახსნა მომგებიანი იყოს.",
  },
  renewalNoticeDays: {
    min: 1,
    // Shorter than one cycle by design: a warning that starts on the day the
    // month begins is not a warning, it is the permanent state of the screen.
    max: 15,
    label: "შეხსენების დღეები",
    hint: "რამდენი დღით ადრე გავაფრთხილოთ აბონენტი, რომ თვე იწურება.",
  },
  starterBags: {
    min: 0,
    max: 100,
    label: "საწყისი პაკეტები",
    hint: "რამდენ პაკეტს ვაძლევთ ახალ აბონენტს უფასოდ. ხელახალი შეკვეთა ფასიანია.",
  },
};

const KEYS = Object.keys(SETTINGS_BOUNDS) as (keyof AppSettings)[];

/**
 * Turn whatever is in the database into settings the app can run on.
 *
 * Never throws and never returns a partial object. A missing key, a string
 * where a number belongs, a NaN, a value out of range: each falls back to its
 * default independently, so one bad field cannot take the other two down with
 * it. The screens therefore never need a "settings failed" state, which is the
 * point - config that can break the app is worse than config nobody can edit.
 */
export function coerceSettings(raw: unknown): AppSettings {
  const source = (raw ?? {}) as Partial<Record<keyof AppSettings, unknown>>;
  const out = { ...DEFAULT_SETTINGS };
  for (const key of KEYS) {
    const value = source[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const { min, max } = SETTINGS_BOUNDS[key];
    // Whole numbers only: half a neighbour is not a threshold.
    const rounded = Math.round(value);
    if (rounded < min || rounded > max) continue;
    out[key] = rounded;
  }
  return out;
}

/**
 * Is this a value the panel may store? Used to disable the save button and to
 * explain why, rather than silently clamping what the admin typed.
 */
export function isValidSetting(key: keyof AppSettings, value: number): boolean {
  const { min, max } = SETTINGS_BOUNDS[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

/** Have the settings actually been changed away from what is stored? */
export function settingsEqual(a: AppSettings, b: AppSettings): boolean {
  return KEYS.every((k) => a[k] === b[k]);
}
