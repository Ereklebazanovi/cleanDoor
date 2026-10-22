/**
 * The waitlist gate: may this client pay for a month today?
 *
 * 🏢 Only when their building is open. Taking money for a building no courier
 * visits is the worst version of a billing bug, and money is never returned.
 * The portal already hides the payment for a building that is `forming` or not
 * yet created, but that is a UI courtesy: the endpoints that start a payment
 * are reachable directly, and billing state must never depend on the client
 * having behaved.
 *
 * Asked BEFORE money moves, never after. Once a card has been charged the
 * payment is recorded whatever this says, because refusing it would keep the
 * money and withhold the month.
 *
 * An admin recording a payment does not ask: the admin IS the gate, and may
 * legitimately settle an account while a building is reopened.
 *
 * Server-side twin of `isBuildingLive` in `@/lib/buildings`, which cannot be
 * imported here because that module starts the browser SDK.
 */
import type { Firestore } from "firebase-admin/firestore";

/** Why a payment may not start. Sent to the client as the error code. */
export type BuildingGateRefusal = "building_pending" | "building_forming";

/** `null` when the client may pay, otherwise the reason they may not. */
export async function buildingGate(
  db: Firestore,
  uid: string,
): Promise<BuildingGateRefusal | null> {
  const userSnap = await db.collection("users").doc(uid).get();
  const buildingId = userSnap.exists
    ? ((userSnap.data() as { buildingId?: string }).buildingId ?? "")
    : "";
  // No building at all: they asked for one an admin has not created yet.
  if (!buildingId) return "building_pending";

  const buildingSnap = await db.collection("buildings").doc(buildingId).get();
  // Legacy docs without `status` count as live, as everywhere else. A building
  // that no longer exists is not live.
  const status = buildingSnap.exists
    ? ((buildingSnap.data() as { status?: string }).status ?? "live")
    : null;
  return status === "live" ? null : "building_forming";
}
