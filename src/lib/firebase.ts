/**
 * Firebase client SDK — single shared instance.
 *
 * Uses the modular ("tree-shakeable") SDK. Guarded with `getApps()` so Next.js
 * fast-refresh / repeated imports never re-initialize the app.
 *
 * Config comes from `NEXT_PUBLIC_FIREBASE_*` env vars (see `.env.example`).
 */
import { initializeApp, getApp, getApps, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

/**
 * 🧪 The local Firebase emulators instead of production.
 *
 * Without this the browser had no way to reach the emulators at all, so the
 * only way to click through the three roles was `npm run seed` + `npm run dev`
 * against the LIVE project: ten fake buildings and fifty-eight fake clients in
 * the real database, and the 08:00 run building real visits for them the next
 * morning. Every test of a flow that crosses roles (admin records a payment →
 * courier sees the stop → client sees the visit) paid that price.
 *
 * ⚠️ Never set this by hand. `npm run dev:emu` (see `scripts/emu.mjs`) sets it
 * together with the server-side emulator hosts, the dry SMS mode and a fake SMS
 * key, as one unit. Half of that setup - this browser on the emulator, the API
 * routes on production - is refused by `getAdmin()`.
 *
 * Production builds ignore it whatever it says, by the same rule as
 * `paymentsMode()`: a Vercel production deployment pointed at 127.0.0.1 would
 * simply be a broken site, and there is no reason to allow even that.
 */
const USE_EMULATORS =
  process.env.NEXT_PUBLIC_USE_EMULATORS === "1" &&
  process.env.NEXT_PUBLIC_VERCEL_ENV !== "production";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const app: FirebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const auth: Auth = getAuth(app);
if (USE_EMULATORS) {
  try {
    // Firebase also draws its own "Running in emulator mode" strip at the
    // bottom of the page. Left on deliberately: it is the one visible proof,
    // for a person or an automated tester, that nothing here is production.
    connectAuthEmulator(auth, "http://127.0.0.1:9099");
  } catch {
    // Fast refresh re-ran this module on an instance that is already
    // connected. Nothing to do.
  }
}

/**
 * Firestore with an ON-DISK cache, so the app survives losing signal.
 *
 * 📴 Why this exists: the courier works in stairwells. Without a persistent
 * cache, Firestore keeps everything in memory only, so the moment the page is
 * backgrounded and reloaded on a dead connection there is nothing left to
 * show and nothing to write into. With it, the day's queue is still there and
 * a visit marked done is QUEUED and sent when signal returns, instead of
 * being lost with the tap.
 *
 * ⚠️ It changes what the first frame shows. Snapshots now arrive twice: once
 * from disk (`metadata.fromCache === true`) and again from the server. On a
 * service whose main question is "did they come today?", a cached answer
 * presented as a confirmed one is a lie with a one-second lifespan. Anything
 * showing operational status must therefore surface `fromCache` — see the
 * `fromCache` argument on `subscribeMyPickups` / `subscribeDayPickups`.
 *
 * Multi-tab manager rather than single: an admin with /admin and /staff open
 * side by side is normal, and the single-tab manager makes the second tab
 * fall back to no persistence at all.
 */
function createDb(firebaseApp: FirebaseApp): Firestore {
  // The SDK is explicit that persistence cannot run under Node, and this
  // module is evaluated on the server while client components are rendered.
  if (typeof window === "undefined") return getFirestore(firebaseApp);

  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    // Already initialized (fast refresh re-running this module), or IndexedDB
    // is unavailable (private mode, storage blocked). Neither is worth
    // breaking the app over: the in-memory cache still works, the app simply
    // stops being useful offline.
    return getFirestore(firebaseApp);
  }
}

export const db: Firestore = createDb(app);
if (USE_EMULATORS) {
  try {
    // Before any read or write, which is why it sits directly under the
    // initialisation. The on-disk cache is per ORIGIN, and the emulator app runs
    // on its own port, so it never shares a cache with a production session.
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
  } catch {
    // Already connected (fast refresh).
  }
}
export default app;

/**
 * ⚠️ `storage` was removed on 2026-08-02. Photo proof was killed on 2026-07-30
 * and nothing has touched Storage since; the bucket was verified empty and its
 * rules now deny everything (see `storage.rules`). Keeping `getStorage(app)`
 * only shipped the Storage SDK to every visitor's browser for nothing.
 *
 * `storageBucket` stays in the config above: it is part of the standard Firebase
 * config object and costs nothing.
 */
