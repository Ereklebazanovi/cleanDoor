"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import {
  PHONE_DIGITS,
  formatPhone,
  phoneErrorMessage,
  toNationalDigits,
} from "@/lib/phone";
import { cn } from "@/lib/utils";

/**
 * The one box anywhere in the app where a subscriber's mobile number is typed.
 *
 * 📞 Every SMS we ever send lands on whatever this field produced, so a digit
 * lost here is not a typo: it is a person who paid and then hears nothing on
 * collection day, and a delivery-rate figure that blames the operator for it.
 * The founders asked (2026-09-07) for the eight-digit and ten-digit number to
 * become impossible rather than unlikely, and this is where that happens.
 *
 * Three guards, each closing a different way of getting it wrong:
 *
 *   1. `+995` is FURNITURE, not content. It sits beside the box and cannot be
 *      typed over or deleted, so a number can never be saved with the country
 *      code doubled, missing, or spelled `00995`.
 *   2. The box holds digits and only digits, at most nine. A tenth keystroke
 *      does nothing at all, and `toNationalDigits` takes the spaces, the `+`
 *      and the country code out of anything pasted from a chat, so paste and
 *      phone autofill both still work.
 *   3. Nine digits are read back grouped, as `+995 599 12 34 56`. That line is
 *      the whole point of the field: the registrar checks the number against
 *      the person in front of them in the same shape they would dial it, and
 *      until it appears a counter says how many digits are still missing.
 *
 * ⚠️ Not styled as a formatted input on purpose. Rewriting the value with
 * spaces WHILE somebody types means moving their caret for them, which on
 * Android drops or duplicates a digit often enough to cause the exact bug this
 * field exists to prevent. The grouping goes under the box, where it can never
 * fight the keyboard.
 *
 * The value it hands back is nine bare digits: `599123456`. That is the shape
 * every real number in production is already stored in, and `normalisePhone`
 * turns it into `995599123456` at the moment of sending. Storing anything else
 * would mean migrating rows and re-testing the money path for no gain.
 */
interface PhoneFieldProps {
  id: string;
  /** Nine national digits at most, never a `+` or a country code. */
  value: string;
  onChange: (digits: string) => void;
  /**
   * Show the complaint even though the field was never blurred. Set when the
   * parent form has been submitted: an untouched empty field must explain
   * itself once somebody presses the button.
   */
  showError?: boolean;
  required?: boolean;
  disabled?: boolean;
  /**
   * Extra classes for the box itself. The landing form draws its fields as a
   * hairline rule with no padding rather than as app chrome, so it has to be
   * able to say so; `pl-14` is kept regardless, because that space belongs to
   * the `+995` and is not decoration.
   */
  className?: string;
  /** Matches `className`: where the prefix sits when the box has no padding. */
  prefixClassName?: string;
}

export function PhoneField({
  id,
  value,
  onChange,
  showError = false,
  required = false,
  disabled = false,
  className,
  prefixClassName,
}: PhoneFieldProps) {
  // Nobody is told their number is incomplete while they are still typing it.
  const [blurred, setBlurred] = useState(false);

  const hintId = useId();
  const problem = phoneErrorMessage(value);
  const complain = (blurred || showError) && problem !== null;
  const complete = problem === null;

  return (
    <>
      <div className="relative">
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 left-0 flex select-none items-center pl-2.5 font-num text-base text-muted-foreground md:text-sm",
            prefixClassName,
          )}
        >
          +995
        </span>
        <Input
          id={id}
          type="tel"
          // `numeric` and not `tel`: the tel keypad carries `*`, `#` and `+`,
          // none of which this box accepts, so offering them only invites a
          // keystroke that silently does nothing.
          inputMode="numeric"
          // The field holds the national number, so the browser must offer the
          // national number. Plain `tel` autofills `+995…`, which still lands
          // correctly through `toNationalDigits` but only by being cleaned up.
          autoComplete="tel-national"
          maxLength={PHONE_DIGITS}
          required={required}
          disabled={disabled}
          value={value}
          aria-invalid={complain || undefined}
          aria-describedby={hintId}
          onChange={(e) => onChange(toNationalDigits(e.target.value))}
          onBlur={() => setBlurred(true)}
          // ⚠️ The caller's classes go FIRST and `pl-14` LAST, which is the
          // opposite of the usual order and is load bearing. The landing form
          // passes `px-0`, and tailwind-merge lets the later class win: with
          // the caller last, the left padding disappears and the typed digits
          // are printed straight on top of the `+995`.
          className={cn(className, "pl-14 font-num tracking-[0.08em] tabular-nums")}
        />
      </div>
      {/* Fixed height: the line changes with every keystroke and must not make
          the fields below it jump while somebody is typing into it. */}
      <p
        id={hintId}
        aria-live="polite"
        className={cn(
          "min-h-4 text-xs",
          complain ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {complain ? (
          problem
        ) : complete ? (
          <span className="font-num tabular-nums">+995 {formatPhone(value)}</span>
        ) : value.length > 0 ? (
          <span className="font-num tabular-nums">
            {value.length}/{PHONE_DIGITS}
          </span>
        ) : null}
      </p>
    </>
  );
}
