"use client";

/**
 * Admin settings: staff management lives here, away from the day-to-day CRM,
 * so role changes are deliberate (searched, chosen, confirmed) and never one
 * accidental click on a customer row.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Search, ShieldCheck, UserCog } from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { useAuth } from "@/context/AuthContext";
import { subscribeUsers, updateUserRole, type UserWithId } from "@/lib/users";
import type { UserRole } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

const ROLE_LABEL: Record<UserRole, string> = {
  user: "აბონენტი",
  courier: "კონსიერჟი",
  admin: "ადმინისტრატორი",
};

export default function AdminSettingsPage() {
  return (
    <AuthGate allow={["admin"]}>
      <Settings />
    </AuthGate>
  );
}

/** One confirmed role change: button + dialog describing the consequence. */
function RoleChangeButton({
  user,
  to,
  variant = "outline",
  onDone,
}: {
  user: UserWithId;
  to: UserRole;
  variant?: "outline" | "ghost";
  onDone?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  const label =
    to === "user" ? "როლის მოხსნა" : `${ROLE_LABEL[to]}ად დანიშვნა`;
  const consequence =
    to === "admin"
      ? "მიიღებს სრულ წვდომას: აბონენტები, კორპუსების მართვა, პერსონალი."
      : to === "courier"
        ? "მიიღებს წვდომას დღის რიგზე და ვიზიტების შესრულებაზე."
        : "დაკარგავს პერსონალის წვდომას და გახდება სტანდარტული აბონენტი.";

  async function run() {
    setBusy(true);
    try {
      await updateUserRole(user.uid, to);
      toast.success(`${user.name}: ახალი როლი „${ROLE_LABEL[to]}".`);
      onDone?.();
    } catch {
      toast.error("როლი ვერ შეიცვალა. სცადეთ თავიდან.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button size="sm" variant={variant} disabled={busy}>
            {label}
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {user.name}: {label}?
          </AlertDialogTitle>
          <AlertDialogDescription>{consequence}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>გაუქმება</AlertDialogCancel>
          <AlertDialogAction onClick={run}>დადასტურება</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Settings() {
  const { firebaseUser } = useAuth();
  const [users, setUsers] = useState<UserWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(
    () =>
      subscribeUsers((l) => {
        setUsers(l);
        setLoading(false);
      }),
    [],
  );

  const staff = useMemo(
    () => users.filter((u) => u.role === "admin" || u.role === "courier"),
    [users],
  );

  // Promote flow: search among clients only, act on an explicit match.
  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [];
    return users
      .filter(
        (u) =>
          u.role === "user" &&
          (u.name.toLowerCase().includes(q) ||
            u.phone.includes(q) ||
            (u.email ?? "").toLowerCase().includes(q)),
      )
      .slice(0, 5);
  }, [users, search]);

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="პარამეტრები"
        description="პერსონალის მართვა და სისტემური წესები."
      />

      {/* ── პერსონალი ── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="size-4 text-muted-foreground" />
            პერსონალი {!loading && `(${staff.length})`}
          </CardTitle>
          <CardDescription>
            ადმინისტრატორები და კონსიერჟები. როლის ცვლილება ყოველთვის
            დადასტურებით სრულდება.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          {loading ? (
            <>
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </>
          ) : staff.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              პერსონალი ჯერ არ არის.
            </p>
          ) : (
            staff.map((u) => {
              const isSelf = u.uid === firebaseUser?.uid;
              return (
                <div
                  key={u.uid}
                  className="flex flex-wrap items-center gap-3 rounded-xl border px-3 py-3"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">
                    {u.name.trim().slice(0, 2).toUpperCase() || "•"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {u.name}
                      {isSelf && (
                        <span className="ml-1 text-xs text-muted-foreground">
                          (თქვენ)
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {ROLE_LABEL[u.role]} · {u.phone || "-"}
                    </p>
                  </div>
                  {!isSelf && (
                    <div className="flex shrink-0 gap-1.5">
                      <RoleChangeButton
                        user={u}
                        to={u.role === "admin" ? "courier" : "admin"}
                      />
                      <RoleChangeButton user={u} to="user" variant="ghost" />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* ── დაწინაურება ── */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <UserCog className="size-4 text-muted-foreground" />
            პერსონალის დამატება
          </CardTitle>
          <CardDescription>
            მოძებნეთ არსებული ანგარიში და მიანიჭეთ შესაბამისი როლი.
            (ახალმა თანამშრომელმა ჯერ სტანდარტული რეგისტრაცია უნდა გაიაროს).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="ძებნა: სახელი, ტელეფონი, ელ. ფოსტა (მინ. 2 სიმბოლო)…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          {search.trim().length >= 2 &&
            (candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                აბონენტი არ მოიძებნა.
              </p>
            ) : (
              candidates.map((u) => (
                <div
                  key={u.uid}
                  className="flex flex-wrap items-center gap-3 rounded-xl border px-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{u.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {u.phone || "-"} · {u.email ?? "-"}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <RoleChangeButton
                      user={u}
                      to="courier"
                      onDone={() => setSearch("")}
                    />
                    <RoleChangeButton
                      user={u}
                      to="admin"
                      onDone={() => setSearch("")}
                    />
                  </div>
                </div>
              ))
            ))}
        </CardContent>
      </Card>

      {/* ── სისტემური წესები ── */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-lg">სისტემური წესები</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm text-muted-foreground">
          <p>
            · სიმჭიდროვის ზღვარი: კორპუსი მომგებიანად ითვლება{" "}
            <span className="font-semibold text-foreground tabular-nums">4</span>{" "}
            აქტიური აბონენტიდან. ზღვრის ცვლილება ამ ეტაპზე დეველოპერთანაა.
          </p>
          <p>
            · გამოწერების მდგომარეობას ცვლის მხოლოდ სერვერი (გადახდის სისტემა),
            ადმინის ეკრანი მას მხოლოდ კითხულობს.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
