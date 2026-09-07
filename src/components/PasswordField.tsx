"use client";

import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";

/**
 * A password box with an eye, used on both auth screens.
 *
 * 🙈 Typing a password blind on a phone keyboard is the single most common way
 * somebody fails to get into an account they own: the characters are hidden,
 * the Georgian layout is a tap away from the Latin one, and the only feedback
 * is a refusal after the fact. The eye turns that into something a person can
 * check before pressing the button, which is why every bank and every store
 * has one. The founders asked for it on 2026-09-07 for exactly that reason.
 *
 * 🔒 The value is never revealed by default, and revealing it is a deliberate
 * act by the person holding the phone. Nothing about the toggle is remembered
 * between fields or between visits: a screen that opens with the password
 * already legible is a password read over a shoulder in a stairwell.
 */
interface PasswordFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /**
   * `current-password` on sign-in, `new-password` on registration. Not
   * optional: guessing it is how a password manager ends up filling the
   * confirmation box with the old password.
   */
  autoComplete: "current-password" | "new-password";
  required?: boolean;
  minLength?: number;
  /** What is wrong with this field, or `null`. Shown once it has been left. */
  error?: string | null;
  /** Show `error` even though the field has not been blurred yet. */
  showError?: boolean;
}

export function PasswordField({
  id,
  value,
  onChange,
  autoComplete,
  required = false,
  minLength,
  error = null,
  showError = false,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  // Nobody is told the two passwords differ while they are still typing the
  // second one.
  const [blurred, setBlurred] = useState(false);

  const hintId = useId();
  const complain = (blurred || showError) && error !== null;

  return (
    <>
      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          value={value}
          aria-invalid={complain || undefined}
          aria-describedby={complain ? hintId : undefined}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setBlurred(true)}
          // `::-ms-reveal` is Edge's own eye, which would sit beside ours and
          // do the same job with none of the state above knowing about it.
          className="pr-9 [&::-ms-reveal]:hidden"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          // Kept in the tab order rather than hidden from it: somebody working
          // through the form on a keyboard has the same reason to check what
          // they typed as somebody with a thumb on the screen.
          aria-label={visible ? "პაროლის დამალვა" : "პაროლის ჩვენება"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex items-center rounded-r-lg px-2.5 text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {visible ? (
            <EyeOff className="size-4" aria-hidden />
          ) : (
            <Eye className="size-4" aria-hidden />
          )}
        </button>
      </div>
      {complain && (
        <p id={hintId} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
