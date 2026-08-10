"use client";

import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
// ////
export function SignOutButton() {
  const { signOut } = useAuth();
  return (
    <Button variant="outline" size="sm" onClick={() => signOut()}>
      გასვლა
    </Button>
  );
}
