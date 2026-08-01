"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  Building2,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { useAuth } from "@/context/AuthContext";
import { getBuilding, type BuildingWithId } from "@/lib/buildings";
import { updateMyProfile } from "@/lib/users";
import { subscribeSubscription } from "@/lib/subscriptions";
import { effectiveStatus, formatPaidUntil } from "@/lib/billing";
import { subscribeInventory } from "@/lib/inventory";
import type {
  Inventory,
  Subscription,
  SubscriptionStatus,
  UserRole,
} from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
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
  past_due: "გადახდის ვადაგადაცილება",
  canceled: "გაუქმებული",
};

const STATUS_CLASS: Record<SubscriptionStatus, string> = {
  active: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  paused: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  past_due: "bg-red-500/15 text-red-600 dark:text-red-400",
  canceled: "bg-muted text-muted-foreground",
};

function initials(name: string) {
  return name.trim().slice(0, 2).toUpperCase() || "•";
}

export default function AccountPage() {
  return (
    <AuthGate>
      <Account />
    </AuthGate>
  );
}

function Account() {
  const { profile, firebaseUser, signOut } = useAuth();

  const [building, setBuilding] = useState<BuildingWithId | null>(null);
  const [loadingBuilding, setLoadingBuilding] = useState(true);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [loadingSub, setLoadingSub] = useState(true);
  const [inventory, setInventory] = useState<Inventory | null>(null);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", address: "" });

  // Resolve the user's home building name from its id.
  useEffect(() => {
    if (!profile?.buildingId) {
      setLoadingBuilding(false);
      return;
    }
    let active = true;
    setLoadingBuilding(true);
    getBuilding(profile.buildingId)
      .then((b) => active && setBuilding(b))
      .catch(() => {})
      .finally(() => active && setLoadingBuilding(false));
    return () => {
      active = false;
    };
  }, [profile?.buildingId]);

  // Subscription + bag balance (read-only mirror of the portal).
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
      subscribeInventory(firebaseUser.uid, setInventory),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const memberSince = firebaseUser?.metadata?.creationTime
    ? new Date(firebaseUser.metadata.creationTime).toLocaleDateString("ka-GE", {
        month: "long",
        year: "numeric",
      })
    : null;

  const isUser = profile?.role === "user";

  function startEdit() {
    if (!profile) return;
    setForm({
      name: profile.name,
      phone: profile.phone,
      address: profile.address,
    });
    setEditing(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    const name = form.name.trim();
    if (!name) {
      toast.error("სახელი სავალდებულოა.");
      return;
    }
    setSaving(true);
    try {
      await updateMyProfile(firebaseUser.uid, {
        name,
        phone: form.phone.trim(),
        address: form.address.trim(),
      });
      // AuthContext listens to the profile doc, so the view refreshes itself.
      toast.success("პროფილი განახლდა.");
      setEditing(false);
    } catch {
      toast.error("ვერ შეინახა. სცადეთ თავიდან.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-lg p-4 md:p-8">
      <PageHeading title="პროფილი" />

      {/* ── პროფილი ── */}
      <Card className="overflow-hidden">
        <div className="flex items-center gap-4 bg-foreground p-6 text-background">
          <span className="grid size-14 shrink-0 place-items-center rounded-full bg-background font-heading text-lg text-foreground">
            {profile ? initials(profile.name) : "•"}
          </span>
          <div className="min-w-0">
            <div className="truncate font-heading text-xl tracking-tight">
              {profile?.name ?? "იტვირთება…"}
            </div>
            {profile && (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="inline-block rounded-full bg-background/10 px-2.5 py-0.5 text-xs text-background/70">
                  {ROLE_LABEL[profile.role]}
                </span>
                {memberSince && (
                  <span className="text-xs text-background/50">
                    წევრი {memberSince}-დან
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <CardContent className="pt-5">
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              პირადი მონაცემები
            </span>
            {profile && !editing && (
              <button
                type="button"
                onClick={startEdit}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Pencil className="size-3.5" />
                რედაქტირება
              </button>
            )}
          </div>

          {!profile ? (
            <div className="grid gap-2 py-2">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : editing ? (
            <form onSubmit={save} className="grid gap-4 px-2 pt-1">
              <div className="grid gap-2">
                <Label htmlFor="name">სახელი გვარი</Label>
                <Input
                  id="name"
                  value={form.name}
                  autoComplete="name"
                  onChange={(e) =>
                    setForm((f) => ({ ...f, name: e.target.value }))
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="phone">ტელეფონი</Label>
                <Input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  value={form.phone}
                  autoComplete="tel"
                  onChange={(e) =>
                    setForm((f) => ({ ...f, phone: e.target.value }))
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="address">მისამართი (ბინა, სადარბაზო, სართული)</Label>
                <Input
                  id="address"
                  value={form.address}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, address: e.target.value }))
                  }
                />
              </div>
              <p className="text-xs text-muted-foreground">
                ელექტრონული ფოსტისა და კორპუსის შეცვლა ამ ეტაპზე შეზღუდულია.
              </p>
              <div className="flex gap-2 pt-1">
                <Button type="submit" disabled={saving}>
                  {saving ? "ინახება…" : "შენახვა"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setEditing(false)}
                >
                  გაუქმება
                </Button>
              </div>
            </form>
          ) : (
            <div className="grid gap-1">
              <Row icon={Phone} label="ტელეფონი" value={profile.phone || "-"} />
              <Row
                icon={Mail}
                label="ელფოსტა"
                value={profile.email ?? firebaseUser?.email ?? "-"}
              />
              {profile.buildingId && (
                <Row
                  icon={Building2}
                  label="კორპუსი"
                  value={
                    loadingBuilding
                      ? "…"
                      : (building?.name ?? "კორპუსი მიუწვდომელია")
                  }
                  hint={building?.address}
                />
              )}
              <Row
                icon={MapPin}
                label="მისამართი"
                value={profile.address || "-"}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── გამოწერა (მხოლოდ აბონენტს) ── */}
      {isUser && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="text-lg">გამოწერა</CardTitle>
            <CardDescription>სერვისის მართვის პანელი.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {loadingSub ? (
              <div className="grid gap-3">
                <Skeleton className="h-6 w-40" />
                <Skeleton className="h-4 w-28" />
              </div>
            ) : sub ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {/* Derived, not stored: a lapsed month keeps saying "active"
                      until the daily generator repairs it. See lib/billing. */}
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASS[effectiveStatus(sub)]}`}
                  >
                    {STATUS_LABEL[effectiveStatus(sub)]}
                  </span>
                  {sub.paidUntil && (
                    <span className="text-sm text-muted-foreground">
                      ვადა:{" "}
                      <span className="font-medium text-foreground">
                        {formatPaidUntil(sub.paidUntil)}
                      </span>
                    </span>
                  )}
                  <span className="text-sm text-muted-foreground">
                    გადახდილი:{" "}
                    <span className="font-medium text-foreground tabular-nums">
                      {sub.paidMonths}
                    </span>{" "}
                    თვე
                  </span>
                  {inventory && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      🛍 პაკეტები: {inventory.bags}
                    </span>
                  )}
                </div>
                <Link
                  href="/portal"
                  className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors hover:bg-muted/50"
                >
                  სერვისის მართვა
                  <ArrowRight className="size-4 text-muted-foreground" />
                </Link>
              </>
            ) : (
              <div className="grid gap-3">
                <p className="text-sm text-muted-foreground">
                  გამოწერა არააქტიურია. სერვისის მისაღებად, გთხოვთ გააქტიუროთ
                  თქვენი გამოწერა.
                </p>
                <Link
                  href="/portal"
                  className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors hover:bg-muted/50"
                >
                  გამოწერის დაწყება
                  <ArrowRight className="size-4 text-muted-foreground" />
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── უსაფრთხოება / სესია ── */}
      <div className="mt-4 flex items-center justify-between rounded-2xl border bg-card p-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
            <ShieldCheck className="size-4" />
          </span>
          <div>
            <p className="text-sm font-medium">სესია</p>
            <p className="text-xs text-muted-foreground">
              ამ მოწყობილობიდან გასვლა.
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={() => signOut()}>
          <LogOut className="size-4" />
          გასვლა
        </Button>
      </div>
    </div>
  );
}

function Row({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Phone;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/50">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
        <Icon className="size-3.5" />
      </span>
      <span className="w-24 shrink-0 text-xs text-muted-foreground">
        {label}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{value}</span>
        {hint && (
          <span className="block truncate text-xs text-muted-foreground">
            {hint}
          </span>
        )}
      </span>
    </div>
  );
}
