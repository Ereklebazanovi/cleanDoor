"use client";

import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { SignOutButton } from "@/components/SignOutButton";
import { useAuth } from "@/context/AuthContext";
import type { UserRole } from "@/types";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const ROLE_LABEL: Record<UserRole, string> = {
  user: "მომხმარებელი",
  courier: "კურიერი",
  admin: "ადმინისტრატორი",
};

export default function AccountPage() {
  return (
    <AuthGate>
      <Account />
    </AuthGate>
  );
}

function Account() {
  const { profile } = useAuth();

  return (
    <div className="mx-auto w-full max-w-lg p-4 md:p-8">
      <PageHeading title="ანგარიში" description="თქვენი პროფილი." />

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            {profile ? profile.name : "იტვირთება…"}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {profile && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">როლი</dt>
              <dd>{ROLE_LABEL[profile.role]}</dd>
              <dt className="text-muted-foreground">ტელეფონი</dt>
              <dd>{profile.phone}</dd>
              <dt className="text-muted-foreground">მისამართი</dt>
              <dd>{profile.address}</dd>
            </dl>
          )}
          <div>
            <SignOutButton />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
