"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  Building2,
  ShoppingBag,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { useAuth } from "@/context/AuthContext";
import { subscribeBuildings } from "@/lib/buildings";
import { subscribeUsers } from "@/lib/users";
import {
  subscribeTodayPickups,
  generateTodayPickups,
  FAIL_REASON_LABEL,
  type PickupWithId,
} from "@/lib/pickups";
import { subscribeAllInventory, type InventoryWithId } from "@/lib/inventory";
import {
  fulfilBagRequest,
  subscribeOpenBagRequests,
  type BagRequestWithId,
} from "@/lib/bagRequests";
import { formatGeorgianDate } from "@/lib/date";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function AdminDashboardPage() {
  return (
    <AuthGate allow={["admin"]}>
      <Dashboard />
    </AuthGate>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 py-5">
        <span className="grid size-11 place-items-center rounded-xl bg-muted text-foreground">
          <Icon className="size-5" />
        </span>
        <div>
          <div className="font-heading text-3xl leading-none tracking-tight tabular-nums">
            {value}
          </div>
          <div className="mt-1.5 text-xs uppercase tracking-wider text-muted-foreground">
            {label}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function Dashboard() {
  const { profile } = useAuth();
  const [buildings, setBuildings] = useState(0);
  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const [userCount, setUserCount] = useState(0);
  const [todayPickups, setTodayPickups] = useState<PickupWithId[]>([]);
  const [genBusy, setGenBusy] = useState(false);
  const [genResult, setGenResult] = useState<string | null>(null);

  useEffect(() => subscribeBuildings((l) => setBuildings(l.length)), []);
  useEffect(
    () =>
      subscribeUsers((l) => {
        // The tile counts clients only; staff accounts are not "customers".
        setUserCount(l.filter((u) => u.role === "user").length);
        setUserNames(Object.fromEntries(l.map((u) => [u.uid, u.name])));
      }),
    [],
  );
  useEffect(() => subscribeTodayPickups(setTodayPickups), []);
  const [inventories, setInventories] = useState<InventoryWithId[]>([]);
  useEffect(() => subscribeAllInventory(setInventories), []);

  const [bagRequests, setBagRequests] = useState<BagRequestWithId[]>([]);
  useEffect(() => subscribeOpenBagRequests(setBagRequests), []);

  async function onFulfilBags(id: string) {
    try {
      await fulfilBagRequest(id);
      toast.success("მონიშნულია მიწოდებულად.");
    } catch {
      toast.error("ვერ შესრულდა. სცადეთ თავიდან.");
    }
  }

  const done = todayPickups.filter((p) => p.status === "done").length;
  const failedToday = todayPickups.filter((p) => p.status === "failed");
  const lowStock = inventories
    .filter((i) => i.bags <= 5)
    .sort((a, b) => a.bags - b.bags);

  async function onGenerate() {
    setGenBusy(true);
    setGenResult(null);
    try {
      const { created, skipped, expired, reminded } =
        await generateTodayPickups();
      // The same run enforces the billing month, so it reports what it found:
      // silence about a lapsed client is how an unpaid month goes unnoticed.
      setGenResult(
        `✅ შეიქმნა ${created}, გამოტოვდა ${skipped}.` +
          (expired ? ` ვადა ამოეწურა: ${expired}.` : "") +
          (reminded ? ` შეხსენება გაეგზავნა: ${reminded}.` : ""),
      );
      toast.success(`დღის ვიზიტები მზადაა: ${created} ახალი.`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "გენერაცია ვერ მოხერხდა.",
      );
    } finally {
      setGenBusy(false);
    }
  }

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="მთავარი"
        description={profile ? `მოგესალმებით, ${profile.name}` : undefined}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile icon={Building2} label="კორპუსი" value={buildings} />
        <StatTile icon={Users} label="კლიენტი" value={userCount} />
        <StatTile
          icon={Truck}
          label={`ვიზიტი · დღეს, ${formatGeorgianDate(new Date())}`}
          value={`${done}/${todayPickups.length}`}
        />
      </div>

      {/* ⚠ Operational alerts: today's failures need attention. */}
      {failedToday.length > 0 && (
        <Card className="mt-6 border-red-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="size-4 text-red-500" />
              დღეს ვერ შესრულდა ({failedToday.length})
            </CardTitle>
            <CardDescription>საჭიროებს ყურადღებას / კონტაქტს.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {failedToday.map((p) => (
              <Link
                key={p.id}
                href={`/admin/users/${p.userId}`}
                className="flex items-center justify-between gap-3 rounded-md border border-red-500/20 bg-red-500/5 px-3 py-2 text-sm transition-colors hover:bg-red-500/10"
              >
                <span className="min-w-0">
                  <span className="font-medium">
                    {userNames[p.userId] ?? "უცნობი"}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    · {p.addressSnapshot || "-"}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-red-600 dark:text-red-400">
                  {p.failReason ? FAIL_REASON_LABEL[p.failReason] : "ვერ შესრულდა"}
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 🛍 Bag requests: clients who pressed the button and are waiting.
          This is the queue that replaced the automatic low-stock alert below,
          which was driven by a per-pickup countdown the founders cancelled.
          A request is an explicit ask, so it is the reliable signal. */}
      {bagRequests.length > 0 && (
        <Card className="mt-6 border-amber-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShoppingBag className="size-4 text-amber-500" />
              პაკეტების მოთხოვნა ({bagRequests.length})
            </CardTitle>
            <CardDescription>
              მიაწოდეთ ახალი შეკვრა უახლოეს ვიზიტთან ერთად, შემდეგ მონიშნეთ
              შესრულებულად.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {bagRequests.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-sm"
              >
                <Link
                  href={`/admin/users/${r.userId}`}
                  className="min-w-0 flex-1 truncate font-medium hover:underline"
                >
                  {userNames[r.userId] ?? "უცნობი"}
                  <span className="ml-2 font-normal text-muted-foreground">
                    {r.addressSnapshot || "-"}
                  </span>
                </Link>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onFulfilBags(r.id)}
                >
                  მიწოდებულია
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 🛍 Low bag stock: plan deliveries with tomorrow's route.
          ⚠️ Legacy. Balances are now only what an admin last set by hand, so
          this list only fires for users topped up from the CRM. The request
          queue above is the live signal. */}
      {lowStock.length > 0 && (
        <Card className="mt-6 border-amber-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShoppingBag className="size-4 text-amber-500" />
              პაკეტების მარაგი იწურება ({lowStock.length})
            </CardTitle>
            <CardDescription>
              მიაწოდეთ ახალი შეკვრა უახლოეს ვიზიტთან ერთად.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {lowStock.map((i) => (
              <Link
                key={i.uid}
                href={`/admin/users/${i.uid}`}
                className="flex items-center justify-between gap-3 rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-sm transition-colors hover:bg-amber-500/10"
              >
                <span className="font-medium">
                  {userNames[i.uid] ?? "უცნობი"}
                </span>
                <span className="shrink-0 text-xs text-amber-600 dark:text-amber-400">
                  დარჩა {i.bags} პაკეტი
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-lg">დღის ვიზიტების გენერაცია</CardTitle>
          <CardDescription>
            ქმნის დღევანდელ ვიზიტებს ყველა აქტიური აბონენტისთვის. ამავე დროს
            ამოწმებს გამოწერების ვადას და აგზავნის შეხსენებებს.
            (მალე ეს პროცესი ავტომატურად შესრულდება ყოველ დილით).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button onClick={onGenerate} disabled={genBusy}>
            {genBusy ? "მიმდინარეობს…" : "დღის ვიზიტების გენერაცია"}
          </Button>
          {genResult && <span className="text-sm">{genResult}</span>}
        </CardContent>
      </Card>
    </div>
  );
}
