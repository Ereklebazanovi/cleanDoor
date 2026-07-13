/** Early Access leads — public create, admin read. */
import {
  addDoc,
  collection,
  onSnapshot,
  orderBy,
  query,
} from "firebase/firestore";
import { db } from "@/lib/firebase";

export interface Lead {
  name: string;
  email: string;
  phone: string;
  /** Free-text building/address — coverage may not exist yet at signup time. */
  address: string;
  /** ISO timestamp. */
  createdAt: string;
  source: "early-access";
}

export type LeadWithId = Lead & { id: string };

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
