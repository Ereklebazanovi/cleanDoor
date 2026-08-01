"use client";

import { useEffect, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { formatGeorgianNumericDate } from "@/lib/date";
import {
  LEAD_SOURCE_LABEL,
  subscribeLeads,
  type LeadWithId,
} from "@/lib/leads";
import { Skeleton } from "@/components/ui/skeleton";
// /// //////////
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

export default function AdminLeadsPage() {
  return (
    <AuthGate allow={["admin"]}>
      <Leads />
    </AuthGate>
  );
}

function Leads() {
  const [leads, setLeads] = useState<LeadWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeLeads(
      (list) => {
        setLeads(list);
        setLoading(false);
      },
      (e) => {
        setError(e.message);
        setLoading(false);
      },
    );
    return () => unsubscribe();
  }, []);

  const remaining = Math.max(0, EARLY_BIRD_LIMIT - leads.length);

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="ადრეული წვდომის მსურველები"
        description="მომხმარებლები, რომლებიც ელიან სერვისის გააქტიურებას."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            მსურველები {!loading && `(${leads.length})`}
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
          ) : error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : leads.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              მსურველები ჯერ არ ფიქსირდება.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="[&>th]:text-xs [&>th]:font-medium [&>th]:uppercase [&>th]:tracking-wider [&>th]:text-muted-foreground">
                    <TableHead className="w-0">#</TableHead>
                    <TableHead>სახელი</TableHead>
                    <TableHead>ელ. ფოსტა</TableHead>
                    <TableHead>ტელეფონი</TableHead>
                    <TableHead>მისამართი</TableHead>
                    <TableHead>თარიღი</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.map((lead, i) => {
                    const n = leads.length - i;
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
                        {/* A building request is a job, not just a contact:
                            an admin has to create the building and link the
                            waiting account. Worth telling apart at a glance. */}
                        {lead.source === "building-request" && (
                          <span className="ml-2 whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[0.65rem] font-medium text-amber-700 dark:text-amber-400">
                            {LEAD_SOURCE_LABEL["building-request"]}
                          </span>
                        )}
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
