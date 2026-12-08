/**
 * 📜 The admin history ("ისტორია"): one line for every action that changes
 * money, access or the day's route, written in the same moment as the action.
 *
 * Why it exists: "the system did it by itself" and "somebody pressed a button"
 * look the same from the outside. With a line per action, who did what and
 * when is read off the screen instead of reconstructed.
 *
 * Pure on purpose. The sentences are shared by the browser (an admin's own
 * writes, committed in one batch with their line) and the server (API routes,
 * through the Admin SDK), and are tested without Firebase.
 *
 * A line holds:
 *   createdAt  the SERVER's clock, never the device's;
 *   actorUid   who did it (checked against the signed-in account);
 *   action     a fixed key, for filtering later;
 *   text       the finished Georgian sentence;
 *   targetUid  whose account, for an action on a person.
 *
 * People are stored by id and named when the history is read, so a deleted
 * account loses its name here too. Never written: passwords, door codes,
 * addresses, or anything a client did themselves.
 *
 * Lines are permanent. Firestore rules allow neither an update nor a delete,
 * for anyone.
 */
import type { AppSettings } from "@/lib/settings";
import { SETTINGS_BOUNDS } from "@/lib/settings";
import type { UserRole } from "@/types";

export const AUDIT_COLLECTION = "auditLogs";

/** How many lines the history page reads at a time. */
export const AUDIT_PAGE_SIZE = 50;

/** Firestore rules hold `text` to this length as well. */
export const AUDIT_TEXT_MAX = 300;

export const AUDIT_ACTIONS = [
  "building_created",
  "building_deleted",
  "building_opened",
  "building_closed",
  "building_courier",
  "client_building",
  "client_access",
  "payment_recorded",
  "payment_reversed",
  "days_credited",
  "card_refunded",
  "subscription_canceled",
  "subscription_uncanceled",
  "subscription_paused",
  "subscription_resumed",
  "staff_created",
  "role_changed",
  "client_deleted",
  "settings_changed",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** What is written. `createdAt` is added by whoever writes it. */
export interface AuditInput {
  action: AuditAction;
  text: string;
  targetUid?: string;
}

/** Whose account, in the possessive the sentence needs. */
const ROLE_GENITIVE: Record<UserRole, string> = {
  user: "აბონენტის",
  courier: "კურიერის",
  admin: "ადმინისტრატორის",
};

const CREDIT_REASON_PHRASE: Record<"missed_visit" | "other", string> = {
  missed_visit: "კურიერი ვერ მივიდა",
  other: "სხვა მიზეზი",
};

const REFUND_REASON_PHRASE: Record<"company_fault" | "other", string> = {
  company_fault: "კომპანიის მიზეზით",
  other: "სხვა მიზეზით",
};

/** 6000 → "60", 2333 → "23.33". */
export function formatGel(tetri: number): string {
  const gel = tetri / 100;
  return Number.isInteger(gel) ? String(gel) : gel.toFixed(2);
}

/** Kept within the rules' limit whatever a building happens to be called. */
function clip(text: string): string {
  return text.length <= AUDIT_TEXT_MAX ? text : `${text.slice(0, AUDIT_TEXT_MAX - 1)}…`;
}

/** Every sentence the history can show. One place, so the wording is one edit. */
export const AUDIT_TEXT = {
  buildingCreated: (name: string) => clip(`დაემატა კორპუსი „${name}“.`),
  buildingDeleted: (name: string) => clip(`წაიშალა კორპუსი „${name}“.`),
  buildingOpened: (name: string, waiting: number, notified: number) =>
    clip(
      waiting === 0
        ? `გაიხსნა კორპუსი „${name}“. მოლოდინში არავინ იყო.`
        : `გაიხსნა კორპუსი „${name}“. მოლოდინში იყო ${waiting}, SMS გაეგზავნა ${notified}-ს.`,
    ),
  buildingClosed: (name: string) => clip(`დაიხურა კორპუსი „${name}“.`),
  courierAssigned: (building: string, courier: string) =>
    clip(`კორპუსს „${building}“ მიება კურიერი ${courier}.`),
  courierRemoved: (building: string) => clip(`კორპუსს „${building}“ მოეხსნა კურიერი.`),
  clientBuilding: (building: string | null) =>
    clip(building ? `კორპუსი შეიცვალა: „${building}“.` : "კორპუსი მოიხსნა."),
  clientAccess: () => "შეიცვალა სადარბაზოში შესვლის მონაცემები.",
  paymentRecorded: () => "ჩაიწერა გადარიცხვით გადახდა (1 თვე).",
  paymentReversed: () => "გაუქმდა ხელით ჩაწერილი გადახდა.",
  daysCredited: (days: number, reason: "missed_visit" | "other") =>
    `დაემატა ${days} დღე (${CREDIT_REASON_PHRASE[reason]}).`,
  cardRefunded: (tetri: number, days: number, reason: "company_fault" | "other") =>
    `ბარათზე დაბრუნდა ${formatGel(tetri)} ₾, ${days} დღე (${REFUND_REASON_PHRASE[reason]}).`,
  subscriptionCanceled: () => "გამოწერა გაუქმდა: აღარ განახლდება.",
  subscriptionUncanceled: () => "გამოწერის გაუქმება მოიხსნა.",
  subscriptionPaused: () => "სერვისი შეჩერდა.",
  subscriptionResumed: () => "სერვისი განახლდა.",
  staffCreated: (role: UserRole) => `შეიქმნა ${ROLE_GENITIVE[role]} ანგარიში.`,
  /** Takes the labels, not the roles: the screen already holds `ROLE_LABEL`. */
  roleChanged: (fromLabel: string, toLabel: string) =>
    `როლი შეიცვალა: ${fromLabel} → ${toLabel}.`,
  clientDeleted: () => "აბონენტის ანგარიში წაიშალა.",
  /** `null` when nothing actually changed: then there is nothing to record. */
  settingsChanged: (before: AppSettings, after: AppSettings): string | null => {
    const changes = (Object.keys(SETTINGS_BOUNDS) as (keyof AppSettings)[])
      .filter((key) => before[key] !== after[key])
      .map((key) => `${SETTINGS_BOUNDS[key].label} ${before[key]} → ${after[key]}`);
    return changes.length ? clip(`პარამეტრები შეიცვალა: ${changes.join(", ")}.`) : null;
  },
} as const;
