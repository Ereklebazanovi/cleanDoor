"use client";

import { AuthGate } from "@/components/AuthGate";
import { UsersManager } from "@/components/admin/UsersManager";
import { PageHeading } from "@/components/app-shell/PageHeading";

/**
 * `/admin/users` — every subscriber, which building they are in, and whether
 * they are paid up.
 *
 * Moved out of `/admin` on 2026-08-31 because a roster of dozens of flats does
 * not belong on the morning overview.
 */
export default function AdminUsersPage() {
  return (
    <AuthGate allow={["admin"]}>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-6">
        <PageHeading
          title="აბონენტები"
          subtitle="აბონენტების სია, გამოწერის სტატუსი და კორპუსის მინიჭება."
        />
        <UsersManager />
      </div>
    </AuthGate>
  );
}
