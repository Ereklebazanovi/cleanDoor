"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { createLead } from "@/lib/leads";
import { parsePhone } from "@/lib/phone";
import { PhoneField } from "@/components/PhoneField";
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
  /** Set once the button has been pressed, so the number can explain itself. */
  const [attempted, setAttempted] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAttempted(true);

    // 📞 A lead is never sent an SMS, but somebody eventually PHONES it, and a
    // number that cannot be dialled is a neighbour who asked for the service
    // and was never called back. Same gate as registration, same reason.
    if (!parsePhone(phone).ok) {
      document.getElementById("ea-phone")?.focus();
      return;
    }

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

  // `text-foreground` isolates the card from any inherited color. /join is no
  // longer a dark section, so this is now belt and braces rather than load
  // bearing; it stays because the form is also rendered on dark grounds.
  if (done) {
    return (
      <div className="border border-border bg-card p-8 text-foreground md:p-10">
        {/* Ink, not brass. The accent is reserved for live status and this is
            a completed action. */}
        <CheckCircle2 className="size-7 text-foreground" />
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
        <Label htmlFor="ea-name" className="font-plate text-[0.62rem] tracking-[0.22em] text-muted-foreground">სახელი</Label>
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
        <Label htmlFor="ea-email" className="font-plate text-[0.62rem] tracking-[0.22em] text-muted-foreground">ელ. ფოსტა</Label>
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
        <Label htmlFor="ea-phone" className="font-plate text-[0.62rem] tracking-[0.22em] text-muted-foreground">საკონტაქტო ნომერი</Label>
        <PhoneField
          id="ea-phone"
          required
          value={phone}
          onChange={setPhone}
          showError={attempted}
          className={fieldClass}
          // The box has no left padding on this form, so the `+995` sits
          // flush with the rule under it rather than indented into nothing.
          prefixClassName="pl-0"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ea-address" className="font-plate text-[0.62rem] tracking-[0.22em] text-muted-foreground">კორპუსის მისამართი</Label>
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
        className="mt-1 h-12 w-full font-plate text-[0.7rem] tracking-[0.2em]"
      >
        {busy ? "მუშავდება…" : "მოლოდინის სიაში შეერთება"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        პირველი 100 რეგისტრირებული აბონენტი ისარგებლებს ფასდაკლებით პირველ თვეს.
      </p>
    </form>
  );
}
