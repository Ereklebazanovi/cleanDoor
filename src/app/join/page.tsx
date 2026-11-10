import { redirect } from "next/navigation";

// Kept so old `/join` links land on the real registration instead of a lead-only form.
export default function JoinPage() {
  redirect("/register");
}
