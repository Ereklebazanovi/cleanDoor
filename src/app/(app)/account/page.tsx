"use client";

import { LogOut, Mail, MapPin, Phone, UserRound } from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { useAuth } from "@/context/AuthContext";
import type { UserRole } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const ROLE_LABEL: Record<UserRole, string> = {
  user: "მომხმარებელი",
  courier: "კონსიერჟი",
  admin: "ადმინისტრატორი",
};

function initials(name: string) {
  return name.trim().slice(0, 2).toUpperCase() || "•";
}

export default function AccountPage() {
  return (
    <AuthGate>
      <Account />
    </AuthGate>
  );
}

function Account() {
  const { profile, firebaseUser, signOut } = useAuth();

  return (
    <div className="mx-auto w-full max-w-lg p-4 md:p-8">
      <PageHeading title="ანგარიში" />

      <Card className="overflow-hidden">
        {/* ink header band with avatar */}
        <div className="flex items-center gap-4 bg-foreground p-6 text-background">
          <span className="grid size-14 shrink-0 place-items-center rounded-full bg-primary font-heading text-lg text-primary-foreground">
            {profile ? initials(profile.name) : "•"}
          </span>
          <div className="min-w-0">
            <div className="truncate font-heading text-xl tracking-wide">
              {profile?.name ?? "იტვირთება…"}
            </div>
            {profile && (
              <span className="mt-1 inline-block rounded-full bg-background/10 px-2.5 py-0.5 text-xs text-background/70">
                {ROLE_LABEL[profile.role]}
              </span>
            )}
          </div>
        </div>

        <CardContent className="grid gap-1 pt-5">
          {profile && (
            <>
              <Row icon={Phone} label="ტელეფონი" value={profile.phone || "-"} />
              <Row
                icon={Mail}
                label="ელფოსტა"
                value={profile.email ?? firebaseUser?.email ?? "-"}
              />
              <Row
                icon={MapPin}
                label="მისამართი"
                value={profile.address || "-"}
              />
              <Row icon={UserRound} label="სტატუსი" value="აქტიური ანგარიში" />
            </>
          )}
          <div className="mt-4 border-t pt-4">
            <Button variant="outline" onClick={() => signOut()}>
              <LogOut className="size-4" />
              გასვლა
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Row({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Phone;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/50">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
        <Icon className="size-3.5" />
      </span>
      <span className="w-24 shrink-0 text-xs text-muted-foreground">
        {label}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">
        {value}
      </span>
    </div>
  );
}
