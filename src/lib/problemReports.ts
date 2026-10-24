/**
 * Problem reports: a client's own words about a visit that failed.
 *
 * 🗣 The failed-visit card used to end in "შეკითხვების შემთხვევაში,
 * დაგვიკავშირდით" with no way to do it from the screen the client was reading.
 * A report is that sentence made into a button: written straight from the
 * browser (it spends nothing and texts nobody), read by an admin on `/admin`,
 * who calls back and adds days or refunds from the client's page.
 */
import { addDoc, collection } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { ProblemReport } from "@/types";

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
