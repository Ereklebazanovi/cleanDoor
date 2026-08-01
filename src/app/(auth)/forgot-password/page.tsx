"use client";

import { useState } from "react";
import Link from "next/link";
import { FirebaseError } from "firebase/app";
import { ArrowLeft, MailCheck } from "lucide-react";
import { resetPassword } from "@/lib/auth";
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
      await resetPassword(email);
      // Success regardless of whether the address exists (enumeration guard).
      setSent(true);
    } catch (err) {
      // Only hard input errors are worth surfacing. Everything else (including
      // "user not found") resolves to the same reassuring confirmation.
      if (err instanceof FirebaseError && err.code === "auth/invalid-email") {
        setError("ელ. ფოსტის ფორმატი არასწორია.");
      } else if (
        err instanceof FirebaseError &&
        err.code === "auth/too-many-requests"
      ) {
        setError("ბევრი მცდელობა იყო. სცადეთ ცოტა ხანში.");
      } else {
        setSent(true);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (sent) {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="mb-2 grid size-11 place-items-center rounded-full bg-primary/15">
            <MailCheck className="size-5 text-foreground" />
          </div>
          <CardTitle className="font-heading text-2xl tracking-tight">
            შეამოწმეთ ფოსტა
          </CardTitle>
          <CardDescription>
            თუ ელექტრონული ფოსტა <span className="font-medium text-foreground">{email}</span>
            რეგისტრირებულია სისტემაში, პაროლის აღდგენის ბმულს რამდენიმე წუთში მიიღებთ. გთხოვთ, შეამოწმოთ &apos;სპამის&apos;
            საქაღალდეც.
          </CardDescription>
        </CardHeader>
        <CardFooter className="mt-4 flex-col gap-3">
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
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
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
          <Link
            href="/login"
            className="flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-3.5" />
            შესვლაზე დაბრუნება
          </Link>
        </CardFooter>
      </form>
    </Card>
  );
}
