"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2 } from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { formatGeorgianNumericDate } from "@/lib/date";
import { subscribeLeads, type LeadWithId } from "@/lib/leads";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const EARLY_BIRD_LIMIT = 100;

/**
 * Everything somebody has asked us for, on one screen.
 *
 * 📮 Called "ადრეული წვდომის მსურველები" until 2026-09-07, and the name was
 * the bug. Two completely different things arrive in `leads`: a stranger on the
 * landing page leaving their details, and a REGISTERED CLIENT whose building
 * was not on the list and who is now sitting in the app unable to be served
 * until an admin acts. The second is a job with somebody waiting at the end of
 * it, and it was filed under a heading that reads like a marketing mailing
 * list, so nobody opened it. A founder testing the flow typed "აბაშიძის 5",
 * saw it nowhere, and concluded the address had been thrown away. It had not;
 * it was here, under a name that promised something else.
 *
 * So building requests now come FIRST, with the unanswered ones at the top of
 * those, and the early-access list is the quiet half underneath.
 */
export default function AdminLeadsPage() {
  return (
    <AuthGate allow={["admin"]}>
      <Leads />
    </AuthGate>
  );
}

function Leads() {
  const [leads, setLeads] = useState<LeadWithId[]>([]);
  const [users, setUsers] = useState<UserWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubs = [
      subscribeLeads(
        (list) => {
          setLeads(list);
          setLoading(false);
        },
        (e) => {
          setError(e.message);
          setLoading(false);
        },
      ),
      subscribeUsers(setUsers),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const { requests, earlyAccess, pendingCount } = useMemo(() => {
    /**
     * A request is ANSWERED when the account that made it now has a building.
     *
     * Derived, never stored. The alternative was a `resolved` flag on the lead,
     * which is a second copy of a fact the `users` document already holds and
     * which would be wrong the first time somebody linked an account without
     * remembering to tick it. Nothing to keep in sync, and nothing to migrate.
     */
     const linked = new Set(
      users.filter((u) => u.buildingId).map((u) => u.uid),
    );

    const all = leads.filter((l) => l.source === "building-request");
    const rows = all.map((l) => ({
      lead: l,
      done: !!l.userId && linked.has(l.userId),
    }));
    // Unanswered first; within each half the list is already newest-first.
    rows.sort((a, b) => Number(a.done) - Number(b.done));

    return {
      requests: rows,
      earlyAccess: leads.filter((l) => l.source === "early-access"),
      pendingCount: rows.filter((r) => !r.done).length,
    };
  }, [leads, users]);

  const remaining = Math.max(0, EARLY_BIRD_LIMIT - earlyAccess.length);

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="მოთხოვნები"
        description="მისამართები, რომლებიც კლიენტებმა ხელით ჩაწერეს, და ადრეული წვდომის მსურველები."
      />

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {/* ── Building requests ──────────────────────────────────────────────
          The half that is actual work. Each row is a person who finished
          registering, cannot be scheduled, and is waiting on an admin. */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-lg">
            კორპუსის მოთხოვნები{" "}
            {!loading && pendingCount > 0 && (
              <span className="ml-1 rounded-full bg-amber-500/15 px-2 py-0.5 align-middle text-xs font-medium text-amber-700 dark:text-amber-400">
                {pendingCount} მოლოდინში
              </span>
            )}
          </CardTitle>
          <CardDescription>
            კლიენტის კორპუსი სიაში არ იყო და მისამართი ხელით ჩაწერა. შექმენით
            კორპუსი და მიაბით ანგარიში, თორემ ვიზიტები არ დაიგეგმება.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="grid gap-2">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              კორპუსის მოთხოვნა არ ფიქსირდება.
            </p>
          ) : (
            <div className="grid gap-2">
              {requests.map(({ lead, done }) => (
                <div
                  key={lead.id}
                  className={`flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                    done ? "opacity-60" : "border-amber-300 bg-amber-500/5"
                  }`}
                >
                  <div className="min-w-0">
                    {/* The address first and at reading size: it is the one
                        thing the admin has to act on, and it used to be the
                        fifth column of a table. */}
                    <p className="font-medium">{lead.address}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {lead.name} · {lead.phone || lead.email} ·{" "}
                      {formatGeorgianNumericDate(lead.createdAt)}
                      {done && " · მიბმულია"}
                    </p>
                  </div>
                  {/* Straight to the client's own page, where the building
                      picker is. Creating the building itself is one screen
                      over, and the card below says so. */}
                  {lead.userId && !done && (
                    <Link
                      href={`/admin/users/${lead.userId}`}
                      className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors hover:bg-muted"
                    >
                      ანგარიშის გახსნა
                      <ArrowRight className="size-4" />
                    </Link>
                  )}
                </div>
              ))}
              {pendingCount > 0 && (
                <Link
                  href="/admin/buildings"
                  className="mt-1 inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
                >
                  <Building2 className="size-4" />
                  კორპუსების გვერდი, ახალი კორპუსის დასამატებლად
                </Link>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Early access ───────────────────────────────────────────────────
          The landing form: people with no account at all. Nothing here blocks
          anybody, so it keeps its table and sits underneath. */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            ადრეული წვდომის მსურველები {!loading && `(${earlyAccess.length})`}
          </CardTitle>
          <CardDescription>
            {loading
              ? "იტვირთება…"
              : remaining > 0
                ? `„პირველი 100"-ის ბენეფიტამდე დარჩა ${remaining} ადგილი.`
                : "„პირველი 100“ შევსებულია 🎉"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="grid gap-2">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : earlyAccess.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              მსურველები ჯერ არ ფიქსირდება.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="[&>th]:text-sm [&>th]:font-medium [&>th]:text-muted-foreground">
                    <TableHead className="w-0">#</TableHead>
                    <TableHead>სახელი</TableHead>
                    <TableHead>ელ. ფოსტა</TableHead>
                    <TableHead>ტელეფონი</TableHead>
                    <TableHead>მისამართი</TableHead>
                    <TableHead>თარიღი</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {earlyAccess.map((lead, i) => {
                    const n = earlyAccess.length - i;
                    return (
                      <TableRow key={lead.id}>
                        <TableCell>
                          <span
                            className={
                              n <= EARLY_BIRD_LIMIT
                                ? "inline-block rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground tabular-nums"
                                : "text-muted-foreground tabular-nums"
                            }
                          >
                            {n}
                          </span>
                        </TableCell>
                        <TableCell className="font-medium">
                          {lead.name}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {lead.email}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {lead.phone}
                        </TableCell>
                        <TableCell>{lead.address}</TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {formatGeorgianNumericDate(lead.createdAt)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
