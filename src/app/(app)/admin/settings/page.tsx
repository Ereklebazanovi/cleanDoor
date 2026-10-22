"use client";

/**
 * Admin settings: staff management lives here, away from the day-to-day CRM,
 * so role changes are deliberate (searched, chosen, confirmed) and never one
 * accidental click on a customer row.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  UserPlus,
  X,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { useAuth } from "@/context/AuthContext";
import { useSettingsState } from "@/context/SettingsContext";
import { CYCLE_DAYS, MONTHLY_PRICE_GEL } from "@/lib/billing";
import {
  isValidSetting,
  settingsEqual,
  SETTINGS_BOUNDS,
  type AppSettings,
} from "@/lib/settings";
import { saveSettings } from "@/lib/settingsStore";
import {
  ROLE_LABEL,
  subscribeUsers,
  updateUserRole,
  type UserWithId,
} from "@/lib/users";
import { createStaffAccount } from "@/lib/staff";
import type { UserRole } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

type SettingKey = keyof AppSettings;

/** Rendered in this order. Driven by the bounds table so a setting added there
 *  appears here without a second list to keep in step. */
/**
 * The settings a founder is actually shown.
 *
 * ⚠️ Not every key in `SETTINGS_BOUNDS`. Two of the three decide nothing any
 * more and were taken off the screen on 2026-09-05:
 *
 *   `viable`       the density threshold, whose map and health verdicts were
 *                  deleted the same day.
 *   `starterBags`  the free packages a new client gets. Exact bag counting
 *                  was cancelled on 2026-07-19 and the button that read this
 *                  number went with the inventory card. Ten packages is now
 *                  something a courier carries, not something software knows.
 *
 * Both stay in the data model, where `coerceSettings` keeps clamping whatever
 * is stored, and off the screen, where they would be controls that lie. A
 * number a founder can tune and that changes nothing is worse than no number.
 */
const HIDDEN: SettingKey[] = ["viable", "starterBags"];
const SETTING_KEYS = (Object.keys(SETTINGS_BOUNDS) as SettingKey[]).filter(
  (k) => !HIDDEN.includes(k),
);

export default function AdminSettingsPage() {
  return (
    <AuthGate allow={["admin"]}>
      <Settings />
    </AuthGate>
  );
}

/**
 * "დანიშვნა" wants the adverbial case ("კურიერად", not "კურიერიად"), which
 * `ROLE_LABEL` cannot give it by suffixing a string: Georgian drops the final
 * ი before adding this ending, and "ადმინისტრატორი" + "ად" silently produced
 * "ადმინისტრატორიად" here for as long as this button existed. Two words,
 * written out rather than derived, so the concatenation bug cannot recur for
 * a role this button doesn't even name today.
 */
const ASSIGN_AS: Partial<Record<UserRole, string>> = {
  courier: "კურიერად",
  admin: "ადმინისტრატორად",
};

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

  const label = to === "user" ? "როლის მოხსნა" : `${ASSIGN_AS[to]} დანიშვნა`;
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
  const { settings, loaded: settingsLoaded } = useSettingsState();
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
            ადმინისტრატორები და კურიერები. როლის ცვლილება ყოველთვის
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
                  /* 📱 A column on a phone, a row from `sm:` up. Two Georgian
                     buttons ("ადმინისტრატორად დანიშვნა" is 24 characters)
                     never fit beside a name on a narrow screen, and the
                     previous single `flex flex-wrap` row let the browser
                     decide what happened to the overflow: sometimes a second
                     line, sometimes the button pushed past the card's
                     `overflow-hidden` edge and clipped there instead - seen on
                     "როლის მოხსნა" in a live screenshot. A row that switches
                     shape at the breakpoint has no overflow left to resolve
                     either way. */
                  className="flex flex-col gap-3 rounded-xl border px-3 py-3 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-center gap-3 sm:flex-1">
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
                  </div>
                  {!isSelf && (
                    <div className="flex flex-wrap shrink-0 gap-1.5 sm:justify-end">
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

      {/* ── ახალი თანამშრომელი ── */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <UserPlus className="size-4 text-muted-foreground" />
            ახალი თანამშრომელი
          </CardTitle>
          <CardDescription>
            ანგარიში პირდაპირ იქმნება, კლიენტის რეგისტრაციის გვერდის გვერდის
            ავლით. სახელი, ელ. ფოსტა, პაროლი და როლი საკმარისია.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <NewStaffForm />
        </CardContent>
      </Card>

      {/* ── დაწინაურება ── */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <UserCog className="size-4 text-muted-foreground" />
            არსებული აბონენტის დაწინაურება
          </CardTitle>
          <CardDescription>
            თუ თანამშრომელი უკვე დარეგისტრირებულია აბონენტად, ახალი ანგარიშის
            გარეშეც შეიძლება: მოძებნეთ და მიანიჭეთ როლი.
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
                  // 📱 Same column-on-phone shape as the personnel row above,
                  // for the same reason: two Georgian role buttons never fit
                  // beside a name at 375px.
                  className="flex flex-col gap-3 rounded-xl border px-3 py-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 sm:flex-1">
                    <p className="truncate text-sm font-medium">{u.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {u.phone || "-"} · {u.email ?? "-"}
                    </p>
                  </div>
                  <div className="flex flex-wrap shrink-0 gap-1.5 sm:justify-end">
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
          <CardTitle className="flex items-center gap-2 text-lg">
            <SlidersHorizontal className="size-4 text-muted-foreground" />
            სისტემური წესები
          </CardTitle>
          <CardDescription>
            ეს რიცხვები მაშინვე მოქმედებს ყველა ეკრანზე. დეველოპერი და ახალი
            ატვირთვა საჭირო არ არის.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Mounted only once the stored document has been read. Rendering an
              input pre-filled with a default and letting somebody "save" it
              over a value they never saw is the one way a settings panel can
              lose a decision that was already made. */}
          {settingsLoaded ? (
            <SettingsForm initial={settings} />
          ) : (
            <div className="grid gap-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── რაც განზრახ არ იცვლება ── */}
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-lg">რაც აქედან არ იცვლება</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm text-muted-foreground">
          <p>
            · <span className="text-foreground">ციკლის ხანგრძლივობა</span> ({CYCLE_DAYS}{" "}
            დღე). ის უკვე ჩაწერილია ყველა არსებულ გამოწერაში. აქ შეცვლა ძველ
            თარიღებს არ გადაათარიღებს, უბრალოდ შემდეგი განახლება წინას აღარ
            დაემთხვევა.
          </p>
          <p>
            · <span className="text-foreground">ტარიფი</span> ({MONTHLY_PRICE_GEL} ₾).
            ის წერია პირობებში და ლენდინგზე, ანუ კლიენტთან შეთანხმებაა. პანელში
            შეცვლილი ფასი, რომელიც ხელშეკრულებაში არ იცვლება, უარესია, ვიდრე
            საერთოდ შეუცვლელი.
          </p>
          <p>
            · <span className="text-foreground">გამოწერების მდგომარეობა</span>.
            მას ცვლის მხოლოდ სერვერი, ადმინის ეკრანი კითხულობს.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The three numbers, as an editable form.
 *
 * Kept as its own component so `useState` can seed itself from `initial` at
 * mount: the parent renders it only after the stored document has arrived, so
 * the first render already holds real values and no effect has to copy props
 * into state afterwards.
 *
 * Values are held as STRINGS while editing. A number input bound to a number
 * cannot be empty, so clearing the field to retype it turns into a 0, and a 0
 * here is a real (bad) setting rather than an empty box.
 */
function SettingsForm({ initial }: { initial: AppSettings }) {
  const [draft, setDraft] = useState<Record<SettingKey, string>>(() => ({
    viable: String(initial.viable),
    renewalNoticeDays: String(initial.renewalNoticeDays),
    starterBags: String(initial.starterBags),
  }));
  const [saving, setSaving] = useState(false);

  /**
   * The WHOLE settings object: the stored values, with the fields on screen
   * laid over them.
   *
   * 🚨 This used to be built from the visible keys alone and then cast to
   * `AppSettings`, which the type system accepted and the database did not.
   * `HIDDEN` takes two of the three fields off the screen, so the object
   * reaching `saveSettings` carried `viable: undefined, starterBags: undefined`,
   * Firestore refuses an explicit `undefined` outright, and EVERY save failed
   * with "ვერ შეინახა" - the page could not change the one setting it shows.
   * The same gap made `settingsEqual` see a difference that was never there.
   * Found by the Codex review of 2026-10-22 (F-05).
   *
   * Merging over `initial` keeps hidden fields exactly as stored, which is the
   * promise `HIDDEN` makes: off the screen, not reset.
   */
  const parsed = useMemo<AppSettings>(
    () => ({
      ...initial,
      ...Object.fromEntries(
        SETTING_KEYS.map((k) => [k, Number(draft[k].trim())]),
      ),
    }),
    [draft, initial],
  );

  const invalid = SETTING_KEYS.filter(
    (k) => draft[k].trim() === "" || !isValidSetting(k, parsed[k]),
  );
  const changed = !settingsEqual(initial, parsed);

  async function save() {
    setSaving(true);
    try {
      await saveSettings(parsed);
      toast.success("წესები შენახულია. ცვლილება უკვე ძალაშია.");
    } catch {
      toast.error("ვერ შეინახა. სცადეთ თავიდან.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      {SETTING_KEYS.map((key) => {
        const { label, hint, min, max } = SETTINGS_BOUNDS[key];
        const raw = draft[key].trim();
        const bad = raw !== "" && !isValidSetting(key, parsed[key]);
        return (
          <div key={key} className="grid gap-1.5">
            <label
              htmlFor={`setting-${key}`}
              className="text-sm font-medium"
            >
              {label}
            </label>
            <div className="flex items-center gap-3">
              <Input
                id={`setting-${key}`}
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                step={1}
                value={draft[key]}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, [key]: e.target.value }))
                }
                className="h-11 w-24 font-num tabular-nums"
              />
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                {hint}
              </p>
            </div>
            {bad && (
              <p className="text-xs text-destructive">
                დასაშვებია {min}-დან {max}-მდე, მთელი რიცხვი.
              </p>
            )}
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button
          className="h-11"
          disabled={saving || invalid.length > 0 || !changed}
          onClick={save}
        >
          {saving ? "ინახება…" : "შენახვა"}
        </Button>
        <span className="text-xs text-muted-foreground">
          {invalid.length > 0
            ? "შეასწორეთ მონიშნული ველი."
            : changed
              ? "ცვლილება ჯერ არ არის შენახული."
              : "ყველაფერი შენახულია."}
        </span>
      </div>
    </div>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CREATABLE_ROLES: UserRole[] = ["courier", "admin"];

/**
 * Hire somebody, in one form.
 *
 * 🧑‍💼 Until 2026-09-07 the only path from "new employee" to "logged in" was
 * the customer registration flow, because that was the only screen that could
 * create a `users/{uid}` document at all — the search box below this one
 * needs an EXISTING account to promote, and answered every new courier's name
 * with "აბონენტი არ მოიძებნა" (not found), which is technically true and
 * useless: of course they are not found, they have never used the product.
 *
 * Goes through `/api/staff/create` (Admin SDK), never the client Auth SDK
 * directly: creating a user there signs the BROWSER into it, which would sign
 * the admin filling out this form out of their own session.
 */
/** What a completed creation leaves behind, for the confirmation panel. */
interface CreatedStaff {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}

function NewStaffForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("courier");
  const [saving, setSaving] = useState(false);
  /**
   * ✅ Added 2026-09-07, after the founder submitted this form and could not
   * tell whether anything had happened. A toast alone was the whole answer:
   * it sits at the top of the screen for a few seconds and is gone, while the
   * one piece of proof that it worked - the new row - appeared in a DIFFERENT
   * card, above this one, off whatever the admin was looking at when they
   * clicked. This panel stays until dismissed, names the exact card the new
   * person appears in, and keeps the password on screen: nothing else in the
   * product remembers it, and an admin who has already cleared this form has
   * no other way to read it back to the person they just hired.
   */
  const [created, setCreated] = useState<CreatedStaff | null>(null);

  const valid =
    name.trim().length >= 2 &&
    EMAIL_RE.test(email.trim()) &&
    password.length >= 6;

  async function submit() {
    setSaving(true);
    try {
      const staff: CreatedStaff = {
        name: name.trim(),
        email: email.trim(),
        password,
        role,
      };
      await createStaffAccount(staff);
      setCreated(staff);
      setName("");
      setEmail("");
      setPassword("");
      setRole("courier");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ვერ შეიქმნა.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-3">
      {created && (
        <div className="grid gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <p className="flex items-center gap-1.5 font-medium text-emerald-700">
              <CheckCircle2 className="size-4 shrink-0" />
              ანგარიში შეიქმნა
            </p>
            <button
              type="button"
              aria-label="დახურვა"
              onClick={() => setCreated(null)}
              className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
          {/* Points at where the proof actually lives, since that card sits
              above this one and the new row is easy to miss without being
              told exactly where to look for it. */}
          <p className="text-muted-foreground">
            „{created.name}“ ზემოთ, „პერსონალი“-ს სიაშია, როლით „
            {ROLE_LABEL[created.role]}“.
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-emerald-500/20 pt-2">
            <dt className="text-muted-foreground">ელ. ფოსტა</dt>
            <dd className="truncate font-medium">{created.email}</dd>
            <dt className="text-muted-foreground">პაროლი</dt>
            <dd className="font-num font-medium">{created.password}</dd>
          </dl>
          <p className="text-xs text-muted-foreground">
            გადაუგზავნეთ ეს ორი მონაცემი თანამშრომელს: მათი ხელახლა ნახვა აქ
            შემდეგში შეუძლებელი იქნება.
          </p>
        </div>
      )}

      <div className="grid gap-1.5">
        <Label htmlFor="staff-name">სახელი</Label>
        <Input
          id="staff-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="მაგ. ლევანი კურიერი"
          className="h-11"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="staff-email">ელ. ფოსტა</Label>
        <Input
          id="staff-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="courier@cleandoor.ge"
          className="h-11"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="staff-password">პაროლი</Label>
        {/* `text`, not `password`: an admin creating this account has to READ
            it back to hand it to the new employee, and there is no reset-email
            flow standing behind it yet. Nothing here ever leaves the browser
            except in this one request, over HTTPS, to a route only an admin
            can call. */}
        <Input
          id="staff-password"
          type="text"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="მინიმუმ 6 სიმბოლო"
          className="h-11 font-num"
        />
      </div>
      <div className="grid gap-1.5">
        <Label>როლი</Label>
        <div className="flex gap-2">
          {CREATABLE_ROLES.map((r) => (
            <Button
              key={r}
              type="button"
              variant={role === r ? "default" : "outline"}
              className="h-11 flex-1"
              onClick={() => setRole(r)}
            >
              {ROLE_LABEL[r]}
            </Button>
          ))}
        </div>
      </div>
      <Button
        className="mt-1 h-11"
        disabled={!valid || saving}
        onClick={submit}
      >
        {saving ? "იქმნება…" : "ანგარიშის შექმნა"}
      </Button>
    </div>
  );
}
