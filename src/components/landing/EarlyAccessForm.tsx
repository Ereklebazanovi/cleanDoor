"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { createLead } from "@/lib/leads";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Taller fields on a hairline rule instead of a boxed input: closer to a
// printed form than to app chrome.
const fieldClass =
  "h-11 rounded-none border-0 border-b border-input bg-transparent px-0 text-sm focus-visible:border-foreground focus-visible:ring-0";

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
      setError("გაგზავნა ვერ მოხერხდა. გთხოვთ, სცადოთ ხელახლა.");
    } finally {
      setBusy(false);
    }
  }

  // `text-foreground` isolates the card from any inherited color (the /join
  // section is dark, so without this the labels would render white-on-white).
  if (done) {
    return (
      <div className="border border-border bg-card p-9 text-foreground">
        <CheckCircle2 className="size-7 text-brass" />
        <h3 className="mt-5 font-heading text-2xl tracking-tight">
          თქვენი მოთხოვნა მიღებულია
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          კორპუსის გააქტიურებისთანავე მიიღებთ შეტყობინებას. პირველი 100
          აბონენტი პირველ თვეს ფასდაკლებით ისარგებლებს.
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      className="grid gap-7 border border-border bg-card p-7 text-foreground md:p-9"
    >
      <div className="grid gap-2">
        <Label htmlFor="ea-name" className="text-[0.65rem] font-medium uppercase tracking-[0.2em] text-muted-foreground">სახელი</Label>
        <Input
          id="ea-name"
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={fieldClass}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ea-email" className="text-[0.65rem] font-medium uppercase tracking-[0.2em] text-muted-foreground">ელ. ფოსტა</Label>
        <Input
          id="ea-email"
          type="email"
          required
          maxLength={200}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={fieldClass}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ea-phone" className="text-[0.65rem] font-medium uppercase tracking-[0.2em] text-muted-foreground">საკონტაქტო ნომერი</Label>
        <Input
          id="ea-phone"
          type="tel"
          required
          maxLength={30}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className={fieldClass}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ea-address" className="text-[0.65rem] font-medium uppercase tracking-[0.2em] text-muted-foreground">კორპუსის მისამართი</Label>
        <Input
          id="ea-address"
          placeholder="მაგ. ჭავჭავაძის 37, კორპ. A"
          required
          maxLength={300}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className={fieldClass}
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button
        type="submit"
        disabled={busy}
        className="mt-1 h-12 w-full rounded-none text-[0.8rem] font-medium uppercase tracking-[0.16em]"
      >
        {busy ? "მუშავდება…" : "მოლოდინის სიაში შეერთება"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        პირველი 100 რეგისტრირებული აბონენტი ისარგებლებს ფასდაკლებით პირველ თვეს.
      </p>
    </form>
  );
}
