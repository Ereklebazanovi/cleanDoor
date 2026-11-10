"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { registerWithProfile, authErrorMessage } from "@/lib/auth";
import { getBuildings, isBuildingLive, type BuildingWithId } from "@/lib/buildings";
import { parsePhone } from "@/lib/phone";
import { PhoneField } from "@/components/PhoneField";
import { PasswordField } from "@/components/PasswordField";
import { AccessFields } from "@/components/AccessFields";
import {
  accessFromDraft,
  EMPTY_ACCESS_DRAFT,
  type AccessDraft,
} from "@/lib/access";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Select value meaning "not on the list". Prefixed so it can never collide
 * with a Firestore document id.
 */
const OTHER = "__other__";

/**
 * What a building says about itself in the dropdown.
 *
 * 🗺️ There used to be a map here as well, opened from a button beside this
 * select. The founders removed it on 2026-08-10: registration is a step people
 * want to finish, not a place to browse, and hunting a pin on a phone is work
 * the resident does not need to do to name their own address. The map itself
 * stays in the admin panel, where it prevents a coordinate being typed wrong.
 *
 * The one thing worth rescuing from it is this line. The map's pins carried
 * the neighbour count, which is the strongest argument the page can make: a
 * building already gathering people is a building about to open.
 *
 * ⚠️ Two is the floor, and that is a founders' decision (2026-08-02) about
 * what NOT to say. "0 neighbours here" is a reason to close the tab, and "1"
 * is barely better, so below two the building simply says it is still forming.
 */
function buildingLabel(b: BuildingWithId, neighbours: number): string {
  if (isBuildingLive(b)) return b.name;
  if (neighbours >= 2) return `${b.name} · ${neighbours} მეზობელი ელოდება`;
  return `${b.name} · მოლოდინის რეჟიმი`;
}

export default function RegisterPage() {
  const router = useRouter();
  const { firebaseUser, loading } = useAuth();

  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [loadingBuildings, setLoadingBuildings] = useState(true);
  const [counts, setCounts] = useState<Record<string, number>>({});

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [buildingId, setBuildingId] = useState("");
  /**
   * Sentinel for "my building is not on the list". Not a building id, and it
   * never becomes one: picking it swaps the select for a free-text field whose
   * contents go to the admin as a lead.
   */
  const [requestedBuilding, setRequestedBuilding] = useState("");
  const [address, setAddress] = useState("");
  /**
   * 🔑 How the assistant gets into the entrance. Required since 2026-10-26:
   * nearly every building here has a keypad or a chip, and a door that does
   * not open is a visit that cannot happen. Asked now, while the client is
   * filling in their address, rather than discovered on the first morning.
   */
  const [access, setAccess] = useState<AccessDraft>(EMPTY_ACCESS_DRAFT);
  const [email, setEmail] = useState("");
  /**
   * The same address, typed a second time.
   *
   * 📧 The email is the ONLY credential this product has, and the only key back
   * into an account whose password is forgotten. A typo in it is therefore not
   * a cosmetic mistake: `sendPasswordResetEmail` succeeds silently for an
   * address that does not exist (the enumeration guard on /forgot-password
   * depends on that), `updateMyProfile` deliberately cannot change the email,
   * and the admin panel prints it read-only. So a subscriber who typed
   * `gmial.com` is locked out the day they forget their password, and NOBODY -
   * not them, not an admin - has a way to put it right.
   *
   * Two boxes that must agree is the cheapest place to catch it, and the only
   * one where the person who made the mistake is still on screen.
   */
  const [emailAgain, setEmailAgain] = useState("");
  const [password, setPassword] = useState("");
  /**
   * The same password, typed a second time. A password is the one field on
   * this form whose mistakes cannot be discovered later: it is stored hashed,
   * nobody can read it back, and a typo turns into a locked-out subscriber
   * emailing us on collection day. Two boxes that must agree is the cheapest
   * way to catch it while they are still here.
   */
  const [passwordAgain, setPasswordAgain] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /**
   * Whether the button has been pressed at least once. Until it has, an
   * untouched field says nothing: complaining about an empty number the moment
   * the page loads teaches people to ignore the line that will later matter.
   */
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (!loading && firebaseUser) router.replace("/dashboard");
  }, [loading, firebaseUser, router]);

  useEffect(() => {
    getBuildings()
      .then(setBuildings)
      .catch(() => setError("კორპუსების ჩატვირთვა ვერ მოხერხდა."))
      .finally(() => setLoadingBuildings(false));
  }, []);

  /**
   * Neighbour counts, shown beside each building that is still forming.
   *
   * This has to come from the server. Security Rules forbid reading or counting
   * `users` (a neighbour's identity is private) and this page runs before the
   * visitor has an account at all, so there is nothing to count with. The route
   * returns one integer per building and nothing else.
   *
   * Best-effort on purpose: if it fails the dropdown simply falls back to
   * "მოლოდინის რეჟიმი". Registration must never be blocked by a nicety.
   */
  useEffect(() => {
    let alive = true;
    fetch("/api/buildings/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { counts?: Record<string, number> } | null) => {
        if (alive && data?.counts) setCounts(data.counts);
      })
      .catch(() => {
        /* silent: the map is still usable without the numbers */
      });
    return () => {
      alive = false;
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAttempted(true);

    /**
     * 📞 The number is checked HERE and not only inside the field, because the
     * field can only stop what is typed into it: `required` is satisfied by
     * eight digits, and a browser that autofills a landline satisfies it too.
     * This is the last point at which a number that cannot receive an SMS is
     * still a fixable mistake rather than a subscriber who silently never
     * hears from us again.
     *
     * `PhoneField` is already showing the reason, so nothing is set here. The
     * focus call scrolls it back into view, which on a phone is the difference
     * between a form that refused and a form that appears to be broken.
     */
    if (!parsePhone(phone).ok) {
      document.getElementById("phone")?.focus();
      return;
    }

    /**
     * 📧 Compared the way the address is STORED, not the way it was typed.
     * `registerWithProfile` writes `email.trim().toLowerCase()`, so refusing
     * `Beka@Gmail.com` against `beka@gmail.com` would reject two spellings of
     * one address that Firebase Auth itself treats as identical.
     */
    if (email.trim().toLowerCase() !== emailAgain.trim().toLowerCase()) {
      document.getElementById("email-again")?.focus();
      return;
    }

    // Nothing is created until the two boxes agree. Checked here rather than
    // by disabling the button, so the reason is on screen instead of being a
    // button that quietly does nothing.
    if (password !== passwordAgain) {
      document.getElementById("password-again")?.focus();
      return;
    }

    // `AccessFields` is already showing the reason; this brings it into view.
    const entry = accessFromDraft(access);
    if (!entry) {
      if (access.method === "code") document.getElementById("access-code")?.focus();
      else document.getElementById("access")?.scrollIntoView({ block: "center" });
      return;
    }

    setSubmitting(true);
    try {
      await registerWithProfile({
        email,
        password,
        name,
        phone,
        // A requested building leaves `buildingId` empty until an admin
        // creates the real record and links this account to it.
        buildingId: requesting ? "" : buildingId,
        address,
        access: entry,
        requestedBuilding: requesting ? requestedBuilding : undefined,
      });
      // New accounts are always plain users → straight to the portal.
      router.replace("/portal");
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const noBuildings = !loadingBuildings && buildings.length === 0;
  const requesting = buildingId === OTHER;
  const selectedBuilding = buildings.find((b) => b.id === buildingId);
  const selectedForming = !!selectedBuilding && !isBuildingLive(selectedBuilding);

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="font-heading text-2xl tracking-tight">
          რეგისტრაცია
        </CardTitle>
        <CardDescription>გაიარეთ რეგისტრაცია სერვისის მისაღებად.</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="name">სახელი და გვარი</Label>
            <Input id="name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="phone">საკონტაქტო ნომერი</Label>
            <PhoneField
              id="phone"
              required
              value={phone}
              onChange={setPhone}
              showError={attempted}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="building">კორპუსი</Label>
            <select
              id="building"
              required
              value={buildingId}
              onChange={(e) => setBuildingId(e.target.value)}
              disabled={loadingBuildings}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base text-foreground shadow-xs md:text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
            >
              <option value="" disabled>
                {loadingBuildings ? "მონაცემები იტვირთება…" : "აირჩიეთ კორპუსი"}
              </option>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {buildingLabel(b, counts[b.id] ?? 0)}
                </option>
              ))}
              <option value={OTHER}>ჩემი კორპუსი სიაში არ არის</option>
            </select>
            {noBuildings && (
              <p className="text-xs text-muted-foreground">
                ჯერ კორპუსები არ არის დამატებული, მაგრამ მისამართის დატოვება
                მაინც შეგიძლიათ.
              </p>
            )}
            {requesting && (
              <div className="grid gap-2">
                <Label htmlFor="requested">თქვენი კორპუსის მისამართი</Label>
                <Input
                  id="requested"
                  required
                  placeholder="მაგ. ჭავჭავაძის გამზირი 37"
                  value={requestedBuilding}
                  onChange={(e) => setRequestedBuilding(e.target.value)}
                />
                <p className="rounded-md bg-primary/10 px-3 py-2 text-xs text-foreground">
                  მისამართს ვამოწმებთ და კორპუსს ხელით ვამატებთ, რომ სიაში
                  დუბლიკატები არ გაჩნდეს. დამატებისთანავე მიიღებთ შეტყობინებას.
                </p>
              </div>
            )}
            {selectedForming && (
              <p className="rounded-md bg-primary/10 px-3 py-2 text-xs text-foreground">
                ამ კორპუსში სერვისი ჯერ არ არის აქტიური. თქვენ დაემატებით მოლოდინის სიაში
                და კორპუსის გააქტიურებისთანავე მიიღებთ შეტყობინებას.
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="address">ბინა / სადარბაზო</Label>
            <Input
              id="address"
              placeholder="მაგ. სად. 2, ბ. 15"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>
          <div id="access">
            <AccessFields value={access} onChange={setAccess} showError={attempted} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="email">ელ. ფოსტა</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="email-again">გაიმეორეთ ელ. ფოსტა</Label>
            <Input
              id="email-again"
              type="email"
              /* No autofill here on purpose. The browser would helpfully put
                 the same address in both boxes, which is exactly the check
                 being made, and a check a machine passes for you is not one. */
              autoComplete="off"
              required
              value={emailAgain}
              onChange={(e) => setEmailAgain(e.target.value)}
            />
            {/* Silent until there is something to compare and the form has
                actually been submitted, matching the password field below: an
                empty second box is a box nobody has reached yet. */}
            {attempted &&
              emailAgain &&
              email.trim().toLowerCase() !== emailAgain.trim().toLowerCase() && (
                <p className="text-sm text-destructive">
                  ელ. ფოსტა არ ემთხვევა.
                </p>
              )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">პაროლი (მინ. 6 სიმბოლო)</Label>
            <PasswordField
              id="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={password}
              onChange={setPassword}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password-again">გაიმეორეთ პაროლი</Label>
            <PasswordField
              id="password-again"
              autoComplete="new-password"
              required
              value={passwordAgain}
              onChange={setPasswordAgain}
              // Silent until there is something to compare: an empty second
              // box is a box nobody has reached yet, not a mistake.
              error={
                passwordAgain && passwordAgain !== password
                  ? "პაროლები არ ემთხვევა."
                  : null
              }
              showError={attempted}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </CardContent>
        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting
              ? "მუშავდება…"
              : requesting
                ? "მისამართის გაგზავნა"
                : selectedForming
                  ? "მოლოდინის სიაში შეერთება"
                  : "რეგისტრაცია"}
          </Button>
          <p className="text-sm text-muted-foreground">
            უკვე გაქვთ ანგარიში?{" "}
            <Link href="/login" className="font-medium text-foreground underline">
              შესვლა
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
