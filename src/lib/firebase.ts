/**
 * Firebase client SDK — single shared instance.
 *
 * Uses the modular ("tree-shakeable") SDK. Guarded with `getApps()` so Next.js
 * fast-refresh / repeated imports never re-initialize the app.
 *
 * Config comes from `NEXT_PUBLIC_FIREBASE_*` env vars (see `.env.example`).
 */
import { initializeApp, getApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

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
