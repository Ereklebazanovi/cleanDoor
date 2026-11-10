"use client";

import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";

/** Header CTA: "შესვლა" for guests, "ჩემი კაბინეტი" for signed-in users. */
export function LandingCTA() {
  const { firebaseUser, loading } = useAuth();

  if (loading) {
    // Shaped like what it is standing in for. It used to be a 36x96 grey
    // rounded rectangle next to a 28px pill, so the header visibly changed
    // shape once auth resolved, and on the near-white ground `bg-muted` read
    // as a hole in the nav rather than as loading.
    return (
      <div className="flex items-center gap-1 sm:gap-2">
        <div className="h-7 w-12 animate-pulse rounded-md bg-foreground/5 sm:w-16" />
        <div className="h-7 w-20 animate-pulse rounded-md bg-foreground/10 sm:w-24" />
      </div>
    );
  }

  // `nativeButton={false}` on every one of these. `render` swaps the element
  // for a Next <Link>, i.e. an <a>, and without the flag Base UI logs an error
  // on each: it expects a native <button> and warns that the substitution
  // strips button semantics for forms and assistive tech. These were the two
  // errors the dev overlay was reporting on the landing page.
  return firebaseUser ? (
    <Button size="sm" nativeButton={false} render={<Link href="/dashboard" />}>
      თქვენი კაბინეტი
    </Button>
  ) : (
    <div className="flex items-center gap-1 sm:gap-2">
      <Button
        variant="ghost"
        size="sm"
        className="px-1.5 text-xs sm:px-2.5 sm:text-[0.8rem]"
        nativeButton={false}
        render={<Link href="/login" />}
      >
        შესვლა
      </Button>
      {/* Ink, matching the hero's primary. Still one primary action colour on
          the page; the accent is simply no longer it. */}
      <Button
        size="sm"
        className="px-2 text-xs sm:px-2.5 sm:text-[0.8rem]"
        nativeButton={false}
        render={<Link href="/register" />}
      >
        რეგისტრაცია
      </Button>
    </div>
  );
}
