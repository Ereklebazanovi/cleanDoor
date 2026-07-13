"use client";

import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { BuildingsManager } from "@/components/admin/BuildingsManager";

export default function AdminBuildingsPage() {
  return (
    <AuthGate allow={["admin"]}>
      <div className="p-4 md:p-8">
        <PageHeading title="კორპუსები" description="სერვისის დაფარვის რუკა." />
        <BuildingsManager />
      </div>
    </AuthGate>
  );
}
