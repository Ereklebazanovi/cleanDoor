"use client";

import { useState } from "react";
import { createLead } from "@/lib/leads";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function EarlyAccessForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createLead({ name, email, phone, address });
      setDone(true);
    } catch {
      setError("გაგზავნა ვერ მოხერხდა. სცადეთ თავიდან.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-xl border bg-card p-6 text-center shadow-sm">
        <div className="text-3xl">🎉</div>
        <h3 className="mt-2 text-lg font-semibold">თქვენ სიაში ხართ!</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          გაშვებისთანავე მოგწერთ. პირველი 100 მომხმარებელი პირველ თვეს
          ფასდაკლებით მიიღებს.
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      className="grid gap-4 rounded-xl border bg-card p-6 shadow-sm"
    >
      <div className="grid gap-2">
        <Label htmlFor="ea-name">სახელი</Label>
        <Input
          id="ea-name"
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ea-email">ელ. ფოსტა</Label>
        <Input
          id="ea-email"
          type="email"
          required
          maxLength={200}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ea-phone">ტელეფონი</Label>
        <Input
          id="ea-phone"
          type="tel"
          required
          maxLength={30}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ea-address">კორპუსის მისამართი</Label>
        <Input
          id="ea-address"
          placeholder="მაგ. ჭავჭავაძის 37, კორპ. A"
          required
          maxLength={300}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "იგზავნება…" : "ადრეული წვდომის მიღება"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        პირველი 100 დარეგისტრირებული მიიღებს ფასდაკლებას პირველ თვეზე.
      </p>
    </form>
  );
}
