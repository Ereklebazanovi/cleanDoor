/** Users — admin-facing list + role management. */
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  doc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { AUDIT_TEXT } from "@/lib/audit";
import { addAuditLine } from "@/lib/auditLog";
import type { EntryAccess, User, UserRole } from "@/types";

export type UserWithId = User & { uid: string };

/**
 * The one Georgian name for each role, shared by every screen that shows one.
 *
 * ⚠️ Used to be typed out separately in FOUR files (`AppShell.tsx`,
 * `/admin/settings`, `/account`, `/admin/users/[uid]`), and the copies had
 * already drifted once: a local edit meant to test something left the
 * settings page reading "კურიერ-" — a fragment of the word, on a screen a
 * manager opens to manage staff. Centralised so a wording change (or another
 * stray edit) can only happen once, in one place, and every screen agrees by
 * construction.
 *
 * 🚚 `courier: "კურიერი"` since 2026-09-07, by business decision:
 * the admin-facing "ასისტენტი" (the soft, client-facing word for the same
 * role) read as unclear on the screen where an admin is HIRING one -
 * "ასისტენტი" names a courtesy, not a job, and an admin choosing a role for
 * a new account needs the operational word, not the brand one.
 *
 * ⚠️ This is the STAFF-FACING word only: what an admin picks when adding
 * someone, and what a courier reads about their own role on `/account`. The
 * separate, deliberately different CLIENT-facing vocabulary - "ასისტენტი"
 * in SMS text, the portal, and `/terms` - is untouched. That split is the
 * point: an admin managing staff needs "courier"; a client waiting for a
 * knock at the door needs the gentler word. Search `ასისტენტ` across `src/`
 * before changing either half, so the other one is never touched by mistake.
 */
export const ROLE_LABEL: Record<UserRole, string> = {
  user: "აბონენტი",
  courier: "კურიერი",
  admin: "ადმინისტრატორი",
};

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
export function updateUserRole(
  uid: string,
  role: UserRole,
  /** The role being replaced, for the history line. */
  from: UserRole,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, "users", uid), { role });
  addAuditLine(batch, {
    action: "role_changed",
    text: AUDIT_TEXT.roleChanged(ROLE_LABEL[from], ROLE_LABEL[role]),
    targetUid: uid,
  });
  return batch.commit();
}

/**
 * Link a client to a building, or unlink them (`null`).
 *
 * 🏢 Added 2026-09-07, and it closes the one flow that had no ending. Somebody
 * registering whose building is not on the list gets an account with an empty
 * `buildingId` and their typed address goes to `leads` for an admin to turn
 * into a real building (see `createBuildingRequestLead` for why clients may
 * never write `buildings` themselves). Creating that building was possible.
 * Attaching the person who asked for it was not: this screen showed the
 * building as text, so the account sat unlinked for ever, and the daily
 * generator skips anyone without a `buildingId` - silently, because from its
 * side there is nothing to schedule.
 *
 * Admin only, which the Security Rules already enforce: `users/{uid}` update
 * is open to an admin, and to the owner only while their `role` is unchanged.
 */
export function updateUserBuilding(
  uid: string,
  buildingId: string | null,
  /** The building's name for the history line; `null` when unlinking. */
  buildingName: string | null,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, "users", uid), { buildingId: buildingId ?? "" });
  addAuditLine(batch, {
    action: "client_building",
    text: AUDIT_TEXT.clientBuilding(buildingId ? buildingName ?? "" : null),
    targetUid: uid,
  });
  return batch.commit();
}

/**
 * Self-service profile edit. Only the fields a user is allowed to change:
 * name, phone, and unit-level address. Role and buildingId are deliberately
 * excluded (rules forbid role escalation; building change is admin territory).
 */
export function updateMyProfile(
  uid: string,
  data: { name: string; phone: string; address: string },
): Promise<void> {
  return updateDoc(doc(db, "users", uid), data);
}

/**
 * 🔑 Save how the assistant gets into the entrance: the client for themselves
 * on /account, or an admin for anyone. Firestore rules hold both to the shape
 * in `@/lib/access`; build the value with `accessFromDraft`.
 */
export function updateUserAccess(uid: string, access: EntryAccess): Promise<void> {
  // 📜 A client editing their own entrance is the client's business and stays
  // out of the admin history; an admin changing somebody else's is recorded,
  // without the code itself.
  if (auth.currentUser?.uid === uid) {
    return updateDoc(doc(db, "users", uid), { access });
  }
  const batch = writeBatch(db);
  batch.update(doc(db, "users", uid), { access });
  addAuditLine(batch, {
    action: "client_access",
    text: AUDIT_TEXT.clientAccess(),
    targetUid: uid,
  });
  return batch.commit();
}

/**
 * 🗑 Admin: delete a client's account through `/api/users/delete`. The
 * typed email travels with it and is checked on the server against the
 * client's own. What is deleted, anonymised and kept is decided there.
 */
export async function deleteClientAccount(uid: string, confirmEmail: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");
  const res = await fetch("/api/users/delete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${await user.getIdToken()}`,
    },
    body: JSON.stringify({ uid, confirmEmail }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
    throw new Error(data.detail ?? data.error ?? "delete_failed");
  }
}
