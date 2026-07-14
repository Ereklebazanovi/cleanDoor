/** Buildings data access. */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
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
  const ref = await addDoc(buildingsCol, { status: "forming", ...data });
  return ref.id;
}

/** Open or re-close a building (admin only): `forming` ⇄ `live`. */
export function setBuildingStatus(
  id: string,
  status: BuildingStatus,
): Promise<void> {
  return updateDoc(doc(db, "buildings", id), { status });
}

/** Delete a building (admin only). */
export function deleteBuilding(id: string): Promise<void> {
  return deleteDoc(doc(db, "buildings", id));
}
