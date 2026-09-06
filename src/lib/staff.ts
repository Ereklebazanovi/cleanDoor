/**
 * Staff provisioning — creating courier/admin accounts directly.
 *
 * Goes through `/api/staff/create` rather than the client Auth SDK: calling
 * `createUserWithEmailAndPassword` in the browser signs the BROWSER into the
 * new account, which would throw the admin doing the hiring out of their own
 * session. The Admin SDK on the server has no such side effect.
 */
import { auth } from "@/lib/firebase";
import type { UserRole } from "@/types";

export interface NewStaffInput {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}

/** Server error codes, in the words an admin filling out this form needs. */
const ERROR_MESSAGE: Record<string, string> = {
  invalid_name: "სახელი მინიმუმ 2 სიმბოლო უნდა იყოს.",
  invalid_email: "ელ. ფოსტის ფორმატი არასწორია.",
  invalid_password: "პაროლი მინიმუმ 6 სიმბოლო უნდა იყოს.",
  invalid_role: "აირჩიეთ როლი.",
  email_taken: "ეს ელ. ფოსტა უკვე რეგისტრირებულია.",
  forbidden: "მხოლოდ ადმინისტრატორს შეუძლია პერსონალის დამატება.",
};

export async function createStaffAccount(input: NewStaffInput): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("არ ხართ ავტორიზებული.");

  const token = await user.getIdToken();
  const res = await fetch("/api/staff/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      (data.error && ERROR_MESSAGE[data.error]) ??
        "ვერ შეიქმნა. სცადეთ თავიდან.",
    );
  }
}
