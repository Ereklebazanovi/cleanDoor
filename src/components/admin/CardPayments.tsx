"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CYCLE_DAYS,
  formatTetri,
  isCreditDays,
  refundTetri,
  type RefundReason,
} from "@/lib/billing";
import {
  recheckCardPayment,
  refundCardPayment,
  subscribeCardPayments,
  type PaymentWithId,
} from "@/lib/cardPayments";
import { formatGeorgianDayKey, formatTbilisiTime, tbilisiDayKey } from "@/lib/date";
import { useCardPayments } from "@/lib/subscriptions";
import { Section } from "@/components/app-shell/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const REFUND_REASON_LABEL: Record<RefundReason, string> = {
  company_fault: "კომპანიის მიზეზით",
  other: "სხვა",
};

/**
 * Where an order stands, in the admin's words. A paid order with money
 * already sent back says how much, because "გადახდილი" alone would hide a
 * refund the admin may be about to repeat.
 */
/**
 * Flitt has given its final word and nothing of ours is pending. Re-checking
 * such an order is a rare reconciliation, so it is offered as a quiet link
 * rather than a button beside every row.
 */
function settled(p: PaymentWithId): boolean {
  return (
    !p.refundInFlight &&
    (p.state === "paid" || p.state === "reversed" || p.state === "declined" || p.state === "expired")
  );
}

function stateLabel(p: PaymentWithId): string {
  switch (p.state) {
    case "paid":
      return p.refundedAmount
        ? `ნაწილობრივ დაბრუნდა: ${formatTetri(p.refundedAmount)} ₾`
        : "გადახდილი";
    case "reversed":
      return "დაბრუნებული";
    case "declined":
      return "უარყოფილი";
    case "expired":
      return "ვადაგასული";
    default:
      // opening, open, failed_to_open: nothing was taken, or not yet.
      return "დაუსრულებელი";
  }
}

/**
 * 💳 "ბარათით გადახდები": one client's card payments, newest first, read live
 * from the ledger (admins may read it; only the server writes it).
 *
 * Two acts per row, both through admin-only routes:
 *
 *   · "თანხის დაბრუნება", on a paid order: days of the month back to the
 *     card, priced from what this order took. One dialog for the list, like
 *     the package queue on /admin, rather than one mounted per row.
 *   · "Flitt-ში გადამოწმება", on every order: asks Flitt and settles the
 *     answer, for the payment whose callback never came or a reversal made in
 *     Flitt's own portal. The row changes by itself when the ledger does.
 *
 * Draws nothing for a client who never opened a payment page.
 */
export function CardPayments({ uid }: { uid: string }) {
  const [payments, setPayments] = useState<PaymentWithId[]>([]);
  useEffect(() => subscribeCardPayments(uid, setPayments, () => {}), [uid]);
  /**
   * 🔑 The merchant this deployment's keys belong to. An order opened under
   * another one (the sandbox before launch, or a previous account) cannot be
   * refunded from here: the server would refuse it as `other_merchant`, so
   * the button is not offered and the row says where it can be done instead.
   */
  const card = useCardPayments();
  const merchantId = card?.enabled ? card.merchantId : undefined;

  const [target, setTarget] = useState<PaymentWithId | null>(null);
  const [daysInput, setDaysInput] = useState("1");
  const [reason, setReason] = useState<RefundReason>("company_fault");
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [recheckingId, setRecheckingId] = useState<string | null>(null);

  function openRefund(p: PaymentWithId) {
    setDaysInput("1");
    setReason("company_fault");
    setTarget(p);
  }

  const days = Number(daysInput);
  const amount = target && isCreditDays(days) ? refundTetri(target.amount, days) : null;
  // The server refuses more than is left; the button says so first.
  const fits =
    !!target && amount !== null && (target.refundedAmount ?? 0) + amount <= target.amount;

  /**
   * 🧮 What the admin is choosing between, said before they type: the price
   * of one day of THIS order, and how many days are still left to send back
   * (a month refunded in parts cannot be refunded past its own amount).
   * Asked for on 2026-11-10, when a bare "დღეები" box read as a riddle.
   */
  const dayPrice = target ? refundTetri(target.amount, 1) : 0;
  const leftTetri = target ? target.amount - (target.refundedAmount ?? 0) : 0;
  let maxDays = 0;
  if (target) {
    while (maxDays < CYCLE_DAYS && refundTetri(target.amount, maxDays + 1) <= leftTetri) maxDays++;
  }

  async function onRefund() {
    if (!target || !fits) return;
    const id = target.id;
    const sent = amount;
    setRefundingId(id);
    try {
      await refundCardPayment(id, days, reason);
      toast.success(`თანხა დაბრუნდა: ${formatTetri(sent ?? 0)} ₾.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
    } finally {
      setRefundingId(null);
    }
  }

  async function onRecheck(p: PaymentWithId) {
    setRecheckingId(p.id);
    try {
      await recheckCardPayment(p.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
    } finally {
      setRecheckingId(null);
    }
  }

  if (payments.length === 0) return null;

  return (
    <Section title="ბარათით გადახდები">
      <ul className="divide-y text-sm">
        {payments.map((p) => {
          const at = p.paidAt ?? p.createdAt;
          const asking = refundingId === p.id;
          return (
            <li
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5"
            >
              <div className="min-w-0">
                <p className="tabular-nums">
                  <span className="font-medium">{formatTetri(p.amount)} ₾</span>
                  <span className="ml-2 text-muted-foreground">{stateLabel(p)}</span>
                </p>
                <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                  {formatGeorgianDayKey(tbilisiDayKey(at))} {formatTbilisiTime(at)} · {p.id}
                  {settled(p) && (
                    <>
                      {" · "}
                      <button
                        type="button"
                        disabled={recheckingId === p.id}
                        onClick={() => onRecheck(p)}
                        className="font-sans underline-offset-2 hover:text-foreground hover:underline"
                      >
                        {recheckingId === p.id ? "…" : "Flitt-ში გადამოწმება"}
                      </button>
                    </>
                  )}
                </p>
                {/* 💸 A refund asked of Flitt and not settled. While it is
                    here nobody may ask again: if its answer never came, the
                    money may already be back, and only Flitt's own total
                    (the re-check) can say. */}
                {p.state === "paid" &&
                  merchantId !== undefined &&
                  p.merchantId !== merchantId && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {p.sandbox
                        ? "სატესტო გადახდაა, დაბრუნება შეუძლებელია."
                        : "სხვა merchant-ით გადახდილია, დაბრუნება Flitt-ის კაბინეტიდან."}
                    </p>
                  )}
                {p.refundInFlight && (
                  <p
                    className={`mt-1 text-xs ${
                      p.refundInFlight.uncertain
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-muted-foreground"
                    }`}
                  >
                    {p.refundInFlight.uncertain
                      ? "დაბრუნების შედეგი გაურკვეველია. დააჭირეთ „Flitt-ში გადამოწმებას“."
                      : "დაბრუნება მიმდინარეობს…"}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {p.state === "paid" && merchantId !== undefined && p.merchantId === merchantId && (
                  <Button
                    variant="outline"
                    className="h-9"
                    disabled={asking || !!p.refundInFlight}
                    onClick={() => openRefund(p)}
                  >
                    {asking ? "…" : "თანხის დაბრუნება"}
                  </Button>
                )}
                {!settled(p) && (
                  <Button
                    variant="outline"
                    className="h-9"
                    disabled={recheckingId === p.id}
                    onClick={() => onRecheck(p)}
                  >
                    {recheckingId === p.id ? "…" : "Flitt-ში გადამოწმება"}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <AlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>თანხის დაბრუნება</AlertDialogTitle>
            <AlertDialogDescription>
              მხოლოდ მაშინ, როცა სერვისი ჩვენი მიზეზით ვერ მიეწოდა (იხ. დაბრუნების
              პოლიტიკა). თუ კლიენტს ფული არ სჭირდება, ჯობია „დღეების დამატება“:
              უფასოა და ვადას აგრძელებს.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-3 text-sm">
            {target && (
              <p className="rounded-md bg-muted px-3 py-2 tabular-nums text-muted-foreground">
                ერთი დღე: <span className="font-medium text-foreground">{formatTetri(dayPrice)} ₾</span>
                {" · "}
                დასაბრუნებლად დარჩა:{" "}
                <span className="font-medium text-foreground">
                  {formatTetri(leftTetri)} ₾ ({maxDays} დღე)
                </span>
              </p>
            )}
            <label className="grid gap-1.5">
              <span className="text-muted-foreground">რამდენი დღის თანხა დაბრუნდეს</span>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={maxDays || 1}
                step={1}
                value={daysInput}
                onChange={(e) => setDaysInput(e.target.value)}
                className="h-10 w-24 tabular-nums"
              />
            </label>
            {amount !== null && (
              <p className="font-medium tabular-nums">დაბრუნდება: {formatTetri(amount)} ₾</p>
            )}
            {daysInput.trim() !== "" && !fits && (
              <p className="text-red-600 dark:text-red-400">
                მიუთითეთ 1-დან {maxDays} დღემდე.
              </p>
            )}
            <label className="grid gap-1.5">
              <span className="text-muted-foreground">მიზეზი</span>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as RefundReason)}
                className="h-10 w-full rounded-md border bg-background px-2"
              >
                {(Object.keys(REFUND_REASON_LABEL) as RefundReason[]).map((r) => (
                  <option key={r} value={r}>
                    {REFUND_REASON_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            {amount !== null && fits && (
              <p className="rounded-md bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300">
                თანხა კლიენტის ბარათზე დაბრუნდება და გამოწერას {days} დღე მოაკლდება.
                კლიენტი SMS-ით გაიგებს.
              </p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>გაუქმება</AlertDialogCancel>
            <AlertDialogAction disabled={!fits} onClick={onRefund}>
              დაბრუნება
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
