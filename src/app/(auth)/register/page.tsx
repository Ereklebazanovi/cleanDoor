"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { registerUser, authErrorMessage } from "@/lib/auth";
import { listBuildings, type BuildingWithId } from "@/lib/buildings";
import { createLead, markLeadConverted } from "@/lib/leads";
import { parseGeorgianMobile, formatGeorgianPhone } from "@/lib/phone";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhoneField } from "@/components/PhoneField";
import { PasswordField } from "@/components/PasswordField";

/** Sentinel `<select>` value when the user's building is not yet on the list. */
const UNLISTED_BUILDING = "__unlisted__";

export default function RegisterPage() {
  // Next 16 requires a Suspense boundary around components using useSearchParams.
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();

  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  const [loadingBuildings, setLoadingBuildings] = useState(true);
  const [buildingId, setBuildingId] = useState("");
  const [customAddress, setCustomAddress] = useState("");
  const [entrance, setEntrance] = useState("");
  const [floor, setFloor] = useState("");
  const [apartment, setApartment] = useState("");
  /** Door phone / intercom code — optional (not every building has one). */
  const [doorCode, setDoorCode] = useState("");
  /** Free-form note for the courier — optional. */
  const [courierNote, setCourierNote] = useState("");
  /** Required before account creation — explicit legal consent. */
  const [agreedTerms, setAgreedTerms] = useState(false);
  /** From `?lead=<id>` when arriving from the landing EarlyAccessForm. */
  const [leadId, setLeadId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pull buildings + read query params (prefill from landing EarlyAccessForm
  // OR pre-select a building from the `/join?b=<id>` QR poster).
  useEffect(() => {
    const qName = params.get("name");
    const qPhone = params.get("phone");
    const qBuildingName = params.get("building");
    const qBuildingId = params.get("b");
    const qLead = params.get("lead");

    if (qName) setName(qName);
    // Re-format through `formatGeorgianPhone` so a prefill arriving as
    // `+995599123456` or `599123456` renders as `599 12 34 56` inside
    // `<PhoneField>` instead of keeping the country code in the local box.
    if (qPhone) setPhone(formatGeorgianPhone(qPhone));
    if (qLead) setLeadId(qLead);

    listBuildings()
      .then((list) => {
        setBuildings(list);
        if (qBuildingId && list.some((b) => b.id === qBuildingId)) {
          setBuildingId(qBuildingId);
        } else if (qBuildingName) {
          const match = list.find(
            (b) => b.name.toLowerCase() === qBuildingName.trim().toLowerCase(),
          );
          if (match) {
            setBuildingId(match.id);
          } else {
            setBuildingId(UNLISTED_BUILDING);
            setCustomAddress(qBuildingName);
          }
        } else if (list[0]) {
          setBuildingId(list[0].id);
        } else {
          setBuildingId(UNLISTED_BUILDING);
        }
      })
      .catch(() => {
        setBuildingId(UNLISTED_BUILDING);
      })
      .finally(() => setLoadingBuildings(false));
  }, [params]);

  const isUnlisted = buildingId === UNLISTED_BUILDING;
  const selectedBuilding = buildings.find((b) => b.id === buildingId);

  /** Step 1 → Step 2: validate credentials locally before asking for address. */
  function handleStep1(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("მიუთითეთ სახელი და გვარი.");
      return;
    }
    if (!parseGeorgianMobile(phone)) {
      setError("მიუთითეთ ქართული მობილურის ნომერი (მაგ. 599 12 34 56).");
      return;
    }
    if (password.length < 6) {
      setError("პაროლი უნდა შეიცავდეს მინიმუმ 6 სიმბოლოს.");
      return;
    }
    setStep(2);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (isUnlisted && !customAddress.trim()) {
      setError("მიუთითეთ კორპუსის მისამართი.");
      return;
    }
    if (!isUnlisted && !selectedBuilding) {
      setError("აირჩიეთ კორპუსი.");
      return;
    }
    if (!agreedTerms) {
      setError("გთხოვთ დაეთანხმოთ მომსახურების პირობებს და კონფიდენციალურობის პოლიტიკას.");
      return;
    }

    const buildingLabel = isUnlisted
      ? customAddress.trim()
      : selectedBuilding!.name;

    // Compose a single human-readable address string for courier/admin tables:
    //   "ვაჟა-ფშაველას 71 · სადარბაზო 2, სართული 5, ბინა 14"
    const detail = [
      entrance.trim() && `სადარბაზო ${entrance.trim()}`,
      floor.trim() && `სართული ${floor.trim()}`,
      `ბინა ${apartment.trim()}`,
    ]
      .filter(Boolean)
      .join(", ");
    const fullAddress = `${buildingLabel} · ${detail}`;

    const canonicalPhone = parseGeorgianMobile(phone);
    if (!canonicalPhone) {
      setError("მიუთითეთ ქართული მობილურის ნომერი (მაგ. 599 12 34 56).");
      setStep(1);
      return;
    }

    setSubmitting(true);
    try {
      const uid = await registerUser({
        name: name.trim(),
        phone: canonicalPhone,
        email: email.trim(),
        password,
        buildingId: isUnlisted ? "" : selectedBuilding!.id,
        address: fullAddress,
        ...(doorCode.trim() ? { doorCode: doorCode.trim() } : {}),
        ...(courierNote.trim() ? { courierNote: courierNote.trim() } : {}),
      });

      // Keep the `leads` pipeline in sync so the admin sees this signup in
      // `/admin/leads`:
      //   - If they came from the landing form (`?lead=<id>`), mark that lead
      //     converted instead of creating a duplicate.
      //   - If their building isn't on our list yet, create a lead so the
      //     admin knows to open that building next.
      if (leadId) {
        await markLeadConverted(leadId, uid).catch(() => {});
      } else if (isUnlisted) {
        await createLead({
          name: name.trim(),
          phone: canonicalPhone,
          building: fullAddress,
          userId: uid,
        }).catch(() => {});
      }

      router.replace("/portal");
    } catch (err) {
      const message = authErrorMessage(err);
      setError(message);
      // Auth errors (email in use, weak password, invalid email) belong to
      // Step 1 — send the user back so the offending field is on screen.
      setStep(1);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      {/* Step indicator — 2 short steps keep each screen under 4 fields. */}
      <div className="mb-6">
        <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>ნაბიჯი {step} / 2</span>
          <span>{step === 1 ? "პირადი მონაცემები" : "მისამართი"}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div className="h-1 rounded-full bg-primary" />
          <div
            className={`h-1 rounded-full transition-colors ${
              step === 2 ? "bg-primary" : "bg-muted"
            }`}
          />
        </div>
      </div>

      <div className="mb-6">
        <h1 className="font-heading text-2xl tracking-tight">
          {step === 1 ? "შექმენით ანგარიში" : "თქვენი მისამართი"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {step === 1
            ? "რეგისტრაცია უფასოა. გადახდა მხოლოდ კორპუსის გახსნის შემდეგ."
            : "სად მოვიდეს ასისტენტი ყოველ დილით?"}
        </p>
      </div>

      {step === 1 ? (
        <form onSubmit={handleStep1} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="name">სახელი და გვარი</Label>
            <Input
              id="name"
              required
              autoComplete="name"
              placeholder="გიორგი ბერიძე"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10"
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="phone">ტელეფონი</Label>
            <PhoneField
              id="phone"
              required
              value={phone}
              onValueChange={setPhone}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="email">ელ-ფოსტა</Label>
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10"
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="password">პაროლი</Label>
            <PasswordField
              id="password"
              required
              minLength={6}
              autoComplete="new-password"
              placeholder="მინიმუმ 6 სიმბოლო"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <Button type="submit" className="mt-1 h-10 w-full">
            გაგრძელება
          </Button>
        </form>
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="building">კორპუსი</Label>
            <select
              id="building"
              disabled={loadingBuildings}
              value={buildingId}
              onChange={(e) => setBuildingId(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            >
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} — {b.address}
                </option>
              ))}
              <option value={UNLISTED_BUILDING}>
                სხვა კორპუსი (ჩემი კორპუსი სიაში არ არის)
              </option>
            </select>
          </div>

          {isUnlisted && (
            <div className="grid gap-1.5">
              <Label htmlFor="customAddress">კორპუსის მისამართი</Label>
              <Input
                id="customAddress"
                required
                placeholder="მაგ: ჭავჭავაძის 37, კორპუსი 2"
                value={customAddress}
                onChange={(e) => setCustomAddress(e.target.value)}
                className="h-10"
              />
              <p className="text-xs text-muted-foreground">
                კორპუსს დავამატებთ მოლოდინის სიაში და გახსნისთანავე შეგატყობინებთ.
              </p>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            <div className="grid gap-1.5">
              <Label htmlFor="entrance">სადარბაზო</Label>
              <Input
                id="entrance"
                inputMode="numeric"
                placeholder="1"
                value={entrance}
                onChange={(e) => setEntrance(e.target.value)}
                className="h-10"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="floor">სართული</Label>
              <Input
                id="floor"
                inputMode="numeric"
                placeholder="5"
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                className="h-10"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="apartment">ბინა *</Label>
              <Input
                id="apartment"
                required
                placeholder="14"
                value={apartment}
                onChange={(e) => setApartment(e.target.value)}
                className="h-10"
              />
            </div>
          </div>

          {/* Access details for the courier — both optional. Collected here so
              the first morning visit doesn't fail on a locked entrance door. */}
          <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="doorCode">სადარბაზოს კოდი / დომოფონი</Label>
              <span className="text-xs text-muted-foreground">არასავალდებულო</span>
            </div>
            <Input
              id="doorCode"
              placeholder="მაგ: #1234 ან 14B"
              value={doorCode}
              onChange={(e) => setDoorCode(e.target.value)}
              className="h-10"
            />
          </div>

          <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="courierNote">შენიშვნა ასისტენტისთვის</Label>
              <span className="text-xs text-muted-foreground">არასავალდებულო</span>
            </div>
            <Input
              id="courierNote"
              placeholder="მაგ: ლიფტის მარცხნივ, ყავისფერი კარი"
              value={courierNote}
              onChange={(e) => setCourierNote(e.target.value)}
              className="h-10"
            />
          </div>

          <label
            htmlFor="agreedTerms"
            className="mt-1 flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs leading-relaxed text-muted-foreground transition-colors has-[:checked]:border-foreground/30 has-[:checked]:bg-muted/40 has-[:checked]:text-foreground"
          >
            <input
              id="agreedTerms"
              type="checkbox"
              checked={agreedTerms}
              onChange={(e) => setAgreedTerms(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span>
              ვეთანხმები{" "}
              <Link
                href="/terms"
                target="_blank"
                onClick={(e) => e.stopPropagation()}
                className="font-medium text-foreground underline underline-offset-4"
              >
                მომსახურების პირობებს
              </Link>
              ,{" "}
              <Link
                href="/privacy"
                target="_blank"
                onClick={(e) => e.stopPropagation()}
                className="font-medium text-foreground underline underline-offset-4"
              >
                კონფიდენციალურობის პოლიტიკას
              </Link>{" "}
              და{" "}
              <Link
                href="/refund-policy"
                target="_blank"
                onClick={(e) => e.stopPropagation()}
                className="font-medium text-foreground underline underline-offset-4"
              >
                თანხის დაბრუნების პოლიტიკას
              </Link>
              .
            </span>
          </label>

          {error && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="mt-1 flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setError(null);
                setStep(1);
              }}
              className="h-10"
            >
              <ArrowLeft className="size-4" />
              უკან
            </Button>
            <Button
              type="submit"
              disabled={submitting || loadingBuildings || !agreedTerms}
              className="h-10 flex-1"
            >
              {submitting ? "იქმნება ანგარიში…" : "რეგისტრაცია"}
            </Button>
          </div>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        უკვე გაქვთ ანგარიში?{" "}
        <Link
          href="/login"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          შესვლა
        </Link>
      </p>
    </div>
  );
}
