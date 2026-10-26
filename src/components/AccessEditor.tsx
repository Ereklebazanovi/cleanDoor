"use client";

/**
 * 🔑 Show and change how the assistant gets into one client's entrance. The
 * client uses it on /account, an admin on the client's page; the form is the
 * same `AccessFields` registration uses.
 *
 * A profile without it (registered before 2026-10-26) opens straight into the
 * form: the empty state IS the question, so it should not hide behind a
 * "რედაქტირება" button.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { AccessFields } from "@/components/AccessFields";
import { Button } from "@/components/ui/button";
import {
  accessFromDraft,
  describeAccess,
  draftFromAccess,
  type AccessDraft,
} from "@/lib/access";
import { formatGeorgianDateShort } from "@/lib/date";
import { updateUserAccess } from "@/lib/users";
import type { EntryAccess } from "@/types";

export function AccessEditor({
  uid,
  access,
  idPrefix = "access",
}: {
  uid: string;
  access: EntryAccess | undefined;
  idPrefix?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AccessDraft>(() => draftFromAccess(access));
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);

  const open = editing || !access;

  function start() {
    setDraft(draftFromAccess(access));
    setAttempted(false);
    setEditing(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setAttempted(true);
    const entry = accessFromDraft(draft);
    if (!entry) return; // `AccessFields` is showing the reason.
    setSaving(true);
    try {
      await updateUserAccess(uid, entry);
      // The profile listener (or the admin page's) brings the new value back.
      toast.success("პროფილი განახლდა.");
      setEditing(false);
    } catch {
      toast.error("ვერ შეინახა. სცადეთ თავიდან.");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium break-words">{describeAccess(access)}</p>
          {access?.updatedAt && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              განახლდა {formatGeorgianDateShort(access.updatedAt)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={start}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Pencil className="size-3.5" />
          რედაქტირება
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <AccessFields
        value={draft}
        onChange={setDraft}
        showError={attempted}
        idPrefix={idPrefix}
        disabled={saving}
        hideTitle
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? "ინახება…" : "შენახვა"}
        </Button>
        {access && (
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => setEditing(false)}
          >
            გაუქმება
          </Button>
        )}
      </div>
    </form>
  );
}
