/** Users — admin-facing list + role management. */
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  doc,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { User, UserRole } from "@/types";

export type UserWithId = User & { uid: string };

/** Live list of all users (admins may read all, per Security Rules). */
export function subscribeUsers(
  onChange: (users: UserWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, "users"), orderBy("name")),
    (snap) =>
      onChange(snap.docs.map((d) => ({ uid: d.id, ...(d.data() as User) }))),
    (error) => onError?.(error),
  );
}

/** Live single user profile (admin CRM detail view). */
export function subscribeUser(
  uid: string,
  onChange: (user: UserWithId | null) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, "users", uid),
    (snap) =>
      onChange(snap.exists() ? { uid, ...(snap.data() as User) } : null),
    (error) => onError?.(error),
  );
}

/** Change a user's role (admin only, per Security Rules). */
export function updateUserRole(uid: string, role: UserRole): Promise<void> {
  return updateDoc(doc(db, "users", uid), { role });
}
