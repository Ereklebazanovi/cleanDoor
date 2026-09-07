"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { formatGeorgianNumericDate } from "@/lib/date";
import { deleteLead, subscribeLeads, type LeadWithId } from "@/lib/leads";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import { subscribeBuildings, type BuildingWithId } from "@/lib/buildings";
import { RequestResolver } from "@/components/admin/RequestResolver";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Which request has its form open. One at a time, like the courier list. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** Show the handled requests too. Off by default: a queue shows what is owed. */
  const [showDone, setShowDone] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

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
      subscribeBuildings(setBuildings),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const { requests, earlyAccess, pendingCount, doneCount } = useMemo(() => {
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
      doneCount: rows.filter((r) => r.done).length,
    };
  }, [leads, users]);

  /**
   * 🧹 A queue shows what is still owed. A handled request kept its place in
   * the list at 60% opacity, so the page grew by one dead row per address for
   * ever and the work sank down it. They are behind a disclosure now: still
   * reachable, never in the way.
   */
  const visibleRequests = showDone
    ? requests
    : requests.filter((r) => !r.done);

  async function onDeleteRequest(lead: LeadWithId) {
    setDeleting(lead.id);
    try {
      await deleteLead(lead.id);
      if (openId === lead.id) setOpenId(null);
      toast.success("მოთხოვნა წაიშალა.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ წაიშალა.");
    } finally {
      setDeleting(null);
    }
  }

  const remaining = Math.max(0, EARLY_BIRD_LIMIT - earlyAccess.length);

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="მოთხოვნები"
        description="ახალი მისამართები, რომლებიც აბონენტებმა ხელით ჩაწერეს, და ადრეული წვდომის მსურველები."
      />

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {/* ── Building requests ──────────────────────────────────────────────
          The half that is actual work. Each row is a person who finished
          registering, cannot be scheduled, and is waiting on an admin. */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-lg">
            ახალი მისამართების მოთხოვნები{" "}
            {!loading && pendingCount > 0 && (
              <span className="ml-1 rounded-full bg-amber-500/15 px-2 py-0.5 align-middle text-xs font-medium text-amber-700 dark:text-amber-400">
                {pendingCount}
              </span>
            )}
          </CardTitle>
          <CardDescription>
            აბონენტის მისამართი სიაში არ იყო და მან ხელით ჩაწერა. დაამატეთ ეს
            მისამართი კორპუსების სიაში, თორემ კურიერი ვერ მივა და გამოწერასაც
            ვერ გაუაქტიურებთ.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="grid gap-2">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : visibleRequests.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              ახალი მისამართის მოთხოვნა არ ფიქსირდება.
            </p>
          ) : (
            <div className="grid gap-2">
              {visibleRequests.map(({ lead, done }) => (
                <div
                  key={lead.id}
                  className={`rounded-lg border p-3 ${
                    done ? "opacity-60" : "border-amber-300 bg-amber-500/5"
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      {/* The address first and at reading size: it is the one
                          thing the admin has to act on, and it used to be the
                          fifth column of a table. */}
                      <p className="font-medium">{lead.address}</p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {lead.name} · {lead.phone || lead.email} ·{" "}
                        {formatGeorgianNumericDate(lead.createdAt)}
                        {done && " · დამატებულია"}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {lead.userId && !done && (
                        <Button
                          className="h-11"
                          variant={openId === lead.id ? "outline" : "default"}
                          onClick={() =>
                            setOpenId(openId === lead.id ? null : lead.id)
                          }
                        >
                          <Building2 className="size-4" />
                          {openId === lead.id ? "დახურვა" : "მისამართის დამატება"}
                        </Button>
                      )}
                      {lead.userId && (
                        <Link
                          href={`/admin/users/${lead.userId}`}
                          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors hover:bg-muted"
                        >
                          აბონენტის პროფილი
                          <ArrowRight className="size-4" />
                        </Link>
                      )}
                      {/* 🗑 For the requests no building will come out of: an
                          address outside the two districts, a duplicate, a
                          test. Confirmed, and the confirmation says what does
                          NOT happen - the account survives - because "delete"
                          next to somebody's name reads worse than it is. */}
                      {!done && (
                        <AlertDialog>
                          <AlertDialogTrigger
                            render={
                              <Button
                                variant="ghost"
                                className="h-11 text-muted-foreground"
                                disabled={deleting === lead.id}
                                aria-label="მოთხოვნის წაშლა"
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            }
                          />
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                წავშალოთ ეს მოთხოვნა?
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                „{lead.address}“ სიიდან გაქრება და აღარავინ
                                შეგახსენებთ მასზე. აბონენტის ანგარიში რჩება,
                                მაგრამ კორპუსის გარეშე: ვიზიტები არ დაიგეგმება,
                                სანამ მისამართს არ დაამატებთ.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>არა</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => onDeleteRequest(lead)}
                              >
                                წაშლა
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}
                    </div>
                  </div>

                  {/* 🏢 The whole job, inline, under the address it is about.
                      It used to be a link to a second screen, from which an
                      admin had to remember the address, retype it on a third,
                      and come back to a fourth. */}
                  {openId === lead.id && lead.userId && (
                    <RequestResolver
                      requestedAddress={lead.address}
                      userId={lead.userId}
                      buildings={buildings}
                      onDone={() => setOpenId(null)}
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* The handled ones, out of the way but never gone. */}
          {!loading && doneCount > 0 && (
            <button
              type="button"
              onClick={() => setShowDone((v) => !v)}
              className="mt-3 text-sm text-muted-foreground underline-offset-2 hover:underline"
            >
              {showDone
                ? "დამუშავებულების დამალვა"
                : `დამუშავებული (${doneCount})`}
            </button>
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
