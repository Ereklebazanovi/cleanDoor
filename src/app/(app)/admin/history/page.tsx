"use client";

import { useCallback, useEffect, useState } from "react";
import type { QueryDocumentSnapshot } from "firebase/firestore";
import { RefreshCw } from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatGeorgianDayKey, formatTbilisiTime, tbilisiDayKey } from "@/lib/date";
import { getAuditPage, getPeopleNames, type AuditLine } from "@/lib/auditLog";

/**
 * 📜 /admin/history: who did what, and when. See `@/lib/audit`.
 *
 * Read once and on request, never live: the history is consulted, not
 * watched. Three columns and nothing else, because the one question this page
 * answers is "what happened", and it is asked in the middle of a phone call.
 */
export default function AdminHistoryPage() {
  return (
    <AuthGate allow={["admin"]}>
      <History />
    </AuthGate>
  );
}

const DELETED = "წაშლილი ანგარიში";

function History() {
  const [lines, setLines] = useState<AuditLine[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** The first page, again: what "განახლება" does. */
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await getAuditPage();
      const people = await getPeopleNames(
        page.lines.flatMap((l) => [l.actorUid, l.targetUid ?? ""]),
      );
      setLines(page.lines);
      setNames(people);
      setCursor(page.cursor);
    } catch {
      setError("ისტორია ვერ ჩაიტვირთა. სცადეთ თავიდან.");
    } finally {
      setLoading(false);
    }
  }, []);

  async function loadMore() {
    if (!cursor) return;
    setMore(true);
    try {
      const page = await getAuditPage(cursor);
      const people = await getPeopleNames(
        page.lines
          .flatMap((l) => [l.actorUid, l.targetUid ?? ""])
          .filter((uid) => uid && !names.has(uid)),
      );
      setLines((prev) => [...prev, ...page.lines]);
      setNames((prev) => new Map([...prev, ...people]));
      setCursor(page.cursor);
    } catch {
      setError("ისტორია ვერ ჩაიტვირთა. სცადეთ თავიდან.");
    } finally {
      setMore(false);
    }
  }

  useEffect(() => {
    // The page's one read on arrival; `load` sets state only after it awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="ისტორია"
        description="ადმინ პანელში შესრულებული მნიშვნელოვანი მოქმედებები: ვინ, რა და როდის. ჩანაწერის შეცვლა ან წაშლა შეუძლებელია."
      />

      <div className="mb-4 flex justify-end">
        <Button variant="outline" className="h-11" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
          განახლება
        </Button>
      </div>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="grid gap-2 p-4">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : lines.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">ჯერ არაფერი ჩაწერილა.</p>
          ) : (
            <ul className="divide-y">
              {/* Three columns from tablet width up; on a phone the time and
                  the person sit on one line above what was done. */}
              <li className="hidden grid-cols-[9rem_11rem_1fr] gap-4 px-4 py-2 text-xs font-medium text-muted-foreground sm:grid">
                <span>დრო</span>
                <span>ვინ</span>
                <span>მოქმედება</span>
              </li>
              {lines.map((l) => {
                const actor = names.get(l.actorUid) ?? DELETED;
                // A deletion's own line says what happened; naming the
                // account it removed would only read "deleted account" twice.
                const target =
                  l.targetUid && l.action !== "client_deleted"
                    ? `${names.get(l.targetUid) ?? DELETED}: `
                    : "";
                return (
                  <li
                    key={l.id}
                    className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[9rem_11rem_1fr] sm:gap-4"
                  >
                    <span className="font-num text-muted-foreground tabular-nums">
                      {l.at
                        ? `${formatGeorgianDayKey(tbilisiDayKey(l.at))}, ${formatTbilisiTime(l.at)}`
                        : "ახლახან"}
                    </span>
                    <span className="font-medium wrap-break-word">{actor}</span>
                    <span className="wrap-break-word">
                      {target}
                      {l.text}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {!loading && cursor && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" className="h-11" onClick={() => void loadMore()} disabled={more}>
            {more ? "იტვირთება..." : "უფრო ძველი"}
          </Button>
        </div>
      )}
    </div>
  );
}
