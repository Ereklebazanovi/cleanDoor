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
  type User as FirebaseUser,
  type UserCredential,
} from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import { auth, db } from "@/lib/firebase";
import { createBuildingRequestLead } from "@/lib/leads";
import type { User } from "@/types";

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
  phone: string;
  /** Empty when the user's building was not on the list. */
  buildingId: string;
  /** Unit detail (flat, entrance, floor). */
  address: string;
  /**
   * Set instead of `buildingId` when the building is missing from the list:
   * the building/street exactly as the user typed it.
   */
  requestedBuilding?: string;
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

  // Building missing from the list: the account exists with an empty
  // `buildingId` and the typed address goes to the admin as a lead. It is
  // never written to `buildings` from here - see `createBuildingRequestLead`
  // for why that gate matters. The portal shows a pending state until an
  // admin creates the building and links the account.
  const requested = input.requestedBuilding?.trim();
  if (requested) {
    await createBuildingRequestLead({
      userId: cred.user.uid,
      name: input.name,
      email: input.email,
      phone: input.phone,
      address: `${requested} · ${input.address}`,
    });
  }

  // Told LAST, so the message can describe a lead that has already been
  // written, and NOT awaited: see `notifyAdmins`.
  void notifyAdmins(cred.user);
}

/**
 * Ask the server to tell the admins about this registration.
 *
 * 🧑‍💼 Fire and forget, deliberately, and NOT awaited by the caller. The route
 * reads several documents and may hand a message to an SMS gateway for every
 * admin; a client would otherwise sit on a spinner, and then possibly on an
 * error, for a message that was never addressed to them. The account already
 * exists by this point, so there is nothing left for them to wait on.
 *
 * If it fails nothing is lost that matters: the registration stands, and the
 * admin still finds them on the dashboard, which grew the row for exactly this
 * on the same day.
 *
 * Nothing about the person is sent. The route reads their own document, so
 * the message can only ever describe what is actually in the database.
 */
async function notifyAdmins(user: FirebaseUser): Promise<void> {
  try {
    const token = await user.getIdToken();
    await fetch("/api/register/notify", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // swallowed: see the docstring
  }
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
