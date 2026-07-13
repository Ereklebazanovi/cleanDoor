"use client";

/**
 * Client-side route guard for protected pages.
 *
 * While auth is resolving it shows a loader; once resolved, unauthenticated
 * users are redirected to /login. Optionally restrict to specific roles.
 */
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import type { UserRole } from "@/types";

export function AuthGate({
  children,
  allow,
}: {
  children: ReactNode;
  /** If set, only these roles may view; others are sent home. */
  allow?: UserRole[];
}) {
  const { firebaseUser, profile, loading } = useAuth();
  const router = useRouter();

  const roleAllowed = !allow || (profile ? allow.includes(profile.role) : false);

  useEffect(() => {
    if (loading) return;
    if (!firebaseUser) {
      router.replace("/login");
    } else if (allow && profile && !allow.includes(profile.role)) {
      router.replace("/dashboard");
    }
  }, [loading, firebaseUser, profile, allow, router]);

  if (loading || !firebaseUser || !roleAllowed) {
    return (
      <div className="grid min-h-full place-items-center p-8 text-muted-foreground">
        იტვირთება…
      </div>
    );
  }

  return <>{children}</>;
}
