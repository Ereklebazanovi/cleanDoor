"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Camera, CheckCircle2, Clock, XCircle } from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { useAuth } from "@/context/AuthContext";
import {
  subscribeMyPickups,
  FAIL_REASON_LABEL,
  type PickupWithId,
} from "@/lib/pickups";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Filter = "all" | "done" | "failed";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "ყველა" },
  { key: "done", label: "შესრულებული" },
  { key: "failed", label: "ვერ შესრულდა" },
];

function timeOf(iso?: string): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleTimeString("ka-GE", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function dayOf(iso: string): string {
  return new Date(iso).toLocaleDateString("ka-GE", {
    day: "numeric",
    weekday: "long",
  });
}

/** "2026 ივლისი" style month heading from a YYYY-MM key. */
function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("ka-GE", {
    month: "long",
    year: "numeric",
  });
}

export default function HistoryPage() {
  return (
    <AuthGate allow={["user"]}>
      <FullHistory />
    </AuthGate>
  );
}

function FullHistory() {
  const { firebaseUser } = useAuth();
  const [pickups, setPickups] = useState<PickupWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    if (!firebaseUser) return;
    return subscribeMyPickups(
      firebaseUser.uid,
      (list) => {
        setPickups(list);
        setLoading(false);
      },
      () => setLoading(false),
    );
  }, [firebaseUser]);

  // Lifetime tallies (all-time, not filtered).
  const stats = useMemo(() => {
    let done = 0;
    let failed = 0;
    for (const p of pickups) {
      if (p.status === "done") done++;
      else if (p.status === "failed") failed++;
    }
    const settled = done + failed;
    const rate = settled ? Math.round((done / settled) * 100) : null;
    return { done, failed, rate };
  }, [pickups]);

  const filtered = useMemo(
    () =>
      filter === "all"
        ? pickups
        : pickups.filter((p) => p.status === filter),
    [pickups, filter],
  );

  // Group the filtered list into month buckets, preserving newest-first order.
  const groups = useMemo(() => {
    const map = new Map<string, PickupWithId[]>();
    for (const p of filtered) {
      const key = p.date.slice(0, 7);
      const bucket = map.get(key);
      if (bucket) bucket.push(p);
      else map.set(key, [p]);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="mx-auto w-full max-w-lg p-4 md:p-8">
      <Link
        href="/portal"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft className="size-3.5" />
        მთავარზე დაბრუნება
      </Link>

      <h1 className="font-heading text-2xl tracking-wide">ვიზიტების ისტორია</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        ყოველი საღამოს ჩანაწერი, ერთ ადგილას.
      </p>

      {/* ── ჯამური მაჩვენებლები ── */}
      <div className="mt-5 grid grid-cols-3 gap-3">
        <Stat value={stats.done} label="შესრულებული" />
        <Stat
          value={stats.rate === null ? "-" : `${stats.rate}%`}
          label="საიმედოობა"
        />
        <Stat value={stats.failed} label="გამოტოვებული" muted />
      </div>

      {/* ── ფილტრი ── */}
      <div className="mt-5 inline-flex rounded-xl bg-muted/60 p-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              filter === f.key
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* ── სია ── */}
      <div className="mt-5">
        {loading ? (
          <div className="grid gap-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-dashed p-10 text-center">
            <p className="font-heading text-lg tracking-wide">
              {filter === "all" ? "ჯერ ცარიელია" : "ჩანაწერი არ მოიძებნა"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {filter === "all"
                ? "პირველი ვიზიტის შემდეგ აქ ისტორია დაგროვდება."
                : "ამ ფილტრით ვიზიტი ჯერ არ არის."}
            </p>
          </div>
        ) : (
          <div className="grid gap-6">
            {groups.map(([key, items]) => (
              <section key={key}>
                <h2 className="mb-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {monthLabel(key)}
                </h2>
                <ul className="grid gap-1">
                  {items.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3 transition-colors hover:bg-muted/40"
                    >
                      {p.status === "done" ? (
                        <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : p.status === "failed" ? (
                        <XCircle className="size-5 shrink-0 text-red-500" />
                      ) : (
                        <Clock className="size-5 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{dayOf(p.date)}</p>
                        <p className="text-xs text-muted-foreground">
                          {p.status === "done"
                            ? `შესრულებულია${
                                timeOf(p.completedAt)
                                  ? ` ${timeOf(p.completedAt)}-ზე`
                                  : ""
                              }`
                            : p.status === "failed"
                              ? p.failReason
                                ? FAIL_REASON_LABEL[p.failReason]
                                : "ვერ შესრულდა"
                              : "დაგეგმილი"}
                        </p>
                        {p.status === "failed" && p.note && (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            კურიერის შენიშვნა: „{p.note}"
                          </p>
                        )}
                      </div>
                      {p.status === "done" && p.photoUrl && (
                        <a
                          href={p.photoUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="დასტურის ფოტო"
                          className="shrink-0"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={p.photoUrl}
                            alt="დასტურის ფოტო"
                            className="size-11 rounded-lg border object-cover transition-transform hover:scale-105"
                          />
                        </a>
                      )}
                      {p.status === "done" && !p.photoUrl && (
                        <Camera className="size-4 shrink-0 text-muted-foreground/40" />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({
  value,
  label,
  muted,
}: {
  value: number | string;
  label: string;
  muted?: boolean;
}) {
  return (
    <div className="rounded-2xl border bg-card p-4 text-center">
      <div
        className={cn(
          "font-heading text-3xl tabular-nums",
          muted && "text-muted-foreground",
        )}
      >
        {value}
      </div>
      <div className="mt-1 text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}
