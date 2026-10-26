/**
 * 🔑 How the assistant gets into a client's entrance: every word about it, and
 * the one place it is checked.
 *
 * Asked for by the user on 2026-10-26: almost every building in the area has
 * a keypad or a chip on the door, and a courier who cannot get in has no
 * service to deliver. Kept on the client's own profile (`users/{uid}.access`),
 * which a courier cannot read; the courier gets the day's route only, through
 * `/api/staff/access`, see `mayReadDayAccess` below.
 *
 * ✍️ Wording agreed with the user on 2026-10-26. Change it here, nowhere
 * else. The lexicon rules apply (no "ნაგავი" family, no long dashes).
 *
 * Pure: no Firebase import, so the API route, the screens and the tests share
 * it as it is.
 */
import { tbilisiDayKey } from "@/lib/date";
import type { EntryAccess, EntryMethod, UserRole } from "@/types";

export const ENTRY_METHODS: readonly EntryMethod[] = ["code", "chip", "guard", "open"];

/** Long enough for "ჭიშკარი 1234, სადარბაზო 5678#", short enough to stay a code. */
export const ACCESS_CODE_MAX = 40;
export const ACCESS_NOTE_MAX = 200;

export const ACCESS_COPY = {
  title: "სადარბაზოში შესვლა",
  hint: "ასისტენტი 10:00-12:00 შუალედში მოდის. მიუთითეთ, როგორ შევიდეს სადარბაზოში.",
  methods: {
    code: "კოდით",
    chip: "ჩიპით",
    guard: "დაცვა ან კონსიერჟი",
    open: "კარი ღიაა",
  } satisfies Record<EntryMethod, string>,
  codeLabel: "სადარბაზოს კოდი",
  codePlaceholder: "მაგ. 1234",
  chipHint: "ჩიპით შესვლაზე დაგიკავშირდებით.",
  noteLabel: "დამატებითი მითითება (არასავალდებულო)",
  notePlaceholder: "მაგ. ჭიშკრის კოდი 5678",
  /**
   * True as written: a courier is sent the code with that day's route and
   * cannot read it any other day (see `mayReadDayAccess`). Admins can, which
   * is why it names the assistant and does not say "only".
   */
  privacy: "კოდს ასისტენტი ხედავს მხოლოდ ვიზიტის დღეს.",
  /** The portal, for a profile saved before this existed. */
  nudge: "მიუთითეთ, როგორ შევიდეს ასისტენტი სადარბაზოში.",
  nudgeAction: "მითითება",
  errors: {
    method: "აირჩიეთ, როგორ შევიდეს ასისტენტი სადარბაზოში.",
    code: "მიუთითეთ სადარბაზოს კოდი.",
    codeTooLong: `კოდი ${ACCESS_CODE_MAX} სიმბოლოზე მოკლე უნდა იყოს.`,
    noteTooLong: `მითითება ${ACCESS_NOTE_MAX} სიმბოლოზე მოკლე უნდა იყოს.`,
  },
  /** The courier's card: short, read off a phone on a landing. */
  courier: {
    code: "კოდი",
    chip: "ჩიპი",
    guard: "დაცვა / კონსიერჟი",
    open: "კარი ღიაა",
    missing: "შესვლის ინფორმაცია არ არის",
  },
} as const;

/** What a form holds while it is being filled: strings, nothing chosen yet. */
export interface AccessDraft {
  method: EntryMethod | "";
  code: string;
  note: string;
}

export const EMPTY_ACCESS_DRAFT: AccessDraft = { method: "", code: "", note: "" };

export function draftFromAccess(access: EntryAccess | undefined): AccessDraft {
  if (!access) return EMPTY_ACCESS_DRAFT;
  return { method: access.method, code: access.code ?? "", note: access.note ?? "" };
}

export function isEntryMethod(value: unknown): value is EntryMethod {
  return (ENTRY_METHODS as readonly unknown[]).includes(value);
}

/** The first thing wrong with a draft, in the client's words, or `null`. */
export function accessProblem(draft: AccessDraft): string | null {
  if (!isEntryMethod(draft.method)) return ACCESS_COPY.errors.method;
  const code = draft.code.trim();
  if (draft.method === "code" && !code) return ACCESS_COPY.errors.code;
  if (code.length > ACCESS_CODE_MAX) return ACCESS_COPY.errors.codeTooLong;
  if (draft.note.trim().length > ACCESS_NOTE_MAX) return ACCESS_COPY.errors.noteTooLong;
  return null;
}

/**
 * The document to store, or `null` when the draft is not valid. A code typed
 * before switching to "chip" is dropped rather than kept out of sight: a code
 * nobody can see on the profile is a code nobody remembers to change.
 */
export function accessFromDraft(draft: AccessDraft, now = new Date()): EntryAccess | null {
  if (accessProblem(draft) || !isEntryMethod(draft.method)) return null;
  const access: EntryAccess = { method: draft.method, updatedAt: now.toISOString() };
  const code = draft.code.trim();
  const note = draft.note.trim();
  if (draft.method === "code") access.code = code;
  if (note) access.note = note;
  return access;
}

/** One line for the profile and the admin: "კოდით: 1234 · ჭიშკარი 5678". */
export function describeAccess(access: EntryAccess | undefined): string | null {
  if (!access || !isEntryMethod(access.method)) return null;
  const head =
    access.method === "code" && access.code
      ? `${ACCESS_COPY.methods.code}: ${access.code}`
      : ACCESS_COPY.methods[access.method];
  return access.note ? `${head} · ${access.note}` : head;
}

/** What the courier's screen is sent for one visit: no timestamps, no uid. */
export type CourierAccess = Pick<EntryAccess, "method" | "code" | "note">;

export function courierView(access: EntryAccess | undefined): CourierAccess | null {
  if (!access || !isEntryMethod(access.method)) return null;
  const view: CourierAccess = { method: access.method };
  if (access.method === "code" && access.code) view.code = access.code;
  if (access.note) view.note = access.note;
  return view;
}

/**
 * 🔒 May this person be sent the entrance codes of `day`'s route?
 *
 * An admin, for any day. A courier, for today only: the route they are
 * walking, never a back catalogue of every door in the city. "Today" is
 * accepted on both clocks, UTC and Tbilisi, because the courier screen keys
 * its day in UTC (the 08:00 run's key) and the two differ between 00:00 and
 * 04:00 Tbilisi time.
 */
export function mayReadDayAccess(
  role: UserRole | null | undefined,
  day: string,
  now = new Date(),
): boolean {
  if (role === "admin") return true;
  if (role !== "courier") return false;
  return day === now.toISOString().slice(0, 10) || day === tbilisiDayKey(now);
}
