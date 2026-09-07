/** Early Access leads — public create, admin read. */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";

/**
 * Where a lead came from.
 *
 * `early-access` — the landing form, from someone with no account.
 * `building-request` — someone finished registering but their building was not
 *   on the list, so they typed it in.
 */
export type LeadSource = "early-access" | "building-request";

export interface Lead {
  name: string;
  email: string;
  phone: string;
  /** Free-text building/address — coverage may not exist yet at signup time. */
  address: string;
  /** ISO timestamp. */
  createdAt: string;
  source: LeadSource;
  /** Set only on `building-request`: the account waiting on this building. */
  userId?: string;
}

export type LeadWithId = Lead & { id: string };

export const LEAD_SOURCE_LABEL: Record<LeadSource, string> = {
  "early-access": "ადრეული წვდომა",
  "building-request": "კორპუსის მოთხოვნა",
};

/** Public: submit an Early Access lead (rules allow create-only). */
export async function createLead(
  input: Pick<Lead, "name" | "email" | "phone" | "address">,
): Promise<void> {
  const lead: Lead = {
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    address: input.address.trim(),
    createdAt: new Date().toISOString(),
    source: "early-access",
  };
  await addDoc(collection(db, "leads"), lead);
}

/**
 * A registrant whose building was not on the list.
 *
 * 🚨 This does NOT create a `buildings` document, and that is the whole design.
 * If clients could write buildings directly, "ჭავჭავაძე 37", "ი. ჭავჭავაძის
 * გამზირი 37" and "chavchavadze 37" would become three separate buildings,
 * their residents would never be counted as neighbours, and that address would
 * never reach the density threshold that opens it. So what the client types
 * lands here, as a lead, and an ADMIN creates the one clean building record and
 * links the account to it. Duplicates are cheap in `leads` and expensive in
 * `buildings`; the admin is the gate between them. (Founders' decision #3.)
 */
export async function createBuildingRequestLead(input: {
  userId: string;
  name: string;
  email: string;
  phone: string;
  /** Exactly what the user typed, untouched apart from trimming. */
  address: string;
}): Promise<void> {
  const lead: Lead = {
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    address: input.address.trim(),
    createdAt: new Date().toISOString(),
    source: "building-request",
    userId: input.userId,
  };
  await addDoc(collection(db, "leads"), lead);
}

/**
 * Admin: the building request this one account is waiting on, if any.
 *
 * 🏢 Used on the client's own page, where it is the only clue an admin has
 * about WHICH building to create. Equality on one field, sorted in memory, so
 * it needs no composite index.
 *
 * Newest wins: somebody who registered twice, or was linked and later unlinked,
 * should be read by what they asked for most recently.
 */
export function subscribeBuildingRequestFor(
  userId: string,
  onChange: (lead: LeadWithId | null) => void,
): () => void {
  return onSnapshot(
    query(collection(db, "leads"), where("userId", "==", userId)),
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Lead) }))
        .filter((l) => l.source === "building-request")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onChange(rows[0] ?? null);
    },
    () => onChange(null),
  );
}

/**
 * Admin: remove a request from the queue.
 *
 * 🗑 For the ones no building will ever come out of: an address outside the two
 * districts we serve, a duplicate from somebody who registered twice, a test,
 * a name typed into the wrong field.
 *
 * ⚠️ Deletes the REQUEST, never the account. Whoever asked keeps their login,
 * their unit address and their empty `buildingId`, so nothing they did is
 * destroyed by an admin tidying a list. What it does mean is that nobody is
 * being reminded about them any more, which is why the confirmation says so
 * out loud.
 *
 * A HANDLED request needs none of this. It disappears from the queue on its
 * own the moment the account is linked, because "handled" is derived from the
 * account and not stored here.
 */
export function deleteLead(id: string): Promise<void> {
  return deleteDoc(doc(db, "leads", id));
}

/** Admin: live list of leads, newest first. */
export function subscribeLeads(
  onChange: (leads: LeadWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, "leads"), orderBy("createdAt", "desc")),
    (snap) =>
      onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Lead) }))),
    (error) => onError?.(error),
  );
}
