"use client";

import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";

/** Header CTA: "შესვლა" for guests, "ჩემი კაბინეტი" for signed-in users. */
export function LandingCTA() {
  const { firebaseUser, loading } = useAuth();

  if (loading) {
    return <div className="h-9 w-24 animate-pulse rounded-md bg-muted" />;
  }

  return firebaseUser ? (
    <Button size="sm" render={<Link href="/dashboard" />}>
      პერსონალური პორტალი
    </Button>
  ) : (
    <div className="flex items-center gap-2">
      <Button variant="ghost" size="sm" render={<Link href="/login" />}>
        შესვლა
      </Button>
      <Button size="sm" render={<Link href="/register" />}>
        რეგისტრაცია
      </Button>
    </div>
  );
}
