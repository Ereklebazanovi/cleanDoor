"use client";

import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { BuildingsList } from "@/components/admin/BuildingsList";
import { BuildingsManager } from "@/components/admin/BuildingsManager";

/**
 * Buildings, all of it, on one screen.
 *
 * Merged with `/admin/density` on 2026-09-05. Two screens both answered "what
 * is happening with our buildings", which meant the same question got asked in
 * two places and neither was the obvious one to open.
 */
export default function AdminBuildingsPage() {
  return (
    <AuthGate allow={["admin"]}>
      <div className="p-4 md:p-8">
        <PageHeading
          title="კორპუსები"
          description="კორპუსი იხსნება მაშინ, როცა იქ საკმარისი მეზობელი დაგროვდება. გახსნის შემდეგ ისინი მიიღებენ SMS-ს და შეძლებენ გამოწერას."
        />
        <BuildingsList />
        <div className="mt-10 border-t pt-6">
          <BuildingsManager />
        </div>
      </div>
    </AuthGate>
  );
}
