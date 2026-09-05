"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  Building2,
  ShoppingBag,
  Truck,
  Users,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { StatTile } from "@/components/app-shell/StatTile";
import { useAuth } from "@/context/AuthContext";
import { subscribeBuildings, isBuildingLive } from "@/lib/buildings";
import {
  subscribeAllSubscriptions,
  type SubscriptionWithId,
} from "@/lib/subscriptions";
import { billingStateOf, isCollectable } from "@/lib/billingState";
import { useSettings } from "@/context/SettingsContext";
import { subscribeUsers, type UserWithId } from "@/lib/users";
import {
  subscribeTodayPickups,
  generateTodayPickups,
  FAIL_REASON_LABEL,
  type PickupWithId,
} from "@/lib/pickups";
import {
  cancelBagRequest,
  subscribeOpenBagRequests,
  type BagRequestWithId,
} from "@/lib/bagRequests";
import { formatGeorgianDate } from "@/lib/date";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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

/**
 * How long a package request has been sitting.
 *
 * The one number an admin can act on now that handing the packages over is
 * the courier's. One or two days is the service working: the request came in
 * after this morning's round and goes out on the next. A week means the client
 * is getting no visits at all, and the fix for that is a phone call.
 */
function waitingLabel(createdAt: string): string {
  const days = Math.floor(
    (Date.now() - new Date(createdAt).getTime()) / 86_400_000,
  );
  return days < 1 ? "დღეს მოვიდა" : `${days} დღეა ელოდება`;
}

function Dashboard() {
  const { profile } = useAuth();
  const { renewalNoticeDays } = useSettings();
  const [buildingList, setBuildingList] = useState<
    { id: string; name: string; live: boolean }[]
  >([]);
  const [clients, setClients] = useState<UserWithId[]>([]);
  const [subs, setSubs] = useState<SubscriptionWithId[]>([]);
  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const [todayPickups, setTodayPickups] = useState<PickupWithId[]>([]);
  const [genBusy, setGenBusy] = useState(false);
  const [genResult, setGenResult] = useState<string | null>(null);

  useEffect(
    () =>
      subscribeBuildings((l) =>
        setBuildingList(
          l.map((b) => ({ id: b.id, name: b.name, live: isBuildingLive(b) })),
        ),
      ),
    [],
  );
  useEffect(() => subscribeAllSubscriptions((l) => setSubs(l)), []);
  useEffect(
    () =>
      subscribeUsers((l) => {
        // The tile counts clients only; staff accounts are not "customers".
        setClients(l.filter((u) => u.role === "user"));
        setUserNames(Object.fromEntries(l.map((u) => [u.uid, u.name])));
      }),
    [],
  );
  useEffect(() => subscribeTodayPickups(setTodayPickups), []);

  const [bagRequests, setBagRequests] = useState<BagRequestWithId[]>([]);
  useEffect(() => subscribeOpenBagRequests(setBagRequests), []);

  /**
   * Which request is waiting to be voided. One dialog for the whole list
   * rather than one per row, matching /admin/money: at a hundred requests that
   * would be a hundred portals mounted to confirm a single act.
   */
  const [bagTarget, setBagTarget] = useState<BagRequestWithId | null>(null);

  async function onCancelBags(id: string) {
    try {
      await cancelBagRequest(id);
      toast.success("მოთხოვნა გაუქმდა.");
    } catch {
      toast.error("ვერ შესრულდა. სცადეთ თავიდან.");
    }
  }

  /**
   * The whole of an admin's daily work, as three numbers.
   *
   * 🧭 The dashboard showed state: five buildings, three clients, 0/0 visits.
   * All true, none of it an instruction, and a founder who opened it had to
   * work out what any of it asked of them. These are the only three things
   * anybody does in this panel, so they are what it opens with.
   */
  const todo = useMemo(() => {
    const byUid = new Map(subs.map((s) => [s.uid, s]));
    const live = new Set(buildingList.filter((b) => b.live).map((b) => b.id));

    let toCollect = 0;
    // Waiting neighbours per CLOSED building: the number that decides whether
    // opening it is worth a courier's walk.
    const waiting = new Map<string, number>();
    for (const u of clients) {
      const sub = byUid.get(u.uid);
      const state = billingStateOf(sub, { noticeDays: renewalNoticeDays });
      if (isCollectable(state, live.has(u.buildingId))) toCollect++;
      if (u.buildingId && !live.has(u.buildingId)) {
        waiting.set(u.buildingId, (waiting.get(u.buildingId) ?? 0) + 1);
      }
    }

    const fullest = [...waiting.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      toCollect,
      building: fullest
        ? {
            name:
              buildingList.find((b) => b.id === fullest[0])?.name ?? "კორპუსი",
            waiting: fullest[1],
          }
        : null,
    };
  }, [clients, subs, buildingList, renewalNoticeDays]);

  const done = todayPickups.filter((p) => p.status === "done").length;
  const failedToday = todayPickups.filter((p) => p.status === "failed");

  async function onGenerate() {
    setGenBusy(true);
    setGenResult(null);
    try {
      const { created, skipped, expired, reminded, withdrawn, texted } =
        await generateTodayPickups();
      // The same run enforces the billing month, so it reports what it found:
      // silence about a lapsed client is how an unpaid month goes unnoticed.
      //
      // `texted` is reported separately from `reminded` on purpose: the gap
      // between them is the number of clients we believed we had warned and had
      // not, because their number was unusable or the gateway refused.
      // "შეიქმნა 0, გამოტოვებულია 0" is the truth and tells a human nothing.
      // Zero created is the healthy answer once the schedule has already run,
      // and zero of everything means there is nobody to visit at all. Both
      // read as a fault unless the sentence says which one happened.
      const nothingAtAll =
        created === 0 && skipped === 0 && expired === 0 && reminded === 0;
      setGenResult(
        nothingAtAll
          ? "აქტიური გამოწერა არავის აქვს, ამიტომ ვიზიტი არ დაგეგმილა."
          : created === 0
            ? `დღე უკვე აწყობილია: ${skipped} ვიზიტი ადგილზეა.`
            : `დაემატა ${created} ვიზიტი.` +
              (skipped ? ` უკვე არსებობდა: ${skipped}.` : "") +
              (expired ? ` ვადა ამოეწურა: ${expired}.` : "") +
              (reminded ? ` შეხსენება გაეგზავნა: ${reminded}.` : "") +
              (withdrawn ? ` გაუქმდა (პაუზა/ვადა): ${withdrawn}.` : "") +
              (texted ? ` SMS: ${texted}.` : ""),
      );
      toast.success("შემოწმება დასრულდა.");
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

      {/* 🧭 What to do now, before any numbers.

          Each row is a job, a count and a link to the screen that finishes
          it. When there is nothing, it says so in one sentence instead of
          leaving three zeroes to be interpreted. */}
      <div className="mb-6 grid gap-2">
        {todo.toCollect === 0 && !todo.building && failedToday.length === 0 ? (
          <p className="rounded-lg border bg-card px-4 py-4 text-sm text-muted-foreground">
            დღეს გასაკეთებელი არაფერია.
          </p>
        ) : (
          <>
            {todo.toCollect > 0 && (
              <Link
                href="/admin/money"
                className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3.5 transition-colors hover:bg-muted/50"
              >
                <span className="text-sm">
                  <span className="font-num text-lg font-semibold tabular-nums">
                    {todo.toCollect}
                  </span>{" "}
                  კლიენტს გადახდა არ აქვს ჩაწერილი
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">ფული</span>
              </Link>
            )}
            {todo.building && (
              <Link
                href="/admin/buildings"
                className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3.5 transition-colors hover:bg-muted/50"
              >
                <span className="min-w-0 text-sm">
                  „{todo.building.name}“-ში{" "}
                  <span className="font-num font-semibold tabular-nums">
                    {todo.building.waiting}
                  </span>{" "}
                  მეზობელი ელოდება
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  კორპუსები
                </span>
              </Link>
            )}
            {failedToday.length > 0 && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3.5 text-sm">
                დღეს{" "}
                <span className="font-num font-semibold tabular-nums">
                  {failedToday.length}
                </span>{" "}
                ვიზიტი ვერ შესრულდა. სია ქვემოთაა.
              </p>
            )}
          </>
        )}
      </div>

      {/* Three across even on a phone. Stacked, these three numbers filled a
          screen and a half before the admin reached a single thing they could
          act on. */}
      <div className="grid grid-cols-3 gap-3">
        <StatTile icon={Building2} label="კორპუსი" value={buildingList.length} />
        <StatTile icon={Users} label="კლიენტი" value={clients.length} />
        <StatTile
          icon={Truck}
          label={`დღეს შესრულდა · ${formatGeorgianDate(new Date())}`}
          value={`${done}/${todayPickups.length}`}
        />
      </div>

      {/* 🈳 What zero means, said out loud.

          Every tile above reads "0" until somebody is actually paying, and a
          screen of zeroes looks broken rather than empty. The developer who
          built this could not tell the difference on his own product; a
          founder has no chance. One sentence removes the whole question. */}
      {todayPickups.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          {clients.length === 0
            ? "ჯერ არცერთი კლიენტი არ დარეგისტრირებულა."
            : "დღეს ვიზიტი არ არის დაგეგმილი, რადგან არავის აქვს გადახდილი გამოწერა. გადახდის ჩაწერის შემდეგ ვიზიტები ავტომატურად გაჩნდება."}
        </p>
      )}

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
          A request is an explicit ask, so it is the reliable signal.

          ⚠️ VISIBILITY, not an action, since 2026-09-06. The button here used
          to close a request and text the client that a courier was on the way
          with their packages, pressed by an admin at a desk with nobody
          carrying anything. Handing them over happens at a door, so it moved
          to `/staff`, where the person at that door is standing.

          What is left is the question an admin can actually answer: has one of
          these been sitting too long. A request outlives the day when the
          client has no visits to receive it on (paused, or the paid month ran
          out), and the only cure for that is a phone call. */}
      {bagRequests.length > 0 && (
        <Card className="mt-6 border-amber-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShoppingBag className="size-4 text-amber-500" />
              პაკეტების მოთხოვნა ({bagRequests.length})
            </CardTitle>
            <CardDescription>
              შეკვრას ასისტენტი აბარებს უახლოეს ვიზიტზე და თვითონვე ნიშნავს
              ჩაბარებულად. თუ მოთხოვნა დიდხანს ჩერდება, კლიენტს ვიზიტი არ აქვს:
              დაურეკეთ ან გააუქმეთ.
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
                <span className="shrink-0 text-xs text-muted-foreground">
                  {waitingLabel(r.createdAt)}
                </span>
                {/* Quiet on purpose. It voids a request rather than completing
                    one, so it must never look like the way to finish the job:
                    an admin reaching for it out of habit would delete the only
                    thing telling the courier to carry packages tomorrow. */}
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0 text-muted-foreground"
                  onClick={() => setBagTarget(r)}
                >
                  გაუქმება
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* ⚠️ A "low bag stock" list used to sit here and it has been deleted.
          It ranked clients by a balance that stopped being maintained when the
          founders cancelled exact bag counting on 2026-07-19: nothing
          decrements it, so it only ever showed the number an admin last typed,
          and for everyone else it read "დარჩა 0 პაკეტი" forever. An alert that
          is wrong every morning trains the admin to ignore alerts.

          The request queue above replaces it and is a real signal: a client
          pressed a button because they are running out. */}

      {/* ⏰ Since 10 August 2026 this runs itself at 08:00, so the card had to
          stop describing itself as the way the day gets made. Left in place as
          a repair tool, and worded so nobody feels obliged to press it: an
          admin who believes the service depends on their morning click is an
          admin who cannot take a day off. "შეიქმნა 0" is the healthy answer
          now, which is exactly backwards from what it used to mean. */}
      {/* Demoted to a footnote on 2026-09-05. It was the largest card on the
          founders' main screen and it is the one thing they never need: the
          day builds itself at 08:00. A prominent button implies a duty, and
          an admin who believes the service depends on their morning click is
          an admin who cannot take a day off. */}
      <div className="mt-10 border-t pt-4">
        <p className="text-xs text-muted-foreground">
          ტექნიკური. დღის ვიზიტები ავტომატურად იქმნება ყოველ დილას 08:00-ზე.
          ეს ღილაკი მხოლოდ მაშინაა საჭირო, თუ დილის გაშვება რაიმე მიზეზით
          ჩავარდა.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={onGenerate}
            disabled={genBusy}
          >
            {genBusy ? "მიმდინარეობს…" : "დღის ხელახლა აწყობა"}
          </Button>
          {genResult && (
            <span className="text-xs text-muted-foreground">{genResult}</span>
          )}
        </div>
      </div>

      <AlertDialog
        open={bagTarget !== null}
        onOpenChange={(open) => {
          if (!open) setBagTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>გავაუქმოთ მოთხოვნა?</AlertDialogTitle>
            <AlertDialogDescription>
              {bagTarget && (
                <>
                  „{userNames[bagTarget.userId] ?? "კლიენტი"}“-ის მოთხოვნა
                  წაიშლება და ასისტენტს აღარ გამოუჩნდება. კლიენტს შეტყობინება
                  არ ეგზავნება და უკან აღდგენა შეუძლებელია. გამოიყენეთ მაშინ,
                  როცა ჩაბარება ვერ მოხერხდება: მაგალითად, კლიენტი პაუზაზეა და
                  ვიზიტები შეჩერებული აქვს.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>არა</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (bagTarget) void onCancelBags(bagTarget.id);
              }}
            >
              წაშლა
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
