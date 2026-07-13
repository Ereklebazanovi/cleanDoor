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
      unsubscribeProfile = onSnapshot(
        doc(db, "users", fbUser.uid),
        (snapshot) => {
          setProfile(
            snapshot.exists()
              ? { uid: fbUser.uid, ...(snapshot.data() as User) }
              : null,
          );
          setLoading(false);
        },
        () => {
          setProfile(null);
          setLoading(false);
        },
      );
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
