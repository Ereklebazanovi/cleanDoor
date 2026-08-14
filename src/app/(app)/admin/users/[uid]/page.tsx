//users/[uid]/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { BrandLoader } from "@/components/app-shell/BrandLoader";
import { subscribeUser, type UserWithId } from "@/lib/users";
import {
  runSubscriptionAction,
  subscribeSubscription,
} from "@/lib/subscriptions";
import {
  CYCLE_DAYS,
  daysLeft,
  effectiveStatus,
  formatPaidUntil,
  planLabel,
} from "@/lib/billing";
import {
  formatGeorgianDate,
  formatGeorgianDateShort,
  formatGeorgianTime,
} from "@/lib/date";
import { subscribeMyPickups, FAIL_REASON_LABEL, type PickupWithId } from "@/lib/pickups";
import { subscribeInventory, adjustBags } from "@/lib/inventory";
import { getBuildings } from "@/lib/buildings";
import { useSettings } from "@/context/SettingsContext";
import type {
  Inventory,
  Subscription,
  SubscriptionStatus,
  UserRole,
} from "@/types";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/app-shell/Section";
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

const ROLE_LABEL: Record<UserRole, string> = {
  user: "აბონენტი",
  courier: "ასისტენტი",
  admin: "ადმინისტრატორი",
};

const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  active: "აქტიური",
  paused: "შეჩერებული",
  past_due: "ვადაგადაცილება",
  canceled: "გაუქმებული",
};

const STATUS_CLASS: Record<SubscriptionStatus, string> = {
  active: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  paused: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  past_due: "bg-red-500/15 text-red-600 dark:text-red-400",
  canceled: "bg-muted text-muted-foreground",
};

export default function AdminUserDetailPage() {
  return (
    <AuthGate allow={["admin"]}>
      <UserDetail />
    </AuthGate>
  );
}

function UserDetail() {
  const { uid } = useParams<{ uid: string }>();
  const router = useRouter();
  const { starterBags } = useSettings();

  const [user, setUser] = useState<UserWithId | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [pickups, setPickups] = useState<PickupWithId[]>([]);
  const [buildingNames, setBuildingNames] = useState<Record<string, string>>({});
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [renewing, setRenewing] = useState(false);

  useEffect(() => {
    getBuildings()
      .then((list) =>
        setBuildingNames(Object.fromEntries(list.map((b) => [b.id, b.name]))),
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!uid) return;
    const unsubs = [
      subscribeUser(uid, (u) => {
        setUser(u);
        setLoadingUser(false);
      }),
      subscribeSubscription(uid, setSub),
      subscribeMyPickups(uid, setPickups),
      subscribeInventory(uid, setInventory),
    ];
    return () => unsubs.forEach((u) => u());
  }, [uid]);

  const stats = useMemo(() => {
    const done = pickups.filter((p) => p.status === "done").length;
    const failed = pickups.filter((p) => p.status === "failed").length;
    return { done, failed, total: pickups.length };
  }, [pickups]);

  async function onAdjust(delta: number) {
    if (!uid) return;
    setAdjusting(true);
    try {
      await adjustBags(uid, delta);
      toast.success(delta > 0 ? `+${delta} პაკეტი დაემატა.` : "შესწორება შესრულდა.");
    } catch {
      toast.error("ვერ შესრულდა. სცადეთ თავიდან.");
    } finally {
      setAdjusting(false);
    }
  }

  /**
   * 💳 Record a received payment: one prepaid month, added to whatever is left.
   *
   * This is the launch billing flow, not a debug shortcut. Under Plan B the
   * client pays by TBC link or transfer and nothing tells the app about it, so
   * an admin confirms it here. `subscribe` opens a first month, `renew` extends
   * an existing one; both land on the same `paidUntil` arithmetic server-side.
   */
  async function onRecordPayment() {
    if (!uid) return;
    setRenewing(true);
    try {
      const updated = await runSubscriptionAction(
        sub ? "renew" : "subscribe",
        uid,
      );
      toast.success(
        updated.paidUntil
          ? `თვე ჩაირიცხა. ვადა: ${formatPaidUntil(updated.paidUntil)}.`
          : "თვე ჩაირიცხა.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
    } finally {
      setRenewing(false);
    }
  }

  if (loadingUser) {
    return <BrandLoader />;
  }

  if (!user) {
    return (
      <div className="p-8">
        <p className="text-sm text-muted-foreground">
          აბონენტი არ მოიძებნა.
        </p>
        <Link
          href="/admin/users"
          className="mt-4 inline-flex items-center gap-1 text-sm text-primary hover:underline"
        >
          <ArrowLeft className="size-4" /> უკან სიაში
        </Link>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8">
      {/* Back follows the browser history: works whether the admin arrived
          from the dashboard alert, the density page, or the clients list. */}
      <button
        type="button"
        onClick={() => router.back()}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> უკან
      </button>

      <div className="mb-6 flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-primary font-heading text-lg text-primary-foreground">
          {user.name.trim().slice(0, 2).toUpperCase() || "•"}
        </span>
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl tracking-tight">
            {user.name}
          </h1>
          <span className="mt-1 inline-block rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
            {ROLE_LABEL[user.role]}
          </span>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 lg:gap-x-8">
        {/* Profile */}
        <Section title="პროფილი" className="mt-6 lg:mt-0">
          <div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">ტელეფონი</dt>
              <dd>{user.phone || "-"}</dd>
              <dt className="text-muted-foreground">ელფოსტა</dt>
              <dd>{user.email ?? "-"}</dd>
              <dt className="text-muted-foreground">კორპუსი</dt>
              <dd>{buildingNames[user.buildingId] ?? "-"}</dd>
              <dt className="text-muted-foreground">მისამართი</dt>
              <dd>{user.address || "-"}</dd>
            </dl>
          </div>
        </Section>

        {/* Subscription */}
        <Section title="გამოწერა">
          <div>
            {sub ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-muted-foreground">სტატუსი</dt>
                <dd>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASS[effectiveStatus(sub)]}`}
                  >
                    {STATUS_LABEL[effectiveStatus(sub)]}
                  </span>
                </dd>
                <dt className="text-muted-foreground">ვადა</dt>
                <dd className="tabular-nums">
                  {sub.paidUntil ? (
                    <>
                      {formatPaidUntil(sub.paidUntil)}
                      <span className="ml-2 text-muted-foreground">
                        {(() => {
                          const left = daysLeft(sub);
                          if (left === null) return null;
                          return left > 0
                            ? `${left} დღე`
                            : `ვადაგადაცილება ${-left} დღე`;
                        })()}
                      </span>
                    </>
                  ) : (
                    "-"
                  )}
                </dd>
                {sub.pausedAt && (
                  <>
                    <dt className="text-muted-foreground">პაუზა დაიწყო</dt>
                    <dd>{formatPaidUntil(sub.pausedAt)}</dd>
                  </>
                )}
                {/* A client on their way out. Worth surfacing: they still get
                    visits, so nothing looks wrong anywhere else until the month
                    ends and they are simply gone. */}
                {sub.cancelAtPeriodEnd && (
                  <>
                    <dt className="text-muted-foreground">გაუქმება</dt>
                    <dd className="text-amber-700">
                      აღარ განახლდება
                      {sub.paidUntil && ` · ${formatPaidUntil(sub.paidUntil)}`}
                    </dd>
                  </>
                )}
                <dt className="text-muted-foreground">გეგმა</dt>
                <dd>{planLabel(sub.planId)}</dd>
                <dt className="text-muted-foreground">გადახდილი თვე</dt>
                <dd className="tabular-nums">{sub.paidMonths}</dd>
                <dt className="text-muted-foreground">ბოლო გადახდა</dt>
                <dd>
                  {sub.lastPaymentAt ? formatPaidUntil(sub.lastPaymentAt) : "-"}
                </dd>
                <dt className="text-muted-foreground">გადახდა</dt>
                <dd>
                  {sub.tbcRecurringId.includes("mock") ||
                  sub.tbcRecurringId.includes("seed")
                    ? "ხელით დაფიქსირება (TBC ინტეგრაცია მოლოდინშია)"
                    : "ბარათი მიბმულია, ავტომატური განახლება"}
                </dd>
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                გამოწერა არ აქვს.
              </p>
            )}

            {/* 💳 Plan B: the client pays outside the app, an admin confirms it
                here. One button, because one month is the only thing sold. */}
            {user.role === "user" && (
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
                {/* Confirmed, not one-tap. This button grants a month of paid
                    service and nothing undoes it: money never comes back, so a
                    misplaced tap is a month given away with no way to reverse
                    it. Who pressed it is recorded on the subscription. */}
                <AlertDialog>
                  <AlertDialogTrigger
                    render={
                      <Button className="h-11" disabled={renewing}>
                        {renewing
                          ? "…"
                          : sub
                            ? `გადახდა დაფიქსირდა (+${CYCLE_DAYS} დღე)`
                            : `გამოწერის გახსნა (${CYCLE_DAYS} დღე)`}
                      </Button>
                    }
                  />
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        დავადასტუროთ გადახდა?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        „{user.name}“-ს დაემატება {CYCLE_DAYS} დღე
                        {sub?.paidUntil ? " დარჩენილ დღეებზე" : ""}. დარწმუნდით,
                        რომ თანხა ნამდვილად შემოვიდა. მოქმედება უკან არ ბრუნდება.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                      <AlertDialogAction onClick={onRecordPayment}>
                        დადასტურება
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
                <span className="text-xs text-muted-foreground">
                  ფული არ ბრუნდება. დარჩენილი დღეები ახალ თვეს ემატება.
                </span>
              </div>
            )}
          </div>
        </Section>
      </div>

      {/* Inventory */}
      <Section
        title="პაკეტების მარაგი"
        action={
          <span
            className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${
              (inventory?.bags ?? 0) <= 5
                ? "bg-amber-500/15 text-amber-600"
                : "bg-emerald-500/15 text-emerald-700"
            }`}
          >
            {inventory?.bags ?? 0}
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* 🎁 The free starter pack, which until now existed only as a
              sentence in a comment: registration writes no inventory document
              at all, so a new subscriber's balance sat at 0 and somebody had to
              remember what "10" was. The count comes from /admin/settings, and
              the button appears only while the balance is still empty, because
              "starter" is a thing that happens once. */}
          {(inventory?.bags ?? 0) === 0 && (
            <Button
              className="h-11"
              disabled={adjusting}
              onClick={() => onAdjust(starterBags)}
            >
              საწყისი პაკეტები (+{starterBags})
            </Button>
          )}
          <Button
            className="h-11"
            variant={(inventory?.bags ?? 0) === 0 ? "outline" : "default"}
            disabled={adjusting}
            onClick={() => onAdjust(30)}
          >
            შეკვრა მიწოდებულია (+30)
          </Button>
          <Button
            className="h-11"
            variant="outline"
            disabled={adjusting || (inventory?.bags ?? 0) === 0}
            onClick={() => onAdjust(-1)}
          >
            ხელით შესწორება (-1)
          </Button>
          {inventory?.updatedAt && (
            <span className="text-xs text-muted-foreground">
              განახლდა:{" "}
              {formatGeorgianDateShort(inventory.updatedAt)}
            </span>
          )}
          {/* ⚠️ This used to claim the balance decrements itself on every
              completed visit. That stopped being true when the founders
              cancelled exact bag counting on 2026-07-19: `markPickupDone` no
              longer touches inventory, so the number only moves when an admin
              moves it. The panel was telling the admin a number was live when
              it was not. */}
          <p className="w-full text-xs text-muted-foreground">
            აბონენტს პორტალიდან შეუძლია ახალი პაკეტების მოთხოვნა. ახალი შეკვრის
            მიწოდების შემდეგ, დააფიქსირეთ ბალანსის შევსება (+30) აქ.
          </p>
        </div>
      </Section>

      {/* Pickup history */}
      <Section
        title="ვიზიტების ისტორია"
        description={`${stats.done} შესრულებული${stats.failed > 0 ? ` · ${stats.failed} ვერ შესრულდა` : ""} · სულ ${stats.total}`}
      >
        <div>
          {pickups.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              ისტორია ცარიელია.
            </p>
          ) : (
            <ul className="grid gap-1">
              {pickups.slice(0, 30).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-muted/50"
                >
                  {p.status === "done" ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : p.status === "failed" ? (
                    <XCircle className="size-4 shrink-0 text-red-500" />
                  ) : (
                    <Clock className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="flex-1">{formatGeorgianDate(p.date)}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.status === "done"
                      ? p.completedAt
                        ? formatGeorgianTime(p.completedAt)
                        : "შესრულებულია"
                      : p.status === "failed"
                        ? `${p.failReason ? FAIL_REASON_LABEL[p.failReason] : "ვერ შესრულდა"}${p.note ? ` · „${p.note}"` : ""}`
                        : "მოლოდინში"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>
    </div>
  );
}
