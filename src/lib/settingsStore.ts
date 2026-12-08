/**
 * Firestore access for the runtime settings. Client SDK.
 *
 * ⚠️ Separate from `settings.ts` on purpose, exactly like `billing.ts` and
 * `subscriptions.ts`: the daily generator runs on the server with the Admin SDK
 * and must be able to read the same definitions without ever importing the
 * browser Firebase SDK. Pulling the client SDK into a route handler is what
 * takes the server half of the app down, and this project has already lost nine
 * days to one version of that mistake.
 */
import { doc, onSnapshot, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { AUDIT_TEXT } from "@/lib/audit";
import { addAuditLine } from "@/lib/auditLog";
import {
  coerceSettings,
  SETTINGS_DOC,
  type AppSettings,
} from "@/lib/settings";

const settingsRef = doc(db, SETTINGS_DOC.collection, SETTINGS_DOC.id);

/**
 * Live settings. Emits `DEFAULT_SETTINGS` (via `coerceSettings`) when the
 * document does not exist yet, which is the state of every database until an
 * admin presses save for the first time.
 *
 * Realtime rather than a one-shot read so that changing a number takes effect
 * on every open screen at once. Two admins on two phones looking at different
 * density thresholds is exactly the disagreement this whole panel exists to
 * prevent.
 */
export function subscribeSettings(
  onChange: (settings: AppSettings) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    settingsRef,
    (snap) => onChange(coerceSettings(snap.exists() ? snap.data() : null)),
    (error) => onError?.(error),
  );
}

/**
 * Store new settings (admin only, per Security Rules).
 *
 * A merging write: it only ever touches the three known keys, so a field added
 * to this document later by something else is not wiped by an admin saving the
 * panel.
 */
export function saveSettings(
  settings: AppSettings,
  /** What the screen showed before the edit, for the history line. */
  previous: AppSettings,
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(
    settingsRef,
    {
      viable: settings.viable,
      renewalNoticeDays: settings.renewalNoticeDays,
      starterBags: settings.starterBags,
      updatedAt: new Date().toISOString(),
    },
    { merge: true },
  );
  const text = AUDIT_TEXT.settingsChanged(previous, settings);
  if (text) addAuditLine(batch, { action: "settings_changed", text });
  return batch.commit();
}
