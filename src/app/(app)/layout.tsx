import { AppShell } from "@/components/app-shell/AppShell";
import { BodySurface } from "@/components/app-shell/BodySurface";

/**
 * Every signed-in screen (`/portal`, `/staff`, `/admin`, `/account`).
 *
 * `surface-app` is what keeps the dashboards off the marketing site's night
 * palette: that palette lives on `:root`, so without this wrapper the app
 * inherits a black ground built for a dusk photograph rather than for hours of
 * dense lists and status colours. See the block of the same name in
 * `globals.css` for why the two surfaces are deliberately different.
 */
export default function AppGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="surface-app flex min-h-dvh flex-col">
      {/* Dialogs, sheets and toasts render outside this div. */}
      <BodySurface />
      <AppShell>{children}</AppShell>
    </div>
  );
}
