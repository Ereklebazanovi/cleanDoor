"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import {
  createProblemReport,
  isReportText,
  REPORT_MAX_CHARS,
} from "@/lib/problemReports";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/**
 * "პრობლემის შეტყობინება" on a failed visit: a few words to us, from the place
 * the client read that it failed.
 *
 * Gone once sent, for as long as this screen stays open: the client cannot
 * read their reports back (only admins can), so the button disappearing is
 * the confirmation, together with the toast.
 */
export function ReportProblem({
  pickupId,
  className,
}: {
  pickupId: string;
  className?: string;
}) {
  const { firebaseUser } = useAuth();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  if (sent || !firebaseUser) return null;

  async function onSend() {
    if (!firebaseUser || !isReportText(text)) return;
    setSending(true);
    try {
      await createProblemReport({ userId: firebaseUser.uid, pickupId, text });
      setSent(true);
      toast.success("გაიგზავნა. გადავხედავთ და დაგიკავშირდებით.");
    } catch {
      toast.error("ვერ გაიგზავნა. სცადეთ თავიდან.");
    } finally {
      setSending(false);
    }
  }

  return (
    <AlertDialog
      onOpenChange={(open) => {
        if (open) setText("");
      }}
    >
      <AlertDialogTrigger
        render={
          <Button variant="outline" size="sm" className={className} disabled={sending}>
            {sending ? "…" : "პრობლემის შეტყობინება"}
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>პრობლემის შეტყობინება</AlertDialogTitle>
          <AlertDialogDescription>
            აღწერეთ, რა მოხდა. გადავხედავთ და დაგიკავშირდებით.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={REPORT_MAX_CHARS}
          rows={4}
          required
          className="w-full resize-y rounded-md border bg-background px-3 py-2 text-base outline-none md:text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <AlertDialogFooter>
          <AlertDialogCancel>გაუქმება</AlertDialogCancel>
          <AlertDialogAction disabled={!isReportText(text)} onClick={onSend}>
            გაგზავნა
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
