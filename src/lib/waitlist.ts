/** Waitlist social proof — client-side read of the neighbour count. */
import { auth } from "@/lib/firebase";

/**
 * How many people are registered to the current user's building (their own,
 * server-verified). Best-effort: returns `null` on any failure so the UI can
 * simply omit the number rather than show an error. Never throws.
 */
export async function getNeighborCount(): Promise<number | null> {
  const user = auth.currentUser;
  if (!user) return null;

  try {
    const token = await user.getIdToken();
    const res = await fetch("/api/waitlist/count", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { count?: number };
    return typeof data.count === "number" ? data.count : null;
  } catch {
    return null;
  }
}
