"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Clock,
  History,
  Moon,
  PackageOpen,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { useAuth } from "@/context/AuthContext";
import {
  subscribeSubscription,
  runSubscriptionAction,
  type SubscriptionAction,
} from "@/lib/subscriptions";
import {
  subscribeMyPickups,
  todayBoundsUTC,
  FAIL_REASON_LABEL,
  type PickupWithId,
} from "@/lib/pickups";
import { subscribeInventory } from "@/lib/inventory";
import type { Inventory, Subscription, SubscriptionStatus } from "@/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  active: "აქტიური",
  paused: "შეჩერებული",
  past_due: "გადახდის ვადაგადაცილება",
  canceled: "გაუქმებული",
};

const STATUS_CLASS: Record<SubscriptionStatus, string> = {
  active: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  paused: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  past_due: "bg-red-500/15 text-red-600 dark:text-red-400",
  canceled: "bg-muted text-muted-foreground",
};

function timeOf(iso?: string): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleTimeString("ka-GE", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function dateOf(iso: string): string {
  return new Date(iso).toLocaleDateString("ka-GE", {
    day: "numeric",
    month: "long",
  });
}

export default function PortalPage() {
  return (
    <AuthGate allow={["user"]}>
      <Portal />
    </AuthGate>
  );
}

function Portal() {
  const { firebaseUser } = useAuth();

  const [sub, setSub] = useState<Subscription | null>(null);
  const [loadingSub, setLoadingSub] = useState(true);
  const [pickups, setPickups] = useState<PickupWithId[]>([]);
  const [loadingPickups, setLoadingPickups] = useState(true);
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      subscribeSubscription(
        firebaseUser.uid,
        (s) => {
          setSub(s);
          setLoadingSub(false);
        },
        () => setLoadingSub(false),
      ),
      subscribeMyPickups(
        firebaseUser.uid,
        (list) => {
          setPickups(list);
          setLoadingPickups(false);
        },
        () => setLoadingPickups(false),
      ),
      subscribeInventory(firebaseUser.uid, setInventory),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const todayPickup = useMemo(() => {
    const { startISO, endISO } = todayBoundsUTC();
    return pickups.find((p) => p.date >= startISO && p.date < endISO) ?? null;
  }, [pickups]);

  const history = useMemo(
    () => pickups.filter((p) => p.id !== todayPickup?.id).slice(0, 14),
    [pickups, todayPickup],
  );

  async function act(action: SubscriptionAction) {
    setBusy(true);
    setError(null);
    try {
      await runSubscriptionAction(action);
    } catch (e) {
      setError(e instanceof Error ? e.message : "შეცდომა.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-lg p-4 md:p-8">
      <PageHeading title="მთავარი" description="თქვენი Clean Door სივრცე." />

      {/* დღევანდელი სტატუსი: პროდუქტის გული */}
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loadingPickups || loadingSub ? (
            <div className="p-6 text-sm text-muted-foreground">იტვირთება…</div>
          ) : todayPickup?.status === "done" ? (
            <div className="flex items-center gap-4 bg-emerald-500/10 p-6">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-6" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                  დღეს გატანილია {timeOf(todayPickup.completedAt) ?? ""}✅
                </div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  ნარჩენი წარმატებით გავიტანეთ. დასტური ფოტოთია.
                </p>
              </div>
              {todayPickup.photoUrl && (
                <a
                  href={todayPickup.photoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0"
                  aria-label="დასტურის ფოტო"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={todayPickup.photoUrl}
                    alt="Proof of Work"
                    className="size-14 rounded-lg border object-cover shadow-sm transition-transform hover:scale-105"
                  />
                </a>
              )}
            </div>
          ) : todayPickup?.status === "failed" ? (
            <div className="flex items-center gap-4 bg-red-500/5 p-6">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-red-500/15 text-red-500">
                <XCircle className="size-6" />
              </span>
              <div>
                <div className="font-semibold text-red-600 dark:text-red-400">
                  დღეს ვერ გავიტანეთ
                </div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  მიზეზი:{" "}
                  {todayPickup.failReason
                    ? FAIL_REASON_LABEL[todayPickup.failReason]
                    : "უცნობი"}
                  {todayPickup.note && <> · „{todayPickup.note}"</>}
                </p>
              </div>
            </div>
          ) : todayPickup ? (
            <div className="flex items-center gap-4 p-6">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                <Clock className="size-6" />
              </span>
              <div>
                <div className="font-semibold">დღეს გატანა იგეგმება</div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  დატოვეთ პარკი კართან, კურიერი გზაშია. სტატუსი აქვე
                  განახლდება ✅
                </p>
              </div>
            </div>
          ) : sub?.status === "paused" ? (
            <div className="flex items-center gap-4 p-6">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Moon className="size-6" />
              </span>
              <div>
                <div className="font-semibold">სერვისი შეჩერებულია</div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  დაბრუნდით და ერთი ღილაკით განაახლეთ.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-4 p-6">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                <PackageOpen className="size-6" />
              </span>
              <div>
                <div className="font-semibold">
                  {sub ? "დღეს ჩანაწერი ჯერ არ არის" : "დაიწყეთ გამოწერა"}
                </div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {sub
                    ? "დღის განრიგი დილით ყალიბდება, მალე გამოჩნდება."
                    : "გააქტიურეთ სერვისი და ნაგვის ფიქრი დაივიწყეთ."}
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── გამოწერა ── */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-lg">გამოწერა</CardTitle>
          <CardDescription>ნაგვის ყოველდღიური გატანა.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {loadingSub ? (
            <p className="text-sm text-muted-foreground">იტვირთება…</p>
          ) : sub ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASS[sub.status]}`}
                >
                  {STATUS_LABEL[sub.status]}
                </span>
                <span className="text-sm text-muted-foreground">
                  გადახდილი: {sub.paidMonths} თვე
                </span>
                {inventory && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    🛍 პარკები: {inventory.bags}
                  </span>
                )}
              </div>
              {inventory && inventory.bags <= 5 && (
                <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                  პარკების მარაგი იწურება. ახალ შეკვრას უახლოეს გატანაზე
                  მოგაწვდით.
                </p>
              )}
              {sub.status === "active" && (
                <Button variant="outline" disabled={busy} onClick={() => act("pause")}>
                  {busy ? "…" : "შვებულება (Pause)"}
                </Button>
              )}
              {sub.status === "paused" && (
                <Button disabled={busy} onClick={() => act("resume")}>
                  {busy ? "…" : "განახლება (Resume)"}
                </Button>
              )}
              {(sub.status === "past_due" || sub.status === "canceled") && (
                <Button disabled={busy} onClick={() => act("subscribe")}>
                  {busy ? "…" : "გამოწერის აღდგენა"}
                </Button>
              )}
            </>
          ) : (
            <Button disabled={busy} onClick={() => act("subscribe")}>
              {busy ? "…" : "გამოწერის დაწყება (mock)"}
            </Button>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </CardContent>
      </Card>

      {/* ── ისტორია ── */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <History className="size-4 text-muted-foreground" />
            ისტორია
          </CardTitle>
          <CardDescription>ბოლო გატანები.</CardDescription>
        </CardHeader>
        <CardContent>
          {loadingPickups ? (
            <p className="text-sm text-muted-foreground">იტვირთება…</p>
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              ისტორია ჯერ ცარიელია. პირველი გატანის შემდეგ აქ გამოჩნდება.
            </p>
          ) : (
            <ul className="grid gap-1">
              {history.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/50"
                >
                  {p.status === "done" ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : p.status === "failed" ? (
                    <XCircle className="size-4 shrink-0 text-red-500" />
                  ) : (
                    <Clock className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="flex-1 text-sm">{dateOf(p.date)}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.status === "done"
                      ? (timeOf(p.completedAt) ?? "გატანილია")
                      : p.status === "failed"
                        ? (p.failReason
                            ? FAIL_REASON_LABEL[p.failReason]
                            : "ვერ შესრულდა")
                        : "არ შესრულებულა"}
                  </span>
                  {p.status === "done" && p.photoUrl && (
                    <a
                      href={p.photoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-muted-foreground transition-colors hover:text-foreground"
                      aria-label="ფოტო"
                    >
                      <Camera className="size-4" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
