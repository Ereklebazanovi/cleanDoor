import { redirect } from "next/navigation";

/**
 * `/admin/density` was the density map: 553 lines, a Leaflet heat layer and
 * five colour-coded verdicts about whether a route was worth walking. It was
 * merged into `/admin/buildings` on 2026-09-05.
 *
 * Kept as a redirect rather than deleted so that a bookmark, a link in an old
 * message, or a founder's muscle memory lands somewhere useful instead of on a
 * 404 during the week they are learning the panel.
 */
export default function DensityRedirect() {
  redirect("/admin/buildings");
}
