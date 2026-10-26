"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Building2,
  ClipboardList,
  History,
  Home,
  Inbox,
  LayoutDashboard,
  MoreHorizontal,
  SlidersHorizontal,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Wordmark } from "@/components/Wordmark";
import { NotificationsBell } from "@/components/app-shell/NotificationsBell";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { subscribeNewLeadCount } from "@/lib/leads";
import { subscribeOpenBagRequestCount } from "@/lib/bagRequests";
import { subscribeOpenProblemReportCount } from "@/lib/problemReports";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Match exact pathname only (defaults to prefix match for nested routes). */
  exact?: boolean;
  /** Live badge source (currently only `"leads"` for admin's მოთხოვნები tab). */
  badge?: "leads";
}

/**
 * Navigation items per role.
 *
 * Keep each list to ≤5 items so the mobile bottom bar never scrolls or wraps.
 * Labels are short Georgian nouns that fit under a 20px icon at 11px type.
 *
 * Sign-out deliberately lives inside `/account` rather than the header or
 * tab bar: it is a rare, destructive-adjacent action and should not compete
 * with primary navigation on a 375px screen.
 */
const NAV: Record<UserRole, NavItem[]> = {
  user: [
    { href: "/portal", label: "მთავარი", icon: Home, exact: true },
    { href: "/portal/history", label: "ისტორია", icon: History },
    { href: "/account", label: "ანგარიში", icon: UserRound },
  ],
  courier: [
    { href: "/staff", label: "დღის განრიგი", icon: ClipboardList },
    { href: "/account", label: "ანგარიში", icon: UserRound },
  ],
  admin: [
    { href: "/admin", label: "მთავარი", icon: LayoutDashboard, exact: true },
    { href: "/admin/money", label: "გადახდები", icon: Wallet },
    { href: "/admin/users", label: "აბონენტები", icon: Users },
    { href: "/admin/buildings", label: "კორპუსები", icon: Building2 },
    { href: "/admin/leads", label: "მოთხოვნები", icon: Inbox, badge: "leads" },
    { href: "/admin/settings", label: "პარამეტრები", icon: SlidersHorizontal },
    { href: "/staff", label: "დღის განრიგი", icon: ClipboardList },
  ],
};

const ADMIN_MOBILE_MORE_HREFS = new Set([
  "/admin/buildings",
  "/admin/leads",
  "/admin/settings",
]);

const ROLE_TAG: Partial<Record<UserRole, string>> = {
  courier: "კურიერი",
  admin: "ადმინი",
};

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function initialsOf(name?: string, email?: string): string {
  const src = (name && name.trim()) || email || "";
  if (!src) return "•";
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

/**
 * Authenticated application chrome:
 *   - Top bar with brand wordmark, desktop nav, notifications, and profile chip.
 *   - Fixed bottom tab bar on mobile (`md:hidden`) for instant thumb navigation.
 *
 * Mounts once at the `(app)` route-group layout so route transitions preserve
 * the shell, the notification listener, and scroll position in the header.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const pathname = usePathname() ?? "";
  const role: UserRole = profile?.role ?? "user";
  const items = NAV[role] ?? NAV.user;
  const mobileBarItems =
    role === "admin"
      ? items.filter((item) => !ADMIN_MOBILE_MORE_HREFS.has(item.href))
      : items;
  const mobileMoreItems =
    role === "admin"
      ? items.filter((item) => ADMIN_MOBILE_MORE_HREFS.has(item.href))
      : [];
  const moreActive = mobileMoreItems.some((item) => isActive(pathname, item));
  const [moreOpen, setMoreOpen] = useState(false);

  // Live count of things waiting in "მოთხოვნები" (admin only): new building
  // leads + open bag requests + open problem reports. Three tiny listeners so
  // the badge stays truthful whichever queue grows.
  const isAdmin = profile?.role === "admin";
  const [leadCount, setLeadCount] = useState(0);
  const [bagCount, setBagCount] = useState(0);
  const [problemCount, setProblemCount] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    const u1 = subscribeNewLeadCount(setLeadCount);
    const u2 = subscribeOpenBagRequestCount(setBagCount);
    const u3 = subscribeOpenProblemReportCount(setProblemCount);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [isAdmin]);
  const openLeads = isAdmin ? leadCount + bagCount + problemCount : 0;

  const homeHref =
    role === "admin" ? "/admin" : role === "courier" ? "/staff" : "/portal";
  const accountActive = pathname === "/account" || pathname.startsWith("/account/");

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
          <div className="flex items-center gap-6">
            <Wordmark href={homeHref} Tag={ ROLE_TAG[role] } />

            <nav aria-label="მთავარი მენიუ" className="hidden items-center gap-1 md:flex">
              {items.map((item) => {
                const active = isActive(pathname, item);
                const Icon = item.icon;
                const count = item.badge === "leads" ? openLeads : 0;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
                      active
                        ? "bg-primary/15 text-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4" />
                    {item.label}
                    {count > 0 && (
                      <span
                        aria-label={`${count} ახალი მოთხოვნა`}
                        className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums"
                      >
                        {count}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-1.5">
            <NotificationsBell />
            <Link
              href="/account"
              aria-label="ანგარიში"
              aria-current={accountActive ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-2 rounded-full border pl-1 pr-2.5 text-xs font-medium transition-colors hover:bg-muted",
                accountActive && "border-primary bg-primary/10",
              )}
            >
              <span className="grid size-7 place-items-center rounded-full bg-primary/20 text-[11px] font-semibold text-foreground">
                {initialsOf(profile?.name, profile?.email)}
              </span>
              <span className="hidden max-w-32 truncate sm:inline">
                {profile?.name || "ანგარიში"}
              </span>
            </Link>
          </div>
        </div>
      </header>

      {/* Bottom padding reserves space for the fixed mobile tab bar (+ iOS home indicator). */}
      <main className="flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        {children}
      </main>

      {items.length > 1 && (
        <nav
          aria-label="მთავარი მენიუ"
          className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        >
          <div
            className="mx-auto grid max-w-lg"
            style={{
              gridTemplateColumns: `repeat(${mobileBarItems.length + (mobileMoreItems.length > 0 ? 1 : 0)}, minmax(0, 1fr))`,
            }}
          >
            {mobileBarItems.map((item) => {
              const active = isActive(pathname, item);
              const Icon = item.icon;
              const count = item.badge === "leads" ? openLeads : 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors",
                    active
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {active && (
                    <span
                      aria-hidden
                      className="absolute top-0 h-0.5 w-6 rounded-full bg-primary"
                    />
                  )}
                  <span className="relative">
                    <Icon className={cn("size-5", active && "text-primary")} />
                    {count > 0 && (
                      <span
                        aria-label={`${count} ახალი მოთხოვნა`}
                        className="absolute -top-1 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums"
                      >
                        {count}
                      </span>
                    )}
                  </span>
                  <span className="max-w-full truncate leading-tight">
                    {item.label}
                  </span>
                </Link>
              );
            })}

            {mobileMoreItems.length > 0 && (
              <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
                <DialogTrigger
                  render={
                    <button
                      type="button"
                      className={cn(
                        "relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors",
                        moreActive
                          ? "text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {moreActive && (
                        <span
                          aria-hidden
                          className="absolute top-0 h-0.5 w-6 rounded-full bg-primary"
                        />
                      )}
                      <span className="relative">
                        <MoreHorizontal
                          className={cn("size-5", moreActive && "text-primary")}
                        />
                        {openLeads > 0 && (
                          <span
                            aria-label={`${openLeads} ახალი მოთხოვნა`}
                            className="absolute -top-1 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums"
                          >
                            {openLeads}
                          </span>
                        )}
                      </span>
                      <span className="max-w-full truncate leading-tight">
                        მეტი
                      </span>
                    </button>
                  }
                />
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>მეტი</DialogTitle>
                  </DialogHeader>
                  <div className="grid gap-1">
                    {mobileMoreItems.map((item) => {
                      const active = isActive(pathname, item);
                      const Icon = item.icon;
                      const count = item.badge === "leads" ? openLeads : 0;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setMoreOpen(false)}
                          className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                            active
                              ? "bg-primary/15 text-foreground"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          <Icon
                            className={cn("size-4", active && "text-primary")}
                          />
                          <span className="flex-1">{item.label}</span>
                          {count > 0 && (
                            <span
                              aria-label={`${count} ახალი მოთხოვნა`}
                              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums"
                            >
                              {count}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </DialogContent>
              </Dialog>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
