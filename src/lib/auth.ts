/**
 * Auth helpers — email/password sign-in and registration.
 *
 * Registration is a two-step atomic-ish flow: create the Firebase Auth user,
 * then write the `users/{uid}` profile (role is always 'user' here — couriers
 * and admins are provisioned out of band).
 */
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  type UserCredential,
} from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import { auth, db } from "@/lib/firebase";
import type { User } from "@/types";

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
  phone: string;
  buildingId: string;
  /** Unit detail (flat, entrance, floor). */
  address: string;
}

export async function registerWithProfile(input: RegisterInput): Promise<void> {
  const cred = await createUserWithEmailAndPassword(
    auth,
    input.email,
    input.password,
  );

  // Self-registration always creates a plain user. Couriers/admins are
  // provisioned by an existing admin (Firestore rules enforce this).
  const profile: User = {
    role: "user",
    name: input.name,
    phone: input.phone,
    email: input.email.trim().toLowerCase(),
    buildingId: input.buildingId,
    address: input.address,
  };

  await setDoc(doc(db, "users", cred.user.uid), profile);
}

export function login(
  email: string,
  password: string,
): Promise<UserCredential> {
  return signInWithEmailAndPassword(auth, email, password);
}

/**
 * Send a password-reset email. We normalise the address the same way we store
 * it on registration so casing never causes a silent miss.
 *
 * Note: the caller should show a generic "check your inbox" message regardless
 * of outcome (email-enumeration protection) — only surface hard input errors
 * like a malformed address or rate-limiting.
 */
export function resetPassword(email: string): Promise<void> {
  return sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

/** Map common Firebase auth error codes to Georgian user-facing messages. */
export function authErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case "auth/email-already-in-use":
        return "ეს ელ. ფოსტა უკვე რეგისტრირებულია.";
      case "auth/invalid-email":
        return "ელ. ფოსტის ფორმატი არასწორია.";
      case "auth/weak-password":
        return "პაროლი ძალიან სუსტია (მინ. 6 სიმბოლო).";
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
        return "ელ. ფოსტა ან პაროლი არასწორია.";
      case "auth/too-many-requests":
        return "ბევრი მცდელობა იყო. სცადეთ ცოტა ხანში.";
      default:
        return "დაფიქსირდა შეცდომა. სცადეთ თავიდან.";
    }
  }
  return "დაფიქსირდა შეცდომა. სცადეთ თავიდან.";
}
