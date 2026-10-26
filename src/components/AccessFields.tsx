"use client";

/**
 * 🔑 "სადარბაზოში შესვლა": the same four choices and two fields at
 * registration, on the client's profile and on the admin's client page, so a
 * client never meets two versions of the question. Controlled; the caller
 * owns the draft and decides when to save. Wording lives in `@/lib/access`.
 */
import { DoorOpen, KeyRound, Nfc, ShieldCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ACCESS_CODE_MAX,
  ACCESS_COPY,
  ACCESS_NOTE_MAX,
  ENTRY_METHODS,
  type AccessDraft,
} from "@/lib/access";
import { cn } from "@/lib/utils";
import type { EntryMethod } from "@/types";

const ICON: Record<EntryMethod, LucideIcon> = {
  code: KeyRound,
  chip: Nfc,
  guard: ShieldCheck,
  open: DoorOpen,
};

export function AccessFields({
  value,
  onChange,
  showError = false,
  idPrefix = "access",
  disabled = false,
  hideTitle = false,
}: {
  value: AccessDraft;
  onChange: (next: AccessDraft) => void;
  /** Set once the form has been submitted, so an empty choice can explain itself. */
  showError?: boolean;
  /** Distinct ids when two of these could share a page. */
  idPrefix?: string;
  disabled?: boolean;
  /** Inside a section that already carries the title; kept for screen readers. */
  hideTitle?: boolean;
}) {
  const missingMethod = showError && !value.method;
  const missingCode = showError && value.method === "code" && !value.code.trim();

  return (
    <fieldset className="grid gap-3" disabled={disabled}>
      <div className="grid gap-1">
        <legend className={hideTitle ? "sr-only" : "text-sm font-medium"}>
          {ACCESS_COPY.title}
        </legend>
        <p className="text-xs text-muted-foreground">{ACCESS_COPY.hint}</p>
      </div>

      {/* Four big targets, two by two: one tap on a phone, and the choice is
          visible at a glance instead of hiding in a dropdown. */}
      <div
        role="radiogroup"
        aria-label={ACCESS_COPY.title}
        aria-invalid={missingMethod || undefined}
        className="grid grid-cols-2 gap-2"
      >
        {ENTRY_METHODS.map((method) => {
          const Icon = ICON[method];
          const selected = value.method === method;
          return (
            <button
              key={method}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange({ ...value, method })}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors",
                selected
                  ? "border-foreground bg-foreground text-background"
                  : "bg-background hover:bg-muted",
                missingMethod && "border-destructive",
              )}
            >
              <Icon className="size-4 shrink-0" />
              <span className="min-w-0">{ACCESS_COPY.methods[method]}</span>
            </button>
          );
        })}
      </div>
      {missingMethod && (
        <p className="text-xs text-destructive">{ACCESS_COPY.errors.method}</p>
      )}

      {value.method === "code" && (
        <div className="grid gap-2">
          <Label htmlFor={`${idPrefix}-code`}>{ACCESS_COPY.codeLabel}</Label>
          <Input
            id={`${idPrefix}-code`}
            value={value.code}
            maxLength={ACCESS_CODE_MAX}
            autoComplete="off"
            placeholder={ACCESS_COPY.codePlaceholder}
            aria-invalid={missingCode || undefined}
            onChange={(e) => onChange({ ...value, code: e.target.value })}
          />
          {missingCode && (
            <p className="text-xs text-destructive">{ACCESS_COPY.errors.code}</p>
          )}
          <p className="text-xs text-muted-foreground">{ACCESS_COPY.privacy}</p>
        </div>
      )}

      {value.method === "chip" && (
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          {ACCESS_COPY.chipHint}
        </p>
      )}

      {value.method && (
        <div className="grid gap-2">
          <Label htmlFor={`${idPrefix}-note`}>{ACCESS_COPY.noteLabel}</Label>
          <Input
            id={`${idPrefix}-note`}
            value={value.note}
            maxLength={ACCESS_NOTE_MAX}
            autoComplete="off"
            placeholder={ACCESS_COPY.notePlaceholder}
            onChange={(e) => onChange({ ...value, note: e.target.value })}
          />
        </div>
      )}
    </fieldset>
  );
}
