/** Buildings data access. */
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  writeBatch,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { AUDIT_TEXT } from "@/lib/audit";
import { addAuditLine } from "@/lib/auditLog";
import type { Building, BuildingStatus } from "@/types";

export type BuildingWithId = Building & { id: string };

/**
 * Is the building open for service? Legacy docs without a `status` predate the
 * waitlist model and are treated as already-live (backward compatible).
 */
export function isBuildingLive(b: { status?: BuildingStatus }): boolean {
  return (b.status ?? "live") === "live";
}

const buildingsCol = collection(db, "buildings");

function toBuildings(
  docs: { id: string; data: () => unknown }[],
): BuildingWithId[] {
  return docs.map((d) => ({ id: d.id, ...(d.data() as Building) }));
}

/** One-shot fetch (used by the registration dropdown). */
export async function getBuildings(): Promise<BuildingWithId[]> {
  const snapshot = await getDocs(query(buildingsCol, orderBy("name")));
  return toBuildings(snapshot.docs);
}

/** One-shot fetch of a single building by id (used to resolve a user's home). */
export async function getBuilding(id: string): Promise<BuildingWithId | null> {
  const snap = await getDoc(doc(db, "buildings", id));
  return snap.exists() ? { id: snap.id, ...(snap.data() as Building) } : null;
}

/**
 * Live view of ONE building, `null` when the document does not exist.
 *
 * For the client's own building in /portal, where the moment it matters most
 * is the moment it changes: an admin opens it, the neighbours are texted, and
 * a client who already had the page open must see the payment option appear
 * rather than "კორპუსი ჯერ არ გახსნილა" until they think to reload.
 */
export function subscribeBuilding(
  id: string,
  onChange: (building: BuildingWithId | null) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    doc(db, "buildings", id),
    (snap) =>
      onChange(
        snap.exists() ? { id: snap.id, ...(snap.data() as Building) } : null,
      ),
    (error) => onError?.(error),
  );
}

/** Live subscription (used by the admin list). Returns an unsubscribe fn. */
export function subscribeBuildings(
  onChange: (buildings: BuildingWithId[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return onSnapshot(
    query(buildingsCol, orderBy("name")),
    (snapshot) => onChange(toBuildings(snapshot.docs)),
    (error) => onError?.(error),
  );
}

/**
 * Create a building (admin only, per Security Rules). New buildings start
 * `forming` (waitlist) unless the caller overrides. Returns the new id.
 */
export async function createBuilding(data: Building): Promise<string> {
  const ref = doc(buildingsCol);
  const batch = writeBatch(db);
  batch.set(ref, { status: "forming", ...data });
  addAuditLine(batch, { action: "building_created", text: AUDIT_TEXT.buildingCreated(data.name) });
  await batch.commit();
  return ref.id;
}

/** Why a building cannot be closed yet. Said by `closeBuilding`'s refusal. */
export const BUILDING_HAS_SUBSCRIBERS =
  "კორპუსში აქტიური აბონენტები არიან, ჯერ მათი საკითხი უნდა მოგვარდეს.";

/** ...and the other reason: a payment page in it can still be paid. */
export const BUILDING_HAS_OPEN_CHECKOUT =
  "კორპუსში გადახდის გვერდი ღიაა. სცადეთ ერთ საათში.";

/**
 * Re-close a building (admin only): `live` → `forming`, through
 * `/api/buildings/close`.
 *
 * This was `setBuildingStatus`, a plain browser write, with the rule "only
 * while nobody pays" living in a comment. The rule is now the server's: it is
 * checked in the same transaction as the write, so it cannot be raced and
 * cannot be skipped by a screen that forgot to ask. Nothing is sent to anyone.
 *
 * Refused with the sentence an admin needs when someone in the building has
 * an active or paused subscription: that is a person to sort out first, not
 * an error to retry.
 */
export async function closeBuilding(id: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  const res = await fetch("/api/buildings/close", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ buildingId: id }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      detail?: string;
    };
    if (data.error === "has_subscribers") {
      throw new Error(BUILDING_HAS_SUBSCRIBERS);
    }
    if (data.error === "open_checkout") {
      throw new Error(BUILDING_HAS_OPEN_CHECKOUT);
    }
    throw new Error(data.detail ?? data.error ?? "close_failed");
  }
}

/**
 * Assign this building to a courier, or hand it back to nobody (`null`).
 *
 * 🚚 Takes effect on the courier's screen the moment it is written: /staff
 * reads the assignment through the building, not off a copy taken when the day
 * was generated. That is what makes this the force-majeure tool as well as the
 * planning one - a courier who cannot go out is fixed by moving their
 * buildings to somebody else, and the change lands mid-morning.
 *
 * ⚠️ Being unassigned is a real state and `deleteField()` is how it is stored:
 * writing `""` or `null` would leave a value that reads as an id everywhere
 * else and would never match `undefined` in the filters on /staff.
 */
export function setBuildingCourier(
  id: string,
  courierId: string | null,
  /** For the history line: the names as the admin saw them. */
  names: { building: string; courier: string | null },
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, "buildings", id), {
    courierId: courierId ?? deleteField(),
  });
  addAuditLine(batch, {
    action: "building_courier",
    text:
      courierId && names.courier
        ? AUDIT_TEXT.courierAssigned(names.building, names.courier)
        : AUDIT_TEXT.courierRemoved(names.building),
  });
  return batch.commit();
}

/** What opening a building did: who was waiting, and who was actually reached. */
export interface OpenBuildingResult {
  opened: boolean;
  waiting?: number;
  notified?: number;
  alreadyLive?: boolean;
}

/**
 * Open a building and tell the neighbours who have been waiting.
 *
 * Server-side (`/api/buildings/open`) because it spends money: every person on
 * that waiting list gets a text message. The recipient list is computed there
 * from the database, never sent from here.
 */
export async function openBuilding(id: string): Promise<OpenBuildingResult> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  const res = await fetch("/api/buildings/open", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ buildingId: id }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      detail?: string;
    };
    throw new Error(data.detail ?? data.error ?? "open_failed");
  }
  return res.json() as Promise<OpenBuildingResult>;
}

/** Delete a building (admin only). */
export function deleteBuilding(id: string, name: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, "buildings", id));
  addAuditLine(batch, { action: "building_deleted", text: AUDIT_TEXT.buildingDeleted(name) });
  return batch.commit();
}
