/**
 * Firebase Admin SDK — SERVER ONLY.
 *
 * Never import this from a client component. It holds privileged credentials
 * and bypasses Firestore Security Rules. This is the seam where server-
 * authoritative writes live (subscription changes now; TBC webhooks later).
 *
 * Credentials come from `FIREBASE_ADMIN_KEY_BASE64` — the base64 of the
 * service-account JSON (see `.env.example`). Loaded lazily so a missing key
 * never breaks the build, only the routes that actually need it.
 */
import {
  initializeApp,
  getApps,
  getApp,
  cert,
  type App,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

interface ServiceAccountJson {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cached: { auth: Auth; db: Firestore } | null = null;

function loadServiceAccount(): ServiceAccountJson {
  const b64 = process.env.FIREBASE_ADMIN_KEY_BASE64;
  if (!b64) {
    throw new Error(
      "FIREBASE_ADMIN_KEY_BASE64 is not set — add the base64 service-account key to .env.local (see .env.example).",
    );
  }
  return JSON.parse(
    Buffer.from(b64, "base64").toString("utf8"),
  ) as ServiceAccountJson;
}

export function getAdmin(): { auth: Auth; db: Firestore } {
  if (cached) return cached;

  // 🧪 Half an emulator setup is worse than none. With only the public flag
  // set, the browser writes to the emulator while these routes read and write
  // PRODUCTION, and every screen then disagrees with every route. The Admin SDK
  // follows the two host variables on its own; `npm run dev:emu` sets them
  // together with the flag, so the only way to reach this line is setting the
  // flag by hand - and that should fail loudly, not half-work.
  if (
    process.env.NEXT_PUBLIC_USE_EMULATORS === "1" &&
    !(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST)
  ) {
    throw new Error(
      "NEXT_PUBLIC_USE_EMULATORS=1 without FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST. Start the app with `npm run dev:emu`; never set the flag by hand.",
    );
  }

  const sa = loadServiceAccount();
  const app: App = getApps().length
    ? getApp()
    : initializeApp({
        credential: cert({
          projectId: sa.project_id,
          clientEmail: sa.client_email,
          privateKey: sa.private_key,
        }),
      });

  cached = { auth: getAuth(app), db: getFirestore(app) };
  return cached;
}
