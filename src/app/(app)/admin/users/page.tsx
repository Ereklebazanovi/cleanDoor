"use client";

import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { UsersManager } from "@/components/admin/UsersManager";

export default function AdminUsersPage() {
  return (
    <AuthGate allow={["admin"]}>
      <div className="p-4 md:p-8">
        <PageHeading
          title="აბონენტები"
          description="სია დალაგებულია პრიორიტეტით: ჯერ ისინი, ვისაც ვადა გაუვიდა. პერსონალი იმართება პარამეტრებიდან."
        />
        <UsersManager />
      </div>
    </AuthGate>
  );
}
