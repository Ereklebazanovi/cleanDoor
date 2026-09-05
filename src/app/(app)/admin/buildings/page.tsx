"use client";

import { useEffect, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeading } from "@/components/app-shell/PageHeading";
import { BuildingsList } from "@/components/admin/BuildingsList";
import { BuildingForm } from "@/components/admin/BuildingForm";
import { subscribeBuildings, type BuildingWithId } from "@/lib/buildings";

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
      <Buildings />
    </AuthGate>
  );
}

function Buildings() {
  const [buildings, setBuildings] = useState<BuildingWithId[]>([]);
  useEffect(() => subscribeBuildings(setBuildings), []);

  return (
    <div className="p-4 md:p-8">
      <PageHeading
        title="კორპუსები"
        description="კორპუსი იხსნება მაშინ, როცა იქ საკმარისი მეზობელი დაგროვდება. გახსნის შემდეგ ისინი მიიღებენ SMS-ს და შეძლებენ გამოწერას."
      />
      <BuildingsList />
      <div className="mt-10 border-t pt-6">
        <BuildingForm buildings={buildings} />
      </div>
    </div>
  );
}
