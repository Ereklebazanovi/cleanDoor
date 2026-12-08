/**
 * 📜 The server's half of the admin history: API routes write their line
 * through the Admin SDK once the action itself has succeeded.
 *
 * Best effort, and deliberately so here: by the time this runs the building is
 * open, the money is back on the card, the SMS have gone. Failing the request
 * now would tell the admin "it did not work" about something that did, and
 * invite them to do it twice. A line that could not be written goes to Sentry
 * instead, where it is seen.
 *
 * See `@/lib/audit` for what a line holds.
 */
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { AUDIT_COLLECTION, type AuditInput } from "@/lib/audit";
import { reportError } from "@/lib/server/report";

export async function recordAudit(
  db: Firestore,
  actorUid: string,
  entry: AuditInput,
): Promise<void> {
  try {
    await db.collection(AUDIT_COLLECTION).add({
      createdAt: FieldValue.serverTimestamp(),
      actorUid,
      action: entry.action,
      text: entry.text,
      ...(entry.targetUid ? { targetUid: entry.targetUid } : {}),
    });
  } catch (e) {
    reportError(e, "audit", { action: entry.action });
  }
}
