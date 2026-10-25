/**
 * 🗑 Deleting a client's account, by an admin.
 *
 * Two kinds of data, and the difference is the point:
 *
 *   · the PERSON: their profile, login, subscription and its credit log,
 *     notifications, package and problem requests, the building they asked
 *     for, and the reset-email counter keyed on their address. Deleted.
 *   · the RECORD of what happened: visits made and messages sent are the
 *     company's own history, and card payments are accounting the law expects
 *     us to keep. Visits and messages are ANONYMISED (no owner, no address, no
 *     number); payments are kept exactly as they are.
 *
 * What goes where is a pure plan (`accountDeletionPlan`), unit-tested in
 * `tests/accounts.test.mjs`, and the route only carries it out.
 */
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { PASSWORD_RESETS_COLLECTION, resetKey } from "@/lib/server/passwordReset";
import type { User } from "@/types";

export type DeletionRefusal = "no_such_user" | "not_a_client" | "email_mismatch";

/**
 * May this account be deleted, given what the admin typed?
 *
 * Clients only: an admin or a courier is staff, removed some other way and
 * never by a button on a client's page. The email must match what the page
 * showed (case and surrounding spaces aside): the typed address is the
 * proof that the admin knows WHICH account is about to go.
 */
export function decideAccountDeletion(
  user: Pick<User, "role" | "email"> | null,
  confirmEmail: unknown,
): { ok: true } | { ok: false; reason: DeletionRefusal } {
  if (!user) return { ok: false, reason: "no_such_user" };
  if (user.role !== "user") return { ok: false, reason: "not_a_client" };
  const typed = typeof confirmEmail === "string" ? confirmEmail.trim().toLowerCase() : "";
  if (!typed || typed !== (user.email ?? "").trim().toLowerCase()) {
    return { ok: false, reason: "email_mismatch" };
  }
  return { ok: true };
}

/** Rows found by `field == uid` in `collection`, and what to do with them. */
export interface ByOwner {
  collection: string;
  field: string;
}

export interface DeletionPlan {
  /** The Firebase Auth account: the login itself. */
  authUid: string;
  /** Kept, but with every field that pointed at the person overwritten. */
  anonymise: (ByOwner & { set: Record<string, string> })[];
  /** Deleted outright, found by owner. */
  deleteByOwner: ByOwner[];
  /** Whole sub-collections deleted. */
  deleteSubcollections: string[];
  /**
   * Single documents deleted, IN THIS ORDER. `users/{uid}` is last on
   * purpose: until it goes, the client's admin page still opens, so a run
   * cut short half way can simply be pressed again.
   */
  deleteDocs: string[];
  /** Collections deliberately left untouched, named so nobody "fixes" it. */
  keep: string[];
}

export function accountDeletionPlan(uid: string, email: string): DeletionPlan {
  return {
    authUid: uid,
    anonymise: [
      // The visit happened, a courier walked there, it counts in the day's
      // numbers and in a refund dispute: kept, but no longer anybody's.
      {
        collection: "pickups",
        field: "userId",
        set: { userId: "deleted", addressSnapshot: "-" },
      },
      // The SMS log is the spending record against the daily cap. The number
      // goes, and so does the provider's echo of it (the dry-run reply quotes
      // the number back).
      { collection: "sms", field: "userId", set: { to: "-", providerMessage: "-" } },
    ],
    deleteByOwner: [
      { collection: "notifications", field: "userId" },
      { collection: "bagRequests", field: "userId" },
      { collection: "problemReports", field: "userId" },
      // A "building-request" lead holds their name, email, phone and address.
      { collection: "leads", field: "userId" },
    ],
    deleteSubcollections: [`subscriptions/${uid}/credits`],
    deleteDocs: [
      `subscriptions/${uid}`,
      `${PASSWORD_RESETS_COLLECTION}/${resetKey(email)}`,
      `users/${uid}`,
    ],
    keep: ["payments"],
  };
}

/** How many documents each step touched, for the admin's answer and the log. */
export type DeletionCounts = Record<string, number>;

const BATCH = 400;

/**
 * Carry out a plan. The login goes FIRST, so nobody can be signed in to an
 * account whose data is being taken apart; the profile goes LAST (see
 * `deleteDocs`). Every step is safe to run again, so a run that stopped half
 * way is finished by pressing the button once more.
 */
export async function executeAccountDeletion(
  db: Firestore,
  auth: Auth,
  uid: string,
  plan: DeletionPlan,
): Promise<DeletionCounts> {
  const counts: DeletionCounts = {};

  try {
    await auth.deleteUser(plan.authUid);
    counts.auth = 1;
  } catch (e) {
    // Already gone (a second press): the rest still has to happen.
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
    counts.auth = 0;
  }

  for (const step of plan.anonymise) {
    const snap = await db.collection(step.collection).where(step.field, "==", uid).get();
    for (let i = 0; i < snap.docs.length; i += BATCH) {
      const batch = db.batch();
      for (const d of snap.docs.slice(i, i + BATCH)) batch.update(d.ref, step.set);
      await batch.commit();
    }
    counts[`anonymised:${step.collection}`] = snap.size;
  }

  for (const step of plan.deleteByOwner) {
    const snap = await db.collection(step.collection).where(step.field, "==", uid).get();
    for (let i = 0; i < snap.docs.length; i += BATCH) {
      const batch = db.batch();
      for (const d of snap.docs.slice(i, i + BATCH)) batch.delete(d.ref);
      await batch.commit();
    }
    counts[`deleted:${step.collection}`] = snap.size;
  }

  for (const path of plan.deleteSubcollections) {
    const snap = await db.collection(path).get();
    for (let i = 0; i < snap.docs.length; i += BATCH) {
      const batch = db.batch();
      for (const d of snap.docs.slice(i, i + BATCH)) batch.delete(d.ref);
      await batch.commit();
    }
    counts[`deleted:${path}`] = snap.size;
  }

  for (const path of plan.deleteDocs) {
    await db.doc(path).delete();
  }
  counts.docs = plan.deleteDocs.length;

  return counts;
}
