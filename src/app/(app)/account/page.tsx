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
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PhoneField } from "@/components/PhoneField";
import { AccessEditor } from "@/components/AccessEditor";
import { ACCESS_COPY } from "@/lib/access";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { useAuth } from "@/context/AuthContext";
import {
  getBuilding,
  isBuildingLive,
  type BuildingWithId,
} from "@/lib/buildings";
import { ROLE_LABEL, updateMyProfile } from "@/lib/users";
import { subscribeSubscription } from "@/lib/subscriptions";
import {
  effectiveStatus,
  formatPaidUntil,
  resumedPaidUntil,
} from "@/lib/billing";
import { formatGeorgianMonthYear } from "@/lib/date";
import { phoneErrorMessage, toNationalDigits } from "@/lib/phone";
import type { Subscription, SubscriptionStatus } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Section } from "@/components/app-shell/Section";

const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  active: "აქტიური",
  paused: "შეჩერებული",
  past_due: "ვადა ამოიწურა",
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

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  /** Set once "შენახვა" has been pressed, so the number can explain itself. */
  const [attempted, setAttempted] = useState(false);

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
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const memberSince = firebaseUser?.metadata?.creationTime
    ? formatGeorgianMonthYear(firebaseUser.metadata.creationTime)
    : null;

  const isUser = profile?.role === "user";

  function startEdit() {
    if (!profile) return;
    setForm({
      name: profile.name,
      // Whatever shape the number was stored in before this field existed
      // (`+995 599 12 34 56`, `00995…`) becomes the nine digits the box holds,
      // so an old row can be opened and saved again without being retyped.
      phone: toNationalDigits(profile.phone),
      address: profile.address,
    });
    setAttempted(false);
    setEditing(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    setAttempted(true);
    const name = form.name.trim();
    if (!name) {
      toast.error("სახელი სავალდებულოა.");
      return;
    }
    // 📞 The same gate as registration, for the same reason: this form is the
    // other way a working number becomes a broken one, and the person editing
    // it is usually here BECAUSE they changed numbers. `PhoneField` shows the
    // reason inline; the toast is for the case where the field has scrolled
    // out of view under the keyboard.
    const phoneProblem = phoneErrorMessage(form.phone);
    if (phoneProblem) {
      toast.error(phoneProblem);
      document.getElementById("phone")?.focus();
      return;
    }
    setSaving(true);
    try {
      await updateMyProfile(firebaseUser.uid, {
        name,
        phone: form.phone,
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

      {/* The identity block is the one container this page earns: it IS the
          subject. Everything under it is a section on the page ground. */}
      <div className="flex items-center gap-4 rounded-xl bg-foreground p-6 text-background">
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

      <Section
        title="პირადი მონაცემები"
        action={
          profile && !editing ? (
            <button
              type="button"
              onClick={startEdit}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Pencil className="size-3.5" />
              რედაქტირება
            </button>
          ) : undefined
        }
      >
        <div>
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
                <PhoneField
                  id="phone"
                  required
                  value={form.phone}
                  onChange={(phone) => setForm((f) => ({ ...f, phone }))}
                  showError={attempted}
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
              {/* A client whose building is not on the list yet used to lose
                  the row altogether, as if no building had been asked for.
                  Same words as the portal (audit C-05). */}
              <Row
                icon={Building2}
                label="კორპუსი"
                value={
                  !profile.buildingId
                    ? "მისამართი მოწმდება"
                    : loadingBuilding
                      ? "…"
                      : (building?.name ?? "კორპუსი მიუწვდომელია")
                }
                hint={profile.buildingId ? building?.address : undefined}
              />
              <Row
                icon={MapPin}
                label="მისამართი"
                value={profile.address || "-"}
              />
            </div>
          )}
        </div>
      </Section>

      {/* 🔑 Its own section, not a field in the form above: it is the one
          thing a courier needs from this page, and a profile saved before it
          existed opens straight into the question. `#access` is where the
          portal's reminder links. */}
      {isUser && profile && firebaseUser && (
        <div id="access" className="scroll-mt-20">
          <Section title={ACCESS_COPY.title}>
            <AccessEditor uid={firebaseUser.uid} access={profile.access} />
          </Section>
        </div>
      )}

      {/* ── გამოწერა (მხოლოდ აბონენტს) ── */}
      {isUser && (
        <Section title="გამოწერა">
          <div className="grid gap-4">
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
                        {/* Paused: the date they will get on resuming, as
                            the portal shows it (audit F-02). */}
                        {formatPaidUntil(
                          effectiveStatus(sub) === "paused"
                            ? (resumedPaidUntil(sub) ?? sub.paidUntil)
                            : sub.paidUntil,
                        )}
                      </span>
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
                  სერვისი ჯერ არ დაწყებულა.
                </p>
                <Link
                  href="/portal"
                  className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors hover:bg-muted/50"
                >
                  {/* Only an open building can start a subscription; the
                      waitlist and the unlisted address cannot (audit C-05). */}
                  {building && isBuildingLive(building)
                    ? "გამოწერის დაწყება"
                    : "სტატუსის ნახვა"}
                  <ArrowRight className="size-4 text-muted-foreground" />
                </Link>
              </div>
            )}
          </div>
        </Section>
      )}

      {/* ── უსაფრთხოება / სესია ── */}
      <Section title="სესია" description="ამ მოწყობილობიდან გასვლა.">
        <Button variant="outline" className="h-11" onClick={() => signOut()}>
          <LogOut className="size-4" />
          გასვლა
        </Button>
      </Section>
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
  /* `min-w-0` on the row itself, not only on the value.
     As a grid item this row kept its min-content width, so a long address made
     it 425px wide inside a 358px column. It never showed, because the card
     around it clipped the overflow; taking the card away is what revealed it. */
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/50">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
        <Icon className="size-3.5" />
      </span>
      <span className="w-20 shrink-0 text-xs text-muted-foreground">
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
