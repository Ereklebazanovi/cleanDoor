"use client";

import { useState } from "react";
import Link from "next/link";
import { FirebaseError } from "firebase/app";
import { requestPasswordReset, resetPassword } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * "Send me a reset link".
 *
 * ✉️ Since 2026-10-25 the email is ours (`/api/auth/password-reset`, sent
 * through Resend, leading to /reset-password). Where this deployment cannot
 * send, the route says so and this page falls back to Firebase's own email
 * exactly as it worked before, so a missing key never costs anyone their
 * account. Laid out like /login, its neighbour: same card, same footer.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const outcome = await requestPasswordReset(email);
      if (outcome === "invalid_email") {
        setError("ელ. ფოსტის ფორმატი არასწორია.");
        return;
      }
      if (outcome === "fallback") await resetPassword(email);
      // Success regardless of whether the address exists (enumeration guard):
      // the route answers every real address the same way.
      setSent(true);
    } catch (err) {
      const code = err instanceof FirebaseError ? err.code : null;
      if (code === "auth/user-not-found") {
        // The enumeration guard, and the ONLY failure that is dressed up as
        // success: whether an address has an account is not something this
        // page may reveal to whoever typed it.
        setSent(true);
      } else if (code === "auth/invalid-email") {
        setError("ელ. ფოსტის ფორმატი არასწორია.");
      } else if (code === "auth/too-many-requests") {
        setError("ბევრი მცდელობა იყო. სცადეთ ცოტა ხანში.");
      } else {
        // 📶 Anything else means the request never did its job: no signal,
        // a blocked network, the service down. This used to show the same
        // "check your inbox" as a real send, so somebody in a lift with no
        // signal was told a link was on its way and waited for an email that
        // nobody had asked to send. Found by the Codex review of 2026-10-22
        // (F-06). Saying so costs the enumeration guard nothing: it reveals a
        // failed request, not whether an account exists.
        setError("მოთხოვნა ვერ გაიგზავნა. შეამოწმეთ ინტერნეტი და სცადეთ თავიდან.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (sent) {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="font-heading text-2xl tracking-tight">
            შეამოწმეთ ფოსტა
          </CardTitle>
          <CardDescription>
            თუ ელექტრონული ფოსტა{" "}
            <span className="font-medium text-foreground">{email}</span>{" "}
            რეგისტრირებულია სისტემაში, პაროლის აღდგენის ბმულს რამდენიმე წუთში
            მიიღებთ. გთხოვთ, შეამოწმოთ &apos;სპამის&apos; საქაღალდეც.
          </CardDescription>
        </CardHeader>
        <CardFooter className="mt-6 flex-col gap-3">
          {/* `nativeButton={false}` because `render` makes this an <a>. Base UI
              logs an error otherwise: it assumes a native <button> and warns
              that the element loses button semantics for forms and assistive
              tech. */}
          <Button
            className="w-full"
            nativeButton={false}
            render={<Link href="/login" />}
          >
            დაბრუნება შესვლაზე
          </Button>
          <button
            type="button"
            onClick={() => {
              setSent(false);
              setError(null);
            }}
            className="text-sm font-medium text-foreground underline"
          >
            სხვა მისამართის მითითება
          </button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="font-heading text-2xl tracking-tight">
          პაროლის აღდგენა
        </CardTitle>
        <CardDescription>
          მიუთითეთ თქვენი ელექტრონული ფოსტა. პაროლის აღდგენის ბმულს ავტომატურად გამოგიგზავნით.
        </CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="email">ელ. ფოსტა</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </CardContent>
        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? "იგზავნება…" : "ბმულის გაგზავნა"}
          </Button>
          <Link href="/login" className="text-sm font-medium text-foreground underline">
            შესვლაზე დაბრუნება
          </Link>
        </CardFooter>
      </form>
    </Card>
  );
}
