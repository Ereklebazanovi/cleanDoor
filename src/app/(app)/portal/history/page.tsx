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

  // The story this page tells: how many evenings we've handled. Only positive,
  // intuitive tallies — no self-graded "reliability" score.
  const stats = useMemo(() => {
    const monthKey = new Date().toISOString().slice(0, 7);
    let total = 0;
    let thisMonth = 0;
    let lastDoneISO: string | undefined;
    for (const p of pickups) {
      if (p.status !== "done") continue;
      total++;
      if (p.date.startsWith(monthKey)) thisMonth++;
      // pickups arrive newest-first, so the first done we see is the latest.
      if (!lastDoneISO) lastDoneISO = p.completedAt ?? p.date;
    }
    return { total, thisMonth, lastDoneISO };
  }, [pickups]);

  const filtered = useMemo(
    () =>
      filter === "all" ? pickups : pickups.filter((p) => p.status === filter),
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

  const lastDoneLabel = useMemo(() => {
    if (!stats.lastDoneISO) return null;
    return new Date(stats.lastDoneISO).toLocaleDateString("ka-GE", {
      day: "numeric",
      month: "long",
    });
  }, [stats.lastDoneISO]);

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
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        ყველა საღამო, რომელიც ჩვენ მოვაწესრიგეთ. თითოეული ვიზიტი დასტურდება
        ფოტოთი, აქ კი სამუდამოდ ინახება.
      </p>

      {/* ── ჰერო: მთავარი რიცხვი, ბრენდის მელნის ბარათი ── */}
      <div className="mt-5 overflow-hidden rounded-2xl border">
        {loading ? (
          <div className="animate-pulse space-y-3 bg-card p-6">
            <div className="h-3 w-28 rounded bg-muted" />
            <div className="h-10 w-24 rounded bg-muted" />
            <div className="h-3 w-40 rounded bg-muted" />
          </div>
        ) : (
          <div className="bg-foreground p-6 text-background">
            <p className="text-xs font-medium uppercase tracking-wider text-background/60">
              შესრულებული ვიზიტი
            </p>
            <div className="mt-1 flex items-end gap-3">
              <span className="font-heading text-6xl leading-none tracking-wide text-primary tabular-nums">
                {stats.total}
              </span>
              <span className="pb-1 text-sm text-background/70">
                საღამო, რომელზეც <br className="hidden sm:block" />
                აღარ გიფიქრიათ
              </span>
            </div>
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t border-background/15 pt-4 text-sm">
              <span className="text-background/70">
                ამ თვეს:{" "}
                <span className="font-semibold text-background tabular-nums">
                  {stats.thisMonth}
                </span>{" "}
                ვიზიტი
              </span>
              {lastDoneLabel && (
                <span className="text-background/70">
                  ბოლო ვიზიტი:{" "}
                  <span className="font-semibold text-background">
                    {lastDoneLabel}
                  </span>
                </span>
              )}
            </div>
          </div>
        )}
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
                : filter === "failed"
                  ? "ვერ-შესრულებული ვიზიტი არ გქონიათ."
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
