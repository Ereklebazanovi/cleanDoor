"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  authErrorMessage,
  checkResetCode,
  isDeadResetCode,
  setNewPassword,
} from "@/lib/auth";
import { PasswordField } from "@/components/PasswordField";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * 🔑 Where the reset email leads: choose a new password.
 *
 * The one-time code (`oobCode`) is Firebase's, minted by
 * `/api/auth/password-reset`; this page only checks it and spends it, both
 * through the client SDK. Firebase's hosted page did the same in English on
 * a firebaseapp.com address; this is the same act on our own domain.
 *
 * The password rules are registration's, with the same words: at least six
 * characters (Firebase enforces it; `authErrorMessage` says so) and typed
 * twice.
 *
 * In a Suspense boundary because the code arrives in the query string, and a
 * page that reads `useSearchParams` cannot otherwise be prerendered.
 */
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<Checking />}>
      <ResetPassword />
    </Suspense>
  );
}

function Checking() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="font-heading text-2xl tracking-tight">ახალი პაროლი</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </CardContent>
    </Card>
  );
}

function ResetPassword() {
  const oobCode = useSearchParams().get("oobCode") ?? "";

  /** No code at all is a dead link from the start; anything else is checked. */
  const [stage, setStage] = useState<"checking" | "form" | "dead" | "done">(
    oobCode ? "checking" : "dead",
  );
  /** Whose password this is, as Firebase read it off the code. */
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordAgain, setPasswordAgain] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Checked BEFORE the form is shown: nobody types a new password twice only
  // to be told the link died an hour ago.
  useEffect(() => {
    if (!oobCode) return;
    let active = true;
    checkResetCode(oobCode).then(
      (address) => {
        if (!active) return;
        setEmail(address);
        setStage("form");
      },
      () => active && setStage("dead"),
    );
    return () => {
      active = false;
    };
  }, [oobCode]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAttempted(true);
    setError(null);
    if (password !== passwordAgain) {
      document.getElementById("password-again")?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await setNewPassword(oobCode, password);
      setStage("done");
    } catch (err) {
      // Spent between the check and the press (a second tab, a slow hand):
      // the same honest answer as a link that was dead on arrival.
      if (isDeadResetCode(err)) setStage("dead");
      else setError(authErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (stage === "checking") return <Checking />;

  if (stage === "dead" || stage === "done") {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="font-heading text-2xl tracking-tight">ახალი პაროლი</CardTitle>
          <CardDescription>
            {stage === "done"
              ? "პაროლი შეიცვალა. შეგიძლიათ შეხვიდეთ."
              : "ბმულს ვადა გაუვიდა ან უკვე გამოყენებულია. მოითხოვეთ ახალი."}
          </CardDescription>
        </CardHeader>
        <CardFooter className="mt-6 flex-col gap-3">
          {stage === "done" ? (
            <Button className="w-full" nativeButton={false} render={<Link href="/login" />}>
              შესვლა
            </Button>
          ) : (
            <>
              <Button
                className="w-full"
                nativeButton={false}
                render={<Link href="/forgot-password" />}
              >
                დაგავიწყდათ პაროლი?
              </Button>
              <Link href="/login" className="text-sm font-medium text-foreground underline">
                შესვლა
              </Link>
            </>
          )}
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="font-heading text-2xl tracking-tight">ახალი პაროლი</CardTitle>
        {/* Which account this is for, as Firebase read it off the code. */}
        {email && <CardDescription>{email}</CardDescription>}
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="password">ახალი პაროლი</Label>
            <PasswordField
              id="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={password}
              onChange={setPassword}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password-again">გაიმეორეთ პაროლი</Label>
            <PasswordField
              id="password-again"
              autoComplete="new-password"
              required
              value={passwordAgain}
              onChange={setPasswordAgain}
              error={
                passwordAgain && passwordAgain !== password
                  ? "პაროლები არ ემთხვევა."
                  : null
              }
              showError={attempted}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </CardContent>
        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? "მუშავდება…" : "პაროლის შენახვა"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
