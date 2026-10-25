"use client";

/**
 * Role-based auth context.
 *
 * Wraps Firebase Auth session state together with the `users/{uid}` Firestore
 * profile (which carries `role`). Consume it anywhere via `useAuth()`.
 */
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  onAuthStateChanged,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import type { User } from "@/types";

/** Firestore `users/{uid}` document plus its id. */
export type Profile = User & { uid: string };

interface AuthContextValue {
  /** Firebase Auth user (session), or null when signed out. */
  firebaseUser: FirebaseUser | null;
  /** `users/{uid}` profile with role, or null. */
  profile: Profile | null;
  /** Convenience accessor for the current role. */
  role: User["role"] | null;
  /** True until the initial auth state has resolved. */
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Live subscription to the current user's profile doc. Using onSnapshot
    // (not a one-shot getDoc) means the profile appears as soon as it's written
    // — e.g. right after registration — with no race or stale-null state.
    let unsubscribeProfile: () => void = () => {};

    const unsubscribeAuth = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      unsubscribeProfile();

      if (!fbUser) {
        setProfile(null);
        setLoading(false);
        return;
      }

      setLoading(true);

      /**
       * 🔑 A read that FAILED is not a profile that is missing.
       *
       * This used to set `profile` to null on any error, and /dashboard turns
       * a null profile into "თქვენი პროფილი ვერ მოიძებნა. მიმართეთ
       * ადმინისტრატორს." after four seconds. The user hit exactly that on
       * 2026-10-25 right after resetting a password: a reset revokes every
       * session the account had, the browser still held yesterday's, and the
       * refused read was reported as a deleted account.
       *
       * So a failed read refreshes the session once and listens again. If the
       * session cannot be refreshed (revoked by a password change, or the
       * account is gone) the user is signed out and lands on the login page,
       * which is the truth. Only a second failure falls through to "no
       * profile".
       */
      let retried = false;
      const listen = () => {
        unsubscribeProfile = onSnapshot(
          doc(db, "users", fbUser.uid),
          { includeMetadataChanges: true },
          (snapshot) => {
            // "Not in the local cache" is not "not on the server". Wait for
            // the server before calling a profile missing; an existing one
            // read from cache is fine to show at once.
            if (!snapshot.exists() && snapshot.metadata.fromCache) return;
            setProfile(
              snapshot.exists()
                ? { uid: fbUser.uid, ...(snapshot.data() as User) }
                : null,
            );
            setLoading(false);
          },
          async () => {
            if (!retried) {
              retried = true;
              try {
                await fbUser.getIdToken(true);
                listen();
              } catch {
                await firebaseSignOut(auth);
              }
              return;
            }
            setProfile(null);
            setLoading(false);
          },
        );
      };
      listen();
    });

    return () => {
      unsubscribeProfile();
      unsubscribeAuth();
    };
  }, []);

  const signOut = () => firebaseSignOut(auth);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        role: profile?.role ?? null,
        loading,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/** Access the auth context. Must be used inside <AuthProvider>. */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an <AuthProvider>");
  }
  return context;
}
