"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGate } from "@/components/AuthGate";
import { SignOutButton } from "@/components/SignOutButton";
import { useAuth } from "@/context/AuthContext";
import type { UserRole } from "@/types";

/** Where each role lands after auth. */
const HOME_BY_ROLE: Record<UserRole, string> = {
  user: "/portal",
  courier: "/staff",
  admin: "/admin",
};

export default function Home() {
  return (
    <AuthGate>
      <RoleRedirect />
    </AuthGate>
  );
}

function RoleRedirect() {
  const { profile } = useAuth();
  const router = useRouter();
  const [showDeadEnd, setShowDeadEnd] = useState(false);

  const target = profile ? HOME_BY_ROLE[profile.role] : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  // A missing profile can be transient right after signup, so wait briefly
  // before surfacing it as a dead end.
  useEffect(() => {
    if (profile !== null) return;
    const timer = setTimeout(() => setShowDeadEnd(true), 4000);
    return () => clearTimeout(timer);
  }, [profile]);

  if (profile === null && showDeadEnd) {
    return (
      <Centered>
        <p className="text-sm text-muted-foreground">
          თქვენი პროფილი ვერ მოიძებნა. მიმართეთ ადმინისტრატორს.
        </p>
        <SignOutButton />
      </Centered>
    );
  }

  if (profile && !target) {
    return (
      <Centered>
        <p className="text-sm text-muted-foreground">
          უცნობი როლი: {profile.role}. მიმართეთ ადმინისტრატორს.
        </p>
        <SignOutButton />
      </Centered>
    );
  }

  return (
    <div className="grid min-h-full flex-1 place-items-center p-8 text-muted-foreground">
      გადამისამართება…
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      {children}
    </main>
  );
}
