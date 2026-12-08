/**
 * 📜 The browser's half of the admin history: an admin's own writes carry
 * their line IN THE SAME BATCH as the change, and the page that reads it.
 *
 * One batch rather than "change, then try to log": a batch lands whole or not
 * at all, so a change with no line behind it cannot exist. If the line were
 * refused, the change would be refused with it and the admin would see the
 * error at once. Better than a history with silent gaps.
 *
 * See `@/lib/audit` for what a line holds and the server's writer in
 * `@/lib/server/audit` for the API routes.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  type QueryDocumentSnapshot,
  type WriteBatch,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { AUDIT_COLLECTION, AUDIT_PAGE_SIZE, type AuditAction, type AuditInput } from "@/lib/audit";
import type { User } from "@/types";

/** Add the signed-in admin's line for `entry` to `batch`. Commit is the caller's. */
export function addAuditLine(batch: WriteBatch, entry: AuditInput): void {
  const me = auth.currentUser;
  if (!me) throw new Error("არ ხართ ავტორიზებული.");
  batch.set(doc(collection(db, AUDIT_COLLECTION)), {
    createdAt: serverTimestamp(),
    actorUid: me.uid,
    action: entry.action,
    text: entry.text,
    ...(entry.targetUid ? { targetUid: entry.targetUid } : {}),
  });
}

/** One line as the history page shows it. */
export interface AuditLine {
  id: string;
  at: Date | null;
  actorUid: string;
  action: AuditAction;
  text: string;
  targetUid?: string;
}

export interface AuditPage {
  lines: AuditLine[];
  /** Pass back to read the next, older page; `null` when there is none. */
  cursor: QueryDocumentSnapshot | null;
}

/**
 * Newest first, one page at a time, read ONCE (no live listener): the history
 * is consulted, not watched, and a listener would bill a read for every line
 * written while the page sat open.
 */
export async function getAuditPage(after?: QueryDocumentSnapshot | null): Promise<AuditPage> {
  const q = query(
    collection(db, AUDIT_COLLECTION),
    orderBy("createdAt", "desc"),
    ...(after ? [startAfter(after)] : []),
    limit(AUDIT_PAGE_SIZE),
  );
  const snap = await getDocs(q);
  const lines = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      at: data.createdAt?.toDate?.() ?? null,
      actorUid: data.actorUid as string,
      action: data.action as AuditAction,
      text: data.text as string,
      ...(data.targetUid ? { targetUid: data.targetUid as string } : {}),
    };
  });
  return {
    lines,
    cursor: snap.docs.length === AUDIT_PAGE_SIZE ? snap.docs[snap.docs.length - 1] : null,
  };
}

/**
 * Names for the people a page of lines mentions, read one profile each.
 * A profile that no longer exists is simply absent from the map: the screen
 * then says the account was deleted, which is the truth.
 */
export async function getPeopleNames(uids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = [...new Set(uids)].filter(Boolean);
  const snaps = await Promise.all(
    unique.map((uid) => getDoc(doc(db, "users", uid)).catch(() => null)),
  );
  snaps.forEach((snap, i) => {
    if (snap?.exists()) {
      const name = (snap.data() as User).name?.trim();
      names.set(unique[i], name || "უსახელო ანგარიში");
    }
  });
  return names;
}
