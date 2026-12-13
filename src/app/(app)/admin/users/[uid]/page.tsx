//users/[uid]/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  XCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { BrandLoader } from "@/components/app-shell/BrandLoader";
import { AccessEditor } from "@/components/AccessEditor";
import { ACCESS_COPY } from "@/lib/access";
import {
  deleteClientAccount,
  ROLE_LABEL,
  subscribeUser,
  updateUserBuilding,
  type UserWithId,
} from "@/lib/users";
import {
  CARD_MONTH_NOT_REVERSIBLE,
  creditDays,
  reverseLastPayment,
  runSubscriptionAction,
  subscribeCredits,
  subscribeSubscription,
  useCardPayments,
  type SubscriptionCreditWithId,
} from "@/lib/subscriptions";
import {
  CREDIT_MAX_DAYS,
  CYCLE_DAYS,
  daysLeft,
  resumedPaidUntil,
  effectiveStatus,
  formatPaidUntil,
  isCreditDays,
  planLabel,
  serviceStartsOn,
  type CreditReason,
} from "@/lib/billing";
import {
  formatGeorgianDate,
  formatGeorgianDayKey,
  formatGeorgianDayKeyFrom,
  formatTbilisiTime,
  tbilisiDayKey,
} from "@/lib/date";
import { subscribeMyPickups, FAIL_REASON_LABEL, type PickupWithId } from "@/lib/pickups";
import {
  getBuildings,
  isBuildingLive,
  type BuildingWithId,
} from "@/lib/buildings";
import {
  subscribeBuildingRequestFor,
  type LeadWithId,
} from "@/lib/leads";
import {
  subscribeUserProblemReports,
  type ProblemReportWithId,
} from "@/lib/problemReports";
import type { Subscription, SubscriptionStatus } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Section } from "@/components/app-shell/Section";
import { CardPayments } from "@/components/admin/CardPayments";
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

const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  active: "აქტიური",
  paused: "შეჩერებული",
  past_due: "ვადა ამოიწურა",
  canceled: "გაუქმებული",
};

/** 🎁 Why days were given back, as the admin chose it. */
const CREDIT_REASON_LABEL: Record<CreditReason, string> = {
  missed_visit: "კურიერი ვერ მივიდა",
  other: "სხვა",
};

const STATUS_CLASS: Record<SubscriptionStatus, string> = {
  active: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  paused: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  past_due: "bg-red-500/15 text-red-600 dark:text-red-400",
  canceled: "bg-muted text-muted-foreground",
};

export default function AdminUserDetailPage() {
  return (
    <AuthGate allow={["admin"]}>
      <UserDetail />
    </AuthGate>
  );
}

function UserDetail() {
  const { uid } = useParams<{ uid: string }>();
  const router = useRouter();

  const [user, setUser] = useState<UserWithId | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [pickups, setPickups] = useState<PickupWithId[]>([]);
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  /** The address they typed at registration, when their building was missing. */
  const [request, setRequest] = useState<LeadWithId | null>(null);
  const [renewing, setRenewing] = useState(false);
  /**
   * 💳 Card payments on: the month normally arrives by itself, and the manual
   * record below is for a bank transfer only. See `/admin/money`.
   */
  const cardOn = useCardPayments()?.enabled === true;
  /**
   * 💳 `lastPaymentAt` at the moment the payment dialog OPENED: what the admin
   * was looking at when they decided. Sent with the payment so that one
   * recorded by somebody else in the meantime is refused, not doubled.
   */
  const [seenPaymentAt, setSeenPaymentAt] = useState<string | null>(null);
  const [reversing, setReversing] = useState(false);
  /**
   * 🎁 Days given back to this client, newest first, and the two fields of
   * the "დღეების დამატება" dialog. The days field is kept as typed (a string)
   * so an emptied box stays empty instead of snapping to a number.
   */
  const [credits, setCredits] = useState<SubscriptionCreditWithId[]>([]);
  const [reports, setReports] = useState<ProblemReportWithId[]>([]);
  const [creditInput, setCreditInput] = useState("1");
  const [creditReason, setCreditReason] = useState<CreditReason>("missed_visit");
  const [crediting, setCrediting] = useState(false);
  /** 🗑 The email typed into the delete dialog, and the request in flight. */
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    getBuildings()
      .then(setBuildings)
      .catch(() => {});
  }, []);

  const buildingNames = useMemo(
    () => Object.fromEntries(buildings.map((b) => [b.id, b.name])),
    [buildings],
  );
  /** Which buildings are open, so "no subscription" can say WHY. */
  const openBuildings = useMemo(
    () => new Set(buildings.filter(isBuildingLive).map((b) => b.id)),
    [buildings],
  );

  /**
   * Can a month actually be sold to this person right now?
   *
   * The same two conditions /api/subscription enforces server-side: they are
   * linked to a building, and that building is open. Derived here so the
   * button agrees with the server instead of discovering it by being pressed.
   *
   * Waits for the buildings to load rather than assuming the worst, otherwise
   * the button flickers from disabled to enabled on every page open.
   */
  const servable =
    buildings.length > 0 &&
    !!user?.buildingId &&
    openBuildings.has(user.buildingId);

  /**
   * 🏢 Attach this client to a building, or detach them.
   *
   * The end of the "my building is not on the list" road. Until this existed
   * the address they typed reached an admin as a lead, an admin could create
   * the building, and then nothing: the account stayed unlinked and the daily
   * generator skipped it without saying so.
   *
   * Not behind a confirmation. It writes one field, it is visible on the same
   * line the moment it lands, and picking again undoes it.
   */
  async function onLinkBuilding(buildingId: string) {
    if (!uid) return;
    // ⚠️ Moving a paying client off an open building stops their visits from
    // the next morning, and the days they paid for run out unserved. One
    // stray pick in a dropdown did that silently (audit A-04), so it asks.
    // A native confirm: the select is controlled, so cancelling leaves it on
    // the building it was on.
    const target = buildings.find((b) => b.id === buildingId);
    const status = sub ? effectiveStatus(sub) : null;
    if (
      (status === "active" || status === "paused") &&
      !(target && isBuildingLive(target)) &&
      !window.confirm(
        `„${user?.name ?? ""}“-ს გადახდილი გამოწერა აქვს. ${
          target ? "ეს კორპუსი ჯერ დახურულია, ამიტომ" : "კორპუსის გარეშე"
        } ვიზიტები ხვალიდან შეწყდება, გადახდილი დღეები კი არ დაბრუნდება. გავაგრძელოთ?`,
      )
    ) {
      return;
    }
    setLinking(true);
    try {
      const name = buildings.find((b) => b.id === buildingId)?.name;
      await updateUserBuilding(uid, buildingId || null, name ?? null);
      toast.success(
        name ? `მიება: ${name}` : "კორპუსი მოიხსნა.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შეინახა.");
    } finally {
      setLinking(false);
    }
  }

  useEffect(() => {
    if (!uid) return;
    const unsubs = [
      subscribeUser(uid, (u) => {
        setUser(u);
        setLoadingUser(false);
      }),
      subscribeSubscription(uid, setSub),
      subscribeMyPickups(uid, setPickups),
      subscribeBuildingRequestFor(uid, setRequest),
      subscribeCredits(uid, setCredits, () => {}),
      subscribeUserProblemReports(uid, setReports, () => {}),
    ];
    return () => unsubs.forEach((u) => u());
  }, [uid]);

  const stats = useMemo(() => {
    const done = pickups.filter((p) => p.status === "done").length;
    const failed = pickups.filter((p) => p.status === "failed").length;
    return { done, failed, total: pickups.length };
  }, [pickups]);

  /**
   * 💳 Record a received payment: one prepaid month, added to whatever is left.
   *
   * This is the launch billing flow, not a debug shortcut. Under Plan B the
   * client pays by TBC link or transfer and nothing tells the app about it, so
   * an admin confirms it here. `subscribe` opens a first month, `renew` extends
   * an existing one; both land on the same `paidUntil` arithmetic server-side.
   */
  async function onRecordPayment() {
    if (!uid) return;
    setRenewing(true);
    try {
      const updated = await runSubscriptionAction(
        sub ? "renew" : "subscribe",
        uid,
        { expectLastPaymentAt: seenPaymentAt },
      );
      toast.success(
        updated.paidUntil
          ? `თვე ჩაირიცხა. ვადა: ${formatPaidUntil(updated.paidUntil)}.`
          : "თვე ჩაირიცხა.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
    } finally {
      setRenewing(false);
    }
  }

  /**
   * ⏪ Undo the last recorded payment.
   *
   * Exists because recording one is the most repeated act in the product and
   * had no undo at all: a wrong row clicked meant editing the database by
   * hand. It restores the exact prior state rather than subtracting a month,
   * and the server allows it once per payment, so a double-click is harmless.
   */
  async function onReversePayment() {
    if (!uid) return;
    setReversing(true);
    try {
      const restored = await reverseLastPayment(uid);
      toast.success(
        restored?.paidUntil
          ? `გადახდა გაუქმდა. ვადა დაბრუნდა: ${formatPaidUntil(restored.paidUntil)}.`
          : "გადახდა გაუქმდა. გამოწერა მოიხსნა.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
    } finally {
      setReversing(false);
    }
  }

  /**
   * 🎁 Give days back, typically for a visit the courier did not make. The
   * server decides what they are added to (see `applyCredit`); the new date
   * and the credit's line below arrive through the live listeners, which is
   * all the confirmation this needs.
   */
  async function onCredit() {
    const days = Number(creditInput);
    if (!uid || !isCreditDays(days)) return;
    setCrediting(true);
    try {
      await creditDays(uid, days, creditReason);
      toast.success(`დაემატა ${days} დღე.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
    } finally {
      setCrediting(false);
    }
  }

  /**
   * 🗑 Delete the account (see `/api/users/delete`). Back to the list after:
   * this page is about somebody who no longer exists.
   */
  async function onDeleteAccount() {
    if (!uid) return;
    setDeleting(true);
    try {
      await deleteClientAccount(uid, deleteEmail);
      router.replace("/admin/users");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შესრულდა.");
      setDeleting(false);
    }
  }

  if (loadingUser) {
    return <BrandLoader />;
  }

  if (!user) {
    return (
      <div className="p-8">
        <p className="text-sm text-muted-foreground">
          აბონენტი არ მოიძებნა.
        </p>
        <Link
          href="/admin/users"
          className="mt-4 inline-flex items-center gap-1 text-sm text-primary hover:underline"
        >
          <ArrowLeft className="size-4" /> უკან სიაში
        </Link>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8">
      {/* Back follows the browser history: works whether the admin arrived
          from the dashboard alert, the density page, or the clients list. */}
      <button
        type="button"
        onClick={() => router.back()}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> უკან
      </button>

      <div className="mb-6 flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-primary font-heading text-lg text-primary-foreground">
          {user.name.trim().slice(0, 2).toUpperCase() || "•"}
        </span>
        <div className="min-w-0">
          <h1 className="truncate font-heading text-2xl tracking-tight">
            {user.name}
          </h1>
          <span className="mt-1 inline-block rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
            {ROLE_LABEL[user.role]}
          </span>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 lg:gap-x-8">
        {/* Profile */}
        <Section title="პროფილი" className="mt-6 lg:mt-0">
          <div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">ტელეფონი</dt>
              <dd>{user.phone || "-"}</dd>
              <dt className="text-muted-foreground">ელფოსტა</dt>
              <dd>{user.email ?? "-"}</dd>
              <dt className="text-muted-foreground">კორპუსი</dt>
              <dd>
                {/* 🏢 A control and not a label, since 2026-09-07. Read-only
                    text here was the dead end of the whole "my building is not
                    on the list" flow: an admin could see the account had no
                    building and could create the building it was waiting for,
                    but had no way to put the two together. */}
                {user.role === "user" ? (
                  <select
                    aria-label="კორპუსი"
                    value={user.buildingId || ""}
                    disabled={linking}
                    onChange={(e) => onLinkBuilding(e.target.value)}
                    className={`h-9 w-full max-w-xs rounded-md border bg-background px-2 text-sm ${
                      user.buildingId ? "" : "border-amber-300 text-amber-700"
                    }`}
                  >
                    <option value="">მიბმული არ არის</option>
                    {buildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                        {isBuildingLive(b) ? "" : " (დახურული)"}
                      </option>
                    ))}
                  </select>
                ) : (
                  (buildingNames[user.buildingId] ?? "-")
                )}
              </dd>
              <dt className="text-muted-foreground">მისამართი</dt>
              <dd>{user.address || "-"}</dd>
            </dl>
            {/* What they typed at registration, which is the only clue an
                admin has about WHICH building to create for them. Shown right
                under the picker so the two are read together. */}
            {user.role === "user" && !user.buildingId && request && (
              <p className="mt-3 rounded-md border border-amber-300 bg-amber-500/5 px-3 py-2 text-sm">
                აბონენტმა ეს მისამართი ხელით ჩაწერა:{" "}
                <span className="font-medium">{request.address}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  დაამატეთ ეს მისამართი კორპუსების სიაში და აირჩიეთ ზემოთ, რომ
                  სერვისი გაუაქტიურდეს. ერთი ნაბიჯით იგივე კეთდება{" "}
                  <Link href="/admin/leads" className="underline">
                    მოთხოვნების გვერდზე
                  </Link>
                  .
                </span>
              </p>
            )}
            {/* 🔑 Under the address it belongs with. An admin can fill it in
                during a phone call for a client who registered before it
                was asked, and correct a code the courier found wrong. */}
            {user.role === "user" && (
              <div className="mt-5 border-t pt-4">
                <p className="mb-3 text-sm font-medium">{ACCESS_COPY.title}</p>
                <AccessEditor uid={uid} access={user.access} idPrefix="admin-access" />
              </div>
            )}
          </div>
        </Section>

        {/* Subscription */}
        <Section title="გამოწერა">
          <div>
            {sub ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-muted-foreground">სტატუსი</dt>
                <dd>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASS[effectiveStatus(sub)]}`}
                  >
                    {STATUS_LABEL[effectiveStatus(sub)]}
                  </span>
                </dd>
                <dt className="text-muted-foreground">ვადა</dt>
                <dd className="tabular-nums">
                  {sub.paidUntil ? (
                    (() => {
                      // ⏸ Paused: the date the client gets on resuming, pause
                      // credit included, the one their portal shows. The
                      // stored `paidUntil` read as days lost (audit F-02).
                      const paused = effectiveStatus(sub) === "paused";
                      const shown = paused
                        ? (resumedPaidUntil(sub) ?? sub.paidUntil)
                        : sub.paidUntil;
                      const left = daysLeft({ ...sub, paidUntil: shown });
                      return (
                        <>
                          {formatPaidUntil(shown)}
                          <span className="ml-2 text-muted-foreground">
                            {left === null
                              ? null
                              : left > 0
                                ? `${left} დღე${paused ? ", პაუზის დღეების ჩათვლით" : ""}`
                                : `${-left} დღის წინ ამოიწურა`}
                          </span>
                        </>
                      );
                    })()
                  ) : (
                    "-"
                  )}
                </dd>
                {sub.pausedAt && (
                  <>
                    <dt className="text-muted-foreground">პაუზა დაიწყო</dt>
                    <dd>{formatPaidUntil(sub.pausedAt)}</dd>
                  </>
                )}
                {/* A client on their way out. Worth surfacing: they still get
                    visits, so nothing looks wrong anywhere else until the month
                    ends and they are simply gone. */}
                {sub.cancelAtPeriodEnd && (
                  <>
                    <dt className="text-muted-foreground">გაუქმება</dt>
                    <dd className="text-amber-700">
                      აღარ განახლდება
                      {sub.paidUntil &&
                        ` · ${formatPaidUntil(
                          effectiveStatus(sub) === "paused"
                            ? (resumedPaidUntil(sub) ?? sub.paidUntil)
                            : sub.paidUntil,
                        )}`}
                    </dd>
                  </>
                )}
                <dt className="text-muted-foreground">გეგმა</dt>
                <dd>{planLabel(sub.planId)}</dd>
                <dt className="text-muted-foreground">გადახდილი თვე</dt>
                <dd className="tabular-nums">{sub.paidMonths}</dd>
                <dt className="text-muted-foreground">ბოლო გადახდა</dt>
                <dd>
                  {sub.lastPaymentAt ? formatPaidUntil(sub.lastPaymentAt) : "-"}
                </dd>
                {/* 💳 How the LAST month arrived, from `lastPaymentVia`.
                    This read `tbcRecurringId` and called everything that was
                    not a mock "ბარათი მიბმულია, ავტომატური განახლება", which
                    nothing in the product does: card payments are one month
                    at a time, no card is stored. Documents from before card
                    payments have no `lastPaymentVia` and were all recorded by
                    hand or rehearsed. */}
                <dt className="text-muted-foreground">გადახდა</dt>
                <dd>
                  {sub.lastPaymentVia === "card" ? (
                    <>
                      ბარათით (Flitt)
                      {sub.lastPaymentRef && (
                        <span className="ml-2 font-mono text-xs text-muted-foreground">
                          {sub.lastPaymentRef}
                        </span>
                      )}
                    </>
                  ) : sub.lastPaymentVia === "mock" ? (
                    "ტესტური გადახდა"
                  ) : (
                    "ხელით დაფიქსირება"
                  )}
                </dd>
              </dl>
            ) : (
              /* "გამოწერა არ აქვს" covered three unrelated situations and
                 distinguished none of them: a neighbour still waiting for
                 their building to open, somebody who can pay today and has
                 not, and an account with no building at all. Only the middle
                 one is money owed, and only the first is nothing to worry
                 about. The admin had to open another screen to tell which. */
              <p className="text-sm">
                {!user.buildingId ? (
                  <span className="text-muted-foreground">
                    კორპუსი ჯერ არჩეული არ არის. აირჩიეთ ზემოთ, რომ გამოწერის
                    გააქტიურება შესაძლებელი გახდეს.
                  </span>
                ) : openBuildings.has(user.buildingId) ? (
                  <span className="font-medium text-amber-700">
                    გადასახდელი. კორპუსი ღიაა, გადახდა ჯერ არ დაფიქსირებულა.
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    მოლოდინის სიაშია. კორპუსი ჯერ დახურულია, ამიტომ გადახდა
                    ჯერ არ ეკუთვნის.
                  </span>
                )}
              </p>
            )}

            {/* 💳 Plan B: the client pays outside the app, an admin confirms it
                here. One button, because one month is the only thing sold. */}
            {user.role === "user" && (
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
                {/* Confirmed, not one-tap. This button grants a month of paid
                    service and texts the client a receipt. The month itself
                    can be taken back once with "ბოლო გადახდის გაუქმება"
                    below, but the SMS cannot. Who pressed it is recorded on
                    the subscription. */}
                <AlertDialog
                  onOpenChange={(open) => {
                    if (open) setSeenPaymentAt(sub?.lastPaymentAt ?? null);
                  }}
                >
                  <AlertDialogTrigger
                    render={
                      /* 💳 Off unless the client is actually servable.
                         The server has always refused these two cases
                         (`building_pending`, `building_forming` in
                         /api/subscription), but the button stayed live and
                         sat directly under the sentence explaining that the
                         subscription cannot be activated. Two halves of one
                         card disagreeing is how an admin ends up pressing
                         it to find out which one is lying. */
                      <Button
                        className={cardOn ? "h-11 text-muted-foreground" : "h-11"}
                        variant={cardOn ? "outline" : "default"}
                        disabled={renewing || !servable}
                        /* Says WHY on hover, because a disabled button with no
                           reason is indistinguishable from a broken one. The
                           sentence above the button says the same thing; this
                           is for the admin whose cursor got there first. */
                        title={
                          servable
                            ? undefined
                            : !user.buildingId
                              ? "ჯერ აირჩიეთ კორპუსი"
                              : "კორპუსი ჯერ დახურულია"
                        }
                      >
                        {renewing
                          ? "…"
                          : cardOn
                            ? `გადარიცხვით გადაიხადა (+${CYCLE_DAYS} დღე)`
                            : sub
                              ? `გადახდა დაფიქსირდა (+${CYCLE_DAYS} დღე)`
                              : `გამოწერის გახსნა (${CYCLE_DAYS} დღე)`}
                      </Button>
                    }
                  />
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {cardOn
                          ? "გადარიცხვა დავადასტუროთ?"
                          : "დავადასტუროთ გადახდა?"}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {cardOn &&
                          "ბარათით გადახდას ეს არ სჭირდება, ის თავისით აისახება. "}
                        „{user.name}“-ს დაემატება {CYCLE_DAYS} დღე
                        {/* An expired client has no days left to add to:
                            their month starts tomorrow (audit A-03). */}
                        {sub && (daysLeft(sub) ?? 0) > 0
                          ? " დარჩენილ დღეებზე"
                          : `, ათვლა ${formatGeorgianDayKeyFrom(serviceStartsOn())} დაიწყება`}
                        . დარწმუნდით,
                        რომ თანხა ნამდვილად შემოვიდა. შეცდომის შემთხვევაში აქვე
                        გამოიყენეთ „ბოლო გადახდის გაუქმება“.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                      <AlertDialogAction onClick={onRecordPayment}>
                        დადასტურება
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {/* 🎁 Days given back. Outline, like the transfer record when
                    cards are on: a correction, never the main act on this
                    card. Not offered without a subscription or for a client
                    who left, the two cases the server refuses. */}
                {sub && sub.status !== "canceled" && (
                  <AlertDialog
                    onOpenChange={(open) => {
                      if (open) {
                        setCreditInput("1");
                        setCreditReason("missed_visit");
                      }
                    }}
                  >
                    <AlertDialogTrigger
                      render={
                        <Button
                          variant="outline"
                          className="h-11"
                          disabled={crediting}
                        >
                          {crediting ? "…" : "დღეების დამატება"}
                        </Button>
                      }
                    />
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>დღეების დამატება</AlertDialogTitle>
                      </AlertDialogHeader>
                      <div className="grid gap-3">
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={CREDIT_MAX_DAYS}
                            step={1}
                            aria-label="დღე"
                            value={creditInput}
                            onChange={(e) => setCreditInput(e.target.value)}
                            className="h-10 w-24 tabular-nums"
                          />
                          <span className="text-sm text-muted-foreground">დღე</span>
                        </div>
                        <select
                          value={creditReason}
                          onChange={(e) =>
                            setCreditReason(e.target.value as CreditReason)
                          }
                          className="h-10 w-full rounded-md border bg-background px-2 text-sm"
                        >
                          {(Object.keys(CREDIT_REASON_LABEL) as CreditReason[]).map(
                            (r) => (
                              <option key={r} value={r}>
                                {CREDIT_REASON_LABEL[r]}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                      <AlertDialogFooter>
                        <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                        <AlertDialogAction
                          disabled={!isCreditDays(Number(creditInput))}
                          onClick={onCredit}
                        >
                          დამატება
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}

                {/* ⏪ Only while there is something to take back. The server
                    spends the undo record on use, so this disappears by
                    itself once the correction has been made: the button is
                    the state, and there is nothing to keep in sync.

                    💳 Never for a month paid by card: that money is at the
                    bank, and the server refuses (`card_payment`). The line
                    says where a refund is actually made instead, so the
                    missing button does not read as a missing feature. */}
                {sub?.lastPaymentVia === "card" ? (
                  <p className="text-xs text-muted-foreground">
                    {CARD_MONTH_NOT_REVERSIBLE}
                  </p>
                ) : sub?.previousBilling && (
                  <AlertDialog>
                    <AlertDialogTrigger
                      render={
                        <Button
                          variant="ghost"
                          className="h-11 text-muted-foreground"
                          disabled={reversing}
                        >
                          {reversing ? "…" : "ბოლო გადახდის გაუქმება"}
                        </Button>
                      }
                    />
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          გავაუქმოთ ბოლო გადახდა?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          „{user.name}“-ის გამოწერა დაბრუნდება იმ
                          მდგომარეობაში, რაც {formatGeorgianDayKey(tbilisiDayKey(sub.previousBilling.at), "on")}{" "}
                          გადახდის ჩაწერამდე იყო.
                          {sub.previousBilling.existed
                            ? " ვადა და გადახდილი თვეები დაბრუნდება."
                            : " გამოწერა სრულად მოიხსნება, რადგან ეს პირველი გადახდა იყო."}
                          {" "}
                          გამოიყენეთ მაშინ, როცა გადახდა შეცდომით ჩაიწერა.
                          <strong className="mt-2 block font-medium">
                            კლიენტს გადახდის SMS უკვე მიუვიდა. თუ საჭიროა,
                            დაურეკეთ.
                          </strong>
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>არა</AlertDialogCancel>
                        <AlertDialogAction onClick={onReversePayment}>
                          გაუქმება
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            )}

            {/* 🎁 Every credit, so a date that moved without a payment always
                shows why. Read straight from `subscriptions/{uid}/credits`,
                which only the server writes. */}
            {credits.length > 0 && (
              <ul className="mt-4 grid gap-1.5 border-t pt-4 text-sm">
                {credits.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-muted-foreground">
                      {formatGeorgianDayKey(tbilisiDayKey(c.at))} ·{" "}
                      {CREDIT_REASON_LABEL[c.reason] ?? c.reason}
                    </span>
                    <span className="font-medium tabular-nums">+{c.days} დღე</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>
      </div>

      {/* 📦 The bag-balance card stood here until 2026-08-19.
          Exact counting was cancelled on 2026-07-19 - a number that drifts from
          reality is worse than no number - and `markPickupDone` stopped touching
          it the same day. What remained was a figure only an admin could move,
          which nobody had a reason to move, displayed as though it meant
          something. Clients now press "პაკეტები მეწურება" and the request shows
          up on /admin, which is the whole feature. */}

      {/* 💳 Card payments, with money back and "ask Flitt again" per order.
          Nothing is drawn for a client who never opened a payment page. */}
      {uid && <CardPayments uid={uid} />}

      {/* 🗣 Problem reports from this client, open and closed. */}
      {reports.length > 0 && (
        <Section title="საჩივრები">
          <ul className="grid gap-2 text-sm">
            {reports.map((r) => (
              <li
                key={r.id}
                className="grid gap-1 rounded-lg border px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground tabular-nums">
                    {formatGeorgianDayKey(tbilisiDayKey(r.createdAt))}{" "}
                    {formatTbilisiTime(r.createdAt)}
                  </span>
                  <span
                    className={
                      r.status === "open"
                        ? "rounded-full bg-red-500/15 px-2 py-0.5 font-medium text-red-600 dark:text-red-400"
                        : "rounded-full bg-muted px-2 py-0.5 font-medium text-muted-foreground"
                    }
                  >
                    {r.status === "open" ? "ღია" : "დახურული"}
                  </span>
                </div>
                <p className="whitespace-pre-line break-words">{r.text}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Pickup history */}
      <Section
        title="ვიზიტების ისტორია"
        description={`${stats.done} შესრულებული${stats.failed > 0 ? ` · ${stats.failed} ვერ შესრულდა` : ""} · სულ ${stats.total}`}
      >
        <div>
          {pickups.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              ისტორია ცარიელია.
            </p>
          ) : (
            <ul className="grid gap-1">
              {pickups.slice(0, 30).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-muted/50"
                >
                  {p.status === "done" ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : p.status === "failed" ? (
                    <XCircle className="size-4 shrink-0 text-red-500" />
                  ) : (
                    <Clock className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="flex-1">{formatGeorgianDate(p.date)}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.status === "done"
                      ? p.completedAt
                        ? formatTbilisiTime(p.completedAt)
                        : "შესრულებულია"
                      : p.status === "failed"
                        ? `${p.failReason ? FAIL_REASON_LABEL[p.failReason] : "ვერ შესრულდა"}${p.note ? ` · „${p.note}“` : ""}`
                        : "მოლოდინში"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      {/* 🗑 Last on the page and the only red button on it. Clients only:
          staff accounts are not removed from a client's page, and the server
          refuses them too. The confirm stays off until the admin has typed
          the address shown above, which is the proof they know WHICH account
          is about to go. */}
      {user.role === "user" && (
        <div className="mt-10 border-t pt-6">
          <AlertDialog
            onOpenChange={(open) => {
              if (open) setDeleteEmail("");
            }}
          >
            <AlertDialogTrigger
              render={
                <Button variant="destructive" className="h-11" disabled={deleting}>
                  {deleting ? "…" : "ანგარიშის წაშლა"}
                </Button>
              }
            />
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>ანგარიშის წაშლა</AlertDialogTitle>
                <AlertDialogDescription>
                  წაიშლება კლიენტის პროფილი, ლოგინი, შეტყობინებები და მოთხოვნები.
                  ვიზიტების ისტორია და გადახდები ანონიმურად შეინახება
                  ბუღალტერიისთვის. ამის დაბრუნება შეუძლებელია.
                  {/* Days still paid for, pause credit included: the money
                      for them stays where it is unless somebody refunds it
                      first, from the card payments above. */}
                  {(() => {
                    if (!sub || sub.status === "canceled") return null;
                    const owed =
                      sub.status === "paused"
                        ? daysLeft({ ...sub, paidUntil: resumedPaidUntil(sub) })
                        : daysLeft(sub);
                    return owed !== null && owed > 0 ? (
                      <strong className="mt-2 block font-medium">
                        კლიენტს გადახდილი აქვს კიდევ {owed} დღე. თანხა ავტომატურად არ დაბრუნდება.
                      </strong>
                    ) : null;
                  })()}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="grid gap-1.5">
                <Label htmlFor="delete-email">ელფოსტა</Label>
                <Input
                  id="delete-email"
                  type="email"
                  autoComplete="off"
                  placeholder={user.email}
                  value={deleteEmail}
                  onChange={(e) => setDeleteEmail(e.target.value)}
                />
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel>გაუქმება</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={
                    !user.email ||
                    deleteEmail.trim().toLowerCase() !== user.email.trim().toLowerCase()
                  }
                  onClick={onDeleteAccount}
                >
                  წაშლა
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  );
}
