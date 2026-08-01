"use client";

/**
 * Clients list (role = 'user' only). Staff accounts (couriers/admins) are
 * managed separately in /admin/settings, so an admin browsing customers never
 * accidentally touches roles here.
 *
 * ⚠️ This screen shows BILLING STATE, and that is its main job now.
 *
 * It used to be a three-column table of name, phone and building. Two problems:
 * a table on a 390px phone is a horizontally cramped grid nobody reads, and
 * more importantly, since renewals are manual (Plan B: the client pays at the
 * bank, an admin confirms it) the one question this list has to answer is
 * "who has lapsed and who is about to". None of that was visible anywhere, so
 * the only way to find a lapsed client was to open all sixty-seven of them.
 *
 * So: a list, sorted by who needs attention, filterable by state.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import {
  subscribeAllSubscriptions,
  type SubscriptionWithId,
} from "@/lib/subscriptions";
import {
  daysLeft,
  effectiveStatus,
  formatPaidUntil,
  RENEWAL_NOTICE_DAYS,
} from "@/lib/billing";
import { getBuildings } from "@/lib/buildings";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { Subscription } from "@/types";
import { cn } from "@/lib/utils";

/**
 * What the admin actually sorts people by. Deliberately not the raw
 * `SubscriptionStatus`: "expiring" is not a stored status (it is a date getting
 * close) and "none" is the absence of a document, yet both are states an admin
 * acts on, and neither has a home in the schema.
 */
type BillingState = "past_due" | "expiring" | "paused" | "none" | "active";

const STATE: Record<
  BillingState,
  { label: string; badge: string; priority: number }
> = {
  // Lapsed first: an unpaid month is money already lost, every day it sits.
  past_due: {
    label: "ვადაგასული",
    badge: "bg-red-500/15 text-red-600",
    priority: 0,
  },
  expiring: {
    label: "ვადა იწურება",
    badge: "bg-amber-500/15 text-amber-700",
    priority: 1,
  },
  paused: {
    label: "პაუზა",
    badge: "bg-muted text-muted-foreground",
    priority: 2,
  },
  none: {
    label: "გამოწერის გარეშე",
    badge: "bg-muted text-muted-foreground",
    priority: 3,
  },
  active: {
    label: "აქტიური",
    badge: "bg-emerald-500/15 text-emerald-700",
    priority: 4,
  },
};

const ORDER: BillingState[] = [
  "past_due",
  "expiring",
  "paused",
  "none",
  "active",
];

function stateOf(sub: Subscription | undefined): BillingState {
  if (!sub) return "none";
  const status = effectiveStatus(sub);
  if (status === "paused") return "paused";
  if (status === "past_due" || status === "canceled") return "past_due";
  const left = daysLeft(sub);
  if (left !== null && left <= RENEWAL_NOTICE_DAYS) return "expiring";
  return "active";
}

export function UsersManager() {
  const [clients, setClients] = useState<UserWithId[]>([]);
  const [subs, setSubs] = useState<SubscriptionWithId[]>([]);
  const [buildingNames, setBuildingNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<BillingState | "all">("all");

  useEffect(() => {
    getBuildings()
      .then((list) =>
        setBuildingNames(Object.fromEntries(list.map((b) => [b.id, b.name]))),
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    const unsubs = [
      subscribeUsers(
        (list) => {
          setClients(list.filter((u) => u.role === "user"));
          setLoading(false);
        },
        (e) => {
          setError(e.message);
          setLoading(false);
        },
      ),
      subscribeAllSubscriptions(setSubs, () => {}),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const rows = useMemo(() => {
    const byUid = new Map(subs.map((s) => [s.uid, s]));
    return clients
      .map((u) => {
        const sub = byUid.get(u.uid);
        return {
          user: u,
          sub,
          state: stateOf(sub),
          left: sub ? daysLeft(sub) : null,
        };
      })
      .sort(
        (a, b) =>
          STATE[a.state].priority - STATE[b.state].priority ||
          a.user.name.localeCompare(b.user.name),
      );
  }, [clients, subs]);

  const counts = useMemo(() => {
    const c = {} as Record<BillingState, number>;
    for (const s of ORDER) c[s] = 0;
    for (const r of rows) c[r.state]++;
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter !== "all" && r.state !== filter) return false;
      if (!q) return true;
      return (
        r.user.name.toLowerCase().includes(q) ||
        r.user.phone.includes(q) ||
        (r.user.email ?? "").includes(q) ||
        (buildingNames[r.user.buildingId] ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, search, filter, buildingNames]);

  return (
    <div className="grid gap-4">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="ძებნა სახელით, ტელეფონით, ელფოსტით ან კორპუსით…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-11 pl-8"
        />
      </div>

      {/* The filter row doubles as the summary the admin never had: how many
          lapsed, how many are about to. Empty states are hidden rather than
          shown as zeroes, so the row stays short on a phone. */}
      <div className="flex flex-wrap gap-2">
        <FilterChip
          label="ყველა"
          count={rows.length}
          active={filter === "all"}
          onClick={() => setFilter("all")}
        />
        {ORDER.filter((s) => counts[s] > 0).map((s) => (
          <FilterChip
            key={s}
            label={STATE[s].label}
            count={counts[s]}
            active={filter === s}
            badge={STATE[s].badge}
            onClick={() => setFilter(filter === s ? "all" : s)}
          />
        ))}
      </div>

      {loading ? (
        <div className="grid gap-2">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {clients.length === 0
            ? "კლიენტები ჯერ არ არის."
            : "ამ ფილტრით არავინ იძებნება."}
        </p>
      ) : (
        <ul className="overflow-hidden rounded-xl border bg-card">
          {filtered.map(({ user, sub, state, left }, i) => (
            <li key={user.uid} className={i > 0 ? "border-t" : undefined}>
              {/* The whole row is the link. The old table put a 32px chevron in
                  its own column and made that the only tappable thing. */}
              <Link
                href={`/admin/users/${user.uid}`}
                className="flex items-center gap-3 px-3 py-3 transition-colors hover:bg-muted/50"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">
                  {user.name.trim().slice(0, 2).toUpperCase() || "•"}
                </span>
                {/* The name gets the whole width and the state sits under it.
                    Side by side, a long badge like "გამოწერის გარეშე" ate
                    enough of the row to truncate the names, and a list of
                    "გიორგი ნადი…" is not a list of clients. */}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {user.name}
                  </span>
                  <span className="mt-1 flex min-w-0 items-center gap-1.5">
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                        STATE[state].badge,
                      )}
                    >
                      {STATE[state].label}
                    </span>
                    <span className="truncate font-num text-[11px] text-muted-foreground tabular-nums">
                      {sub?.paidUntil && (
                        <>
                          {state === "past_due" && left !== null
                            ? `${-left} დღე`
                            : formatPaidUntil(sub.paidUntil)}
                          {" · "}
                        </>
                      )}
                      {buildingNames[user.buildingId] ?? "კორპუსის გარეშე"}
                    </span>
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FilterChip({
  label,
  count,
  active,
  badge,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-9 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-transparent bg-foreground text-background"
          : (badge ?? "bg-background text-muted-foreground hover:text-foreground"),
      )}
    >
      {label}
      <span className="ml-1.5 font-num tabular-nums opacity-70">{count}</span>
    </button>
  );
}
