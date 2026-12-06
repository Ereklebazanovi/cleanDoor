"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import {
  createProblemReport,
  isReportText,
  REPORT_MAX_CHARS,
  REPORT_MIN_CHARS,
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

const REPORT_STORAGE_PREFIX = "cd.report.";

/** How far back a visit can still be reported, in days. */
const REPORT_WINDOW_DAYS = 7;

/**
 * May the client report this visit? Only a finished one (done or failed), and
 * only from the last week. The button sat on every row of the history, 90+ of
 * them on months-old visits, and a list of identical buttons is a list nobody
 * reads (audit C-06).
 */
export function canReportVisit(
  visit: { status: string; date: string },
  now: Date = new Date(),
): boolean {
  if (visit.status !== "done" && visit.status !== "failed") return false;
  return now.getTime() - new Date(visit.date).getTime() < REPORT_WINDOW_DAYS * 86_400_000;
}

function hasReported(pickupId: string): boolean {
  try {
    return localStorage.getItem(`${REPORT_STORAGE_PREFIX}${pickupId}`) === "1";
  } catch {
    return false;
  }
}

function markReported(pickupId: string): void {
  try {
    localStorage.setItem(`${REPORT_STORAGE_PREFIX}${pickupId}`, "1");
  } catch {
    // Storage may be disabled or full; in-memory state still hides the button.
  }
}

/**
 * "პრობლემის შეტყობინება" on a completed or failed visit: a few words to us,
 * from the place the client read the visit outcome.
 *
 * Gone once sent, and remembered per pickup in `localStorage`: the client
 * cannot read their reports back (only admins can), so the button staying
 * hidden across reloads is the confirmation, together with the toast.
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
  const [sentFor, setSentFor] = useState<string | null>(() =>
    hasReported(pickupId) ? pickupId : null,
  );
  const sent = sentFor === pickupId || hasReported(pickupId);

  if (sent || !firebaseUser) return null;

  async function onSend() {
    if (!firebaseUser || !isReportText(text)) return;
    setSending(true);
    try {
      await createProblemReport({ userId: firebaseUser.uid, pickupId, text });
      markReported(pickupId);
      setSentFor(pickupId);
      setText("");
      toast.success("გაიგზავნა. გადავხედავთ და დაგიკავშირდებით.");
    } catch {
      toast.error("ვერ გაიგზავნა. სცადეთ თავიდან.");
    } finally {
      setSending(false);
    }
  }

  return (
    // The text is cleared after a successful send, not on opening: a send
    // that failed closed the dialog, and reopening it wiped what the client
    // had written (audit C-06).
    <AlertDialog>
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
          placeholder={`მოკლედ აღწერეთ (მინიმუმ ${REPORT_MIN_CHARS} სიმბოლო)`}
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
