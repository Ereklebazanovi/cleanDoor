//users/[uid]/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { BrandLoader } from "@/components/app-shell/BrandLoader";
import { subscribeUser, type UserWithId } from "@/lib/users";
import { subscribeSubscription } from "@/lib/subscriptions";
import { subscribeMyPickups, FAIL_REASON_LABEL, type PickupWithId } from "@/lib/pickups";
import { subscribeInventory, adjustBags } from "@/lib/inventory";
import { getBuildings } from "@/lib/buildings";
import type {
  Inventory,
  Subscription,
  SubscriptionStatus,
  UserRole,
} from "@/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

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

  const [user, setUser] = useState<UserWithId | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [pickups, setPickups] = useState<PickupWithId[]>([]);
  const [buildingNames, setBuildingNames] = useState<Record<string, string>>({});
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [adjusting, setAdjusting] = useState(false);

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

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Profile */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">პროფილი</CardTitle>
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>

        {/* Subscription */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">გამოწერა</CardTitle>
          </CardHeader>
          <CardContent>
            {sub ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-muted-foreground">სტატუსი</dt>
                <dd>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASS[sub.status]}`}
                  >
                    {STATUS_LABEL[sub.status]}
                  </span>
                </dd>
                <dt className="text-muted-foreground">გეგმა</dt>
                <dd>{sub.planId === "daily" ? "ყოველდღიური სერვისი" : sub.planId}</dd>
                <dt className="text-muted-foreground">გადახდილი თვე</dt>
                <dd className="tabular-nums">{sub.paidMonths}</dd>
                <dt className="text-muted-foreground">გადახდა</dt>
                <dd>
                  {sub.tbcRecurringId.includes("mock") ||
                  sub.tbcRecurringId.includes("seed")
                    ? "სატესტო რეჟიმი (TBC ინტეგრაცია მოლოდინშია)"
                    : "ბარათი მიბმულია, ავტომატური განახლება"}
                </dd>
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                გამოწერა არ აქვს.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Inventory */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-lg">
            პაკეტების მარაგი{" "}
            <span
              className={`ml-1 rounded-full px-2.5 py-0.5 text-sm font-semibold ${
                (inventory?.bags ?? 0) <= 5
                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {inventory?.bags ?? 0}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={adjusting}
            onClick={() => onAdjust(30)}
          >
            შეკვრა მიწოდებულია (+30)
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={adjusting || (inventory?.bags ?? 0) === 0}
            onClick={() => onAdjust(-1)}
          >
            ხელით შესწორება (-1)
          </Button>
          {inventory?.updatedAt && (
            <span className="text-xs text-muted-foreground">
              განახლდა:{" "}
              {new Date(inventory.updatedAt).toLocaleDateString("ka-GE", {
                day: "numeric",
                month: "short",
              })}
            </span>
          )}
          <p className="w-full text-xs text-muted-foreground">
            ბალანსი ავტომატურად მცირდება 1-ით ყოველ შესრულებულ ვიზიტზე. ახალი
            შეკვრის მიწოდებისას დააფიქსირეთ აქ.
          </p>
        </CardContent>
      </Card>

      {/* Pickup history */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-lg">
            ვიზიტების ისტორია{" "}
            <span className="text-sm font-normal text-muted-foreground">
              ({stats.done} ✓{stats.failed > 0 && ` · ${stats.failed} ✖`} ·
              სულ {stats.total})
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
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
                  <span className="flex-1">
                    {new Date(p.date).toLocaleDateString("ka-GE", {
                      day: "numeric",
                      month: "long",
                    })}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {p.status === "done"
                      ? p.completedAt
                        ? new Date(p.completedAt).toLocaleTimeString("ka-GE", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "შესრულებულია"
                      : p.status === "failed"
                        ? `${p.failReason ? FAIL_REASON_LABEL[p.failReason] : "ვერ შესრულდა"}${p.note ? ` · „${p.note}"` : ""}`
                        : "მოლოდინში"}
                  </span>
                  {p.photoUrl && (
                    <a
                      href={p.photoUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="ფოტო"
                      className="text-muted-foreground transition-colors hover:text-foreground"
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
