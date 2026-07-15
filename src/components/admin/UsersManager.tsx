"use client";

/**
 * Clients list (role = 'user' only). Staff accounts (couriers/admins) are
 * managed separately in /admin/settings, so an admin browsing customers never
 * accidentally touches roles here.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import { getBuildings } from "@/lib/buildings";
import { Input } from "@/components/ui/input";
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

export function UsersManager() {
  const [clients, setClients] = useState<UserWithId[]>([]);
  const [buildingNames, setBuildingNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    getBuildings()
      .then((list) =>
        setBuildingNames(Object.fromEntries(list.map((b) => [b.id, b.name]))),
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeUsers(
      (list) => {
        setClients(list.filter((u) => u.role === "user"));
        setLoading(false);
      },
      (e) => {
        setError(e.message);
        setLoading(false);
      },
    );
    return () => unsubscribe();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.phone.includes(q) ||
        (u.email ?? "").includes(q) ||
        (buildingNames[u.buildingId] ?? "").toLowerCase().includes(q),
    );
  }, [clients, search, buildingNames]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          კლიენტები {!loading && `(${filtered.length}/${clients.length})`}
        </CardTitle>
        <CardDescription>
          ძებნა სახელით, ტელეფონით, ელფოსტით ან კორპუსით.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="ძებნა…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>

        {loading ? (
          <div className="grid gap-2">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {clients.length === 0
              ? "კლიენტები ჯერ არ არის."
              : "ძებნას შედეგი არ აქვს."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="[&>th]:text-xs [&>th]:font-medium [&>th]:uppercase [&>th]:tracking-wider [&>th]:text-muted-foreground">
                  <TableHead>სახელი</TableHead>
                  <TableHead>ტელეფონი</TableHead>
                  <TableHead>კორპუსი</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((u) => (
                  <TableRow key={u.uid}>
                    <TableCell className="font-medium">
                      <span className="flex items-center gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">
                          {u.name.trim().slice(0, 2).toUpperCase() || "•"}
                        </span>
                        {u.name}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {u.phone}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {buildingNames[u.buildingId] ?? "-"}
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/admin/users/${u.uid}`}
                        aria-label={`${u.name}: დეტალები`}
                        className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <ChevronRight className="size-4" />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
