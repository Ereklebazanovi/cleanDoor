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
      თქვენი კაბინეტი
    </Button>
  ) : (
    <div className="flex items-center gap-1 sm:gap-2">
      <Button
        variant="ghost"
        size="sm"
        className="hidden sm:inline-flex"
        render={<Link href="/login" />}
      >
        შესვლა
      </Button>
      {/* Ink, matching the hero's primary. Still one primary action colour on
          the page; the accent is simply no longer it. */}
      <Button size="sm" render={<Link href="/register" />}>
        რეგისტრაცია
      </Button>
    </div>
  );
}
