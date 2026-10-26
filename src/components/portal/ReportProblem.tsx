"use client";

import { useState } from "react";
import { toast } from "sonner";
import { MessageSquareWarning } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { createProblemReport } from "@/lib/problemReports";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/**
 * 🗣 "შეგვატყობინეთ" — a client tells the team what went wrong on a failed
 * visit, from the failed card itself or from its row in the history list.
 *
 * The failed-visit card has always ended with "შეკითხვების შემთხვევაში,
 * დაგვიკავშირდით", with nothing to press. This is that sentence made into a
 * button: one text box, sent straight to the admin's "მოთხოვნები" tab.
 */
export function ReportProblem({
  pickupId,
  className,
}: {
  pickupId: string;
  className?: string;
}) {
  const { firebaseUser, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  if (!firebaseUser || !profile) return null;

  if (sent) {
    return (
      <span className="text-xs text-muted-foreground">
        შეტყობინება გაგზავნილია
      </span>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !profile) return;
    const trimmed = message.trim();
    if (!trimmed) return;

    setSending(true);
    try {
      await createProblemReport({
        userId: firebaseUser.uid,
        pickupId,
        buildingId: profile.buildingId ?? "",
        addressSnapshot: profile.address ?? "",
        message: trimmed,
      });
      setSent(true);
      setOpen(false);
      setMessage("");
      toast.success("შეტყობინება მიღებულია. მალე დაგიკავშირდებით.");
    } catch {
      toast.error("ვერ გაიგზავნა. სცადეთ თავიდან.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className={className}>
            <MessageSquareWarning className="size-3.5" />
            პრობლემის შეტყობინება
          </Button>
        }
      />
      <DialogContent>
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>პრობლემის შეტყობინება</DialogTitle>
            <DialogDescription>
              მოგვწერეთ რა მოხდა. ადმინისტრატორი ნახავს შეტყობინებას და
              დაგიკავშირდებათ.
            </DialogDescription>
          </DialogHeader>
          <textarea
            required
            rows={4}
            maxLength={1000}
            placeholder="მაგ: პაკეტი კართან იდო 09:30-დან, მაგრამ ვიზიტი ვერ შესრულდა..."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-lg border border-input bg-transparent p-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
          />
          <DialogFooter>
            <Button
              type="submit"
              disabled={sending || !message.trim()}
            >
              {sending ? "იგზავნება…" : "გაგზავნა"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
