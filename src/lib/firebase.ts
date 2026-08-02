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
import { getFirestore, type Firestore } from "firebase/firestore";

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
export const db: Firestore = getFirestore(app);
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
