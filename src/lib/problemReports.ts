/**
 * Problem reports: a client's own words about a visit that failed.
 *
 * 🗣 The failed-visit card used to end in "შეკითხვების შემთხვევაში,
 * დაგვიკავშირდით" with no way to do it from the screen the client was reading.
 * A report is that sentence made into a button: written straight from the
 * browser (it spends nothing and texts nobody), read by an admin on `/admin`,
 * who calls back and adds days or refunds from the client's page.
 */
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { ProblemReport } from "@/types";

export type ProblemReportWithId = ProblemReport & { id: string };

/** The rules' limits, mirrored so the button can say no before the server does. */
export const REPORT_MIN_CHARS = 5;
export const REPORT_MAX_CHARS = 1000;

/** Whether a report's text is one the rules will accept (trimmed). */
export function isReportText(text: string): boolean {
  const t = text.trim();
  return t.length >= REPORT_MIN_CHARS && t.length <= REPORT_MAX_CHARS;
}

/**
 * Client: report a problem with one of their visits. Exactly the five fields
 * the rules allow, nothing more; the rules also check that the visit is theirs.
 */
export async function createProblemReport(input: {
  userId: string;
  pickupId: string;
  text: string;
}): Promise<void> {
  const report: ProblemReport = {
    userId: input.userId,
    pickupId: input.pickupId,
    text: input.text.trim(),
    createdAt: new Date().toISOString(),
    status: "open",
  };
  await addDoc(collection(db, "problemReports"), report);
}

/**
 * Admin: every open report, oldest first (the order to answer them in).
 *
 * One equality filter and the order applied here: `where` + `orderBy` on two
 * fields would be a composite index the emulator never asks for and
 * production refuses without, for a list that should never be long.
 */
export function subscribeOpenProblemReports(
  onChange: (reports: ProblemReportWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, "problemReports"), where("status", "==", "open")),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as ProblemReport) }))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      ),
    (error) => onError?.(error),
  );
}

/**
 * Admin: every report from one client, open and closed, newest first.
 *
 * Single equality filter on `userId` and sorted in the browser so no
 * composite index is needed.
 */
export function subscribeUserProblemReports(
  userId: string,
  onChange: (reports: ProblemReportWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    query(collection(db, "problemReports"), where("userId", "==", userId)),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as ProblemReport) }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      ),
    (error) => onError?.(error),
  );
}

/**
 * Admin: done with this one. The three fields the rules allow and nothing
 * else; the client's words stay as they were written.
 */
export async function closeProblemReport(id: string, adminUid: string): Promise<void> {
  await updateDoc(doc(db, "problemReports", id), {
    status: "closed",
    closedBy: adminUid,
    closedAt: new Date().toISOString(),
  });
}

/**
 * The day of the visit a report is about, as `YYYY-MM-DD`, read off the
 * pickup's id (`{uid}_{YYYY-MM-DD}`, the daily generator's key). `null` for
 * an id in any other shape rather than a guessed date.
 */
export function reportVisitDay(pickupId: string): string | null {
  return /_(\d{4}-\d{2}-\d{2})$/.exec(pickupId)?.[1] ?? null;
}
