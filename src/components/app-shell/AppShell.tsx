"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Banknote,
  Building2,

  History,
  House,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MoreHorizontal,
  Settings,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Wordmark } from "@/components/Wordmark";
import { BrandLoader } from "@/components/app-shell/BrandLoader";
import { NotificationsBell } from "@/components/app-shell/NotificationsBell";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ROLE_LABEL } from "@/lib/users";
import type { UserRole } from "@/types";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon };

const NAV: Record<UserRole, NavItem[]> = {
  admin: [
    { href: "/admin", label: "მთავარი", icon: LayoutDashboard },
    // Second, not last: recording payments is the most repeated admin act of
    // the month, and until TBC calls the webhook it is the only way money
    // enters the system.
    { href: "/admin/money", label: "გადახდები", icon: Banknote },
    { href: "/admin/buildings", label: "კორპუსები", icon: Building2 },
    { href: "/admin/users", label: "აბონენტები", icon: Users },
    // 📮 "ადრეული წვდომა" until 2026-09-07. The page also holds building
    // requests from registered clients who cannot be served until an admin
    // acts, and nobody looks for those under a marketing heading.
    { href: "/admin/leads", label: "მოთხოვნები", icon: Inbox },
    // 🚚 The courier's screen, as an ordinary destination. There was no link to
    // it anywhere in this menu, so an admin who wanted to see the round had to
    // type the address, and the menu then rearranged itself around them. Both
    // problems came from the same missing row.
    { href: "/staff", label: "დღის განრიგი", icon: ListChecks },
    // 📜 Who did what, and when. See `@/lib/audit`.
    { href: "/admin/history", label: "ისტორია", icon: History },
    { href: "/admin/settings", label: "პარამეტრები", icon: Settings },
  ],
  user: [
    { href: "/portal", label: "მთავარი", icon: House },
    { href: "/portal/history", label: "ისტორია", icon: History },
    { href: "/account", label: "ანგარიში", icon: UserRound },
  ],
  /**
   * Empty, and deliberately so since 2026-09-07.
   *
   * 🚚 A courier has exactly one screen, `/staff`, and the role redirect on
   * `/dashboard` already sends them straight to it. A sidebar and a bottom
   * nav bar existed only to offer a SECOND destination, `/account`, whose
   * whole content was a sign-out button already sitting in the header above.
   * On a phone in a stairwell that second bar was pure chrome around a single
   * task: it is gone, and so is the padding reserved for it, so `/staff` now
   * uses the full height of the screen it was built for.
   */
  courier: [],
};

/**
 * 📱 The admin's phone bar: these four, and "მეტი" for the rest.
 *
 * Seven cells did not fit a phone: Georgian labels are single long words, so
 * they shrank, wrapped mid-word, or both. These four are what an admin opens
 * on the move; buildings, requests and settings are desk work and sit one tap
 * further, in a dialog. The sidebar on a wider screen still lists all seven.
 */
const ADMIN_PHONE_BAR = ["/admin", "/admin/money", "/admin/users", "/staff"];

function initials(name: string) {
  return name.trim().slice(0, 2).toUpperCase() || "•";
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { firebaseUser, profile, loading, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!loading && !firebaseUser) router.replace("/login");
  }, [loading, firebaseUser, router]);

  if (loading || !firebaseUser) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <BrandLoader />
      </div>
    );
  }

  /**
   * The bar follows the ROLE, and nothing else.
   *
   * 🚚 It briefly followed the SCREEN as well: an admin standing on `/staff`
   * was given the courier's menu plus a link back. That was aimed at a real
   * complaint - the courier screen carrying links to money and settings - but
   * it treated the symptom. A real courier has always seen the right two
   * links; the only person who ever saw the wrong menu was an admin testing
   * without a courier account, and for them the cure was worse: the menu
   * changed under their thumb, and stepping onto `/account` changed it back,
   * which reads as being thrown out of the screen you were on.
   *
   * `/staff` is a row in the admin menu now (above), so an admin walks in and
   * out of it like anywhere else, and nothing rearranges itself. Deleted on
   * 2026-09-06, one day after it was added.
   */
  const items = profile ? NAV[profile.role] : [];
  const isAdmin = profile?.role === "admin";
  const barItems = isAdmin
    ? items.filter((item) => ADMIN_PHONE_BAR.includes(item.href))
    : items;
  const moreItems = isAdmin
    ? items.filter((item) => !ADMIN_PHONE_BAR.includes(item.href))
    : [];
  const moreActive = moreItems.some((item) => item.href === pathname);

  /**
   * Admin carries seven destinations, user three, courier none. Seven equal
   * cells on a 375px phone give each label ~53px, which is narrower than
   * "სიმჭიდროვე" at the normal size, so the labels used to run into each
   * other. Since 2026-10-26 the admin's phone bar is five cells (see
   * `ADMIN_PHONE_BAR`) and keeps the compact type.
   *
   * The labels themselves are not negotiable (they are fixed product
   * copy), and a horizontally scrolling tab bar was rejected: it hides
   * destinations behind a gesture with no affordance, which is the one thing a
   * bottom bar exists to prevent. So the bar adapts instead: smaller type, a
   * smaller icon, and room for a label to wrap to a second line.
   */
  const compact = barItems.length + (moreItems.length > 0 ? 1 : 0) > 4;
  const hasNav = items.length > 0;

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/80 px-4 backdrop-blur md:px-6">
        <Wordmark />

        <div className="flex items-center gap-3">
          <NotificationsBell />
          {profile && (
            <div className="flex items-center gap-2">
              <div className="hidden text-right sm:block">
                <div className="text-sm leading-tight font-medium">
                  {profile.name}
                </div>
                <div className="text-xs leading-tight text-muted-foreground">
                  {ROLE_LABEL[profile.role]}
                </div>
              </div>
              <span className="grid size-8 place-items-center rounded-full bg-muted text-xs font-semibold">
                {initials(profile.name)}
              </span>
            </div>
          )}
          <button
            onClick={() => signOut()}
            aria-label="გასვლა"
            className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1">
        {/* Desktop sidebar. Absent entirely for a role with no destinations
            (courier) rather than rendered empty: an empty bordered column is
            still a sidebar, just an unexplained one. */}
        {hasNav && (
          <aside className="hidden w-56 shrink-0 border-r p-3 md:block">
            <nav className="flex flex-col gap-1">
              {items.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <item.icon className="size-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </aside>
        )}

        {/* Main content. The bottom padding exists to keep the mobile nav bar
            from covering the last row of content; with no nav bar (courier)
            there is nothing to clear, so the screen gets the height back. */}
        <main
          className={cn(
            "min-w-0 flex-1 md:pb-10",
            !hasNav ? "pb-4" : compact ? "pb-28" : "pb-24",
          )}
        >
          {children}
        </main>
      </div>

      {/* Mobile bottom nav (safe-area aware for iPhone home indicator) */}
      {hasNav && (
        <nav
          className={cn(
            "fixed inset-x-0 bottom-0 z-30 flex items-stretch border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden",
            compact ? "h-19" : "h-16",
          )}
        >
          {barItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "relative flex min-w-0 flex-1 flex-col items-center justify-center px-0.5 text-center font-medium leading-tight transition-colors",
                  compact ? "gap-0.5 text-[10px]" : "gap-1 text-xs",
                  active ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />
                )}
                <item.icon className={compact ? "size-4" : "size-5"} />
                {/* `min-w-0` on the cell plus a full-width, clipped span.
                    Georgian nav labels are single long words with no break
                    opportunity, so at 320px "სიმჭიდროვე" is wider than its
                    49px share and used to run straight over its neighbour.
                    Measured, not assumed. `overflow-wrap: anywhere` lets such
                    a word take a second line instead of escaping, and
                    `overflow-hidden` is the guarantee that nothing can ever
                    cross into the next cell. */}
                <span className="w-full overflow-hidden wrap-anywhere">
                  {item.label}
                </span>
              </Link>
            );
          })}
          {moreItems.length > 0 && (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={cn(
                "relative flex min-w-0 flex-1 flex-col items-center justify-center px-0.5 text-center font-medium leading-tight transition-colors",
                compact ? "gap-0.5 text-[10px]" : "gap-1 text-xs",
                moreActive ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {moreActive && (
                <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />
              )}
              <MoreHorizontal className={compact ? "size-4" : "size-5"} />
              <span className="w-full overflow-hidden wrap-anywhere">მეტი</span>
            </button>
          )}
        </nav>
      )}

      {moreItems.length > 0 && (
        <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>მეტი</DialogTitle>
            </DialogHeader>
            <nav className="grid gap-1">
              {moreItems.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-3 text-base font-medium transition-colors",
                      active
                        ? "bg-foreground text-background"
                        : "text-foreground hover:bg-muted",
                    )}
                  >
                    <item.icon className="size-5" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
