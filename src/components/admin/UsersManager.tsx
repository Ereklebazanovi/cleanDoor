"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ChevronRight, Search } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { subscribeUsers, updateUserRole, type UserWithId } from "@/lib/users";
import { getBuildings } from "@/lib/buildings";
import type { UserRole } from "@/types";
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

const ROLES: UserRole[] = ["user", "courier", "admin"];
const ROLE_LABEL: Record<UserRole, string> = {
  user: "მომხმარებელი",
  courier: "კურიერი",
  admin: "ადმინი",
};

export function UsersManager() {
  const { firebaseUser } = useAuth();
  const [users, setUsers] = useState<UserWithId[]>([]);
  const [buildingNames, setBuildingNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "all">("all");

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
        setUsers(list);
        setLoading(false);
      },
      (e) => {
        setError(e.message);
        setLoading(false);
      },
    );
    return () => unsubscribe();
  }, []);

  async function onRoleChange(uid: string, role: UserRole) {
    setSavingUid(uid);
    setError(null);
    try {
      await updateUserRole(uid, role);
      toast.success(`როლი შეიცვალა: ${ROLE_LABEL[role]}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "როლი ვერ შეიცვალა.");
    } finally {
      setSavingUid(null);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.phone.includes(q) ||
        (u.email ?? "").includes(q)
      );
    });
  }, [users, search, roleFilter]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          მომხმარებლები {!loading && `(${filtered.length}/${users.length})`}
        </CardTitle>
        <CardDescription>როლების მართვა (user / courier / admin).</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="ძებნა: სახელი, ტელეფონი, ელფოსტა…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          <div className="flex gap-1.5">
            {(["all", ...ROLES] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  roleFilter === r
                    ? "border-transparent bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {r === "all" ? "ყველა" : ROLE_LABEL[r]}
              </button>
            ))}
          </div>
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
            {users.length === 0
              ? "მომხმარებლები ჯერ არ არის."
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
                  <TableHead>როლი</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((u) => {
                  const isSelf = u.uid === firebaseUser?.uid;
                  return (
                    <TableRow key={u.uid}>
                      <TableCell className="font-medium">
                        <span className="flex items-center gap-2.5">
                          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">
                            {u.name.trim().slice(0, 2).toUpperCase() || "•"}
                          </span>
                          <span className="min-w-0">
                            {u.name}
                            {isSelf && (
                              <span className="ml-1 text-xs text-muted-foreground">
                                (თქვენ)
                              </span>
                            )}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {u.phone}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {buildingNames[u.buildingId] ?? "-"}
                      </TableCell>
                      <TableCell>
                        <select
                          aria-label={`${u.name}: როლი`}
                          value={u.role}
                          disabled={isSelf || savingUid === u.uid}
                          onChange={(e) =>
                            onRoleChange(u.uid, e.target.value as UserRole)
                          }
                          className="h-9 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABEL[r]}
                            </option>
                          ))}
                        </select>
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
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
