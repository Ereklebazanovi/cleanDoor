"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  Gauge,
  History,
  House,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Settings,
  Sparkles,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { BrandLoader } from "@/components/app-shell/BrandLoader";
import { NotificationsBell } from "@/components/app-shell/NotificationsBell";
import type { UserRole } from "@/types";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon };

const NAV: Record<UserRole, NavItem[]> = {
  admin: [
    { href: "/admin", label: "მთავარი", icon: LayoutDashboard },
    { href: "/admin/density", label: "სიმჭიდროვე", icon: Gauge },
    { href: "/admin/buildings", label: "კორპუსები", icon: Building2 },
    { href: "/admin/users", label: "აბონენტები", icon: Users },
    { href: "/admin/leads", label: "ადრეული წვდომა", icon: Inbox },
    { href: "/admin/settings", label: "პარამეტრები", icon: Settings },
  ],
  user: [
    { href: "/portal", label: "მთავარი", icon: House },
    { href: "/portal/history", label: "ისტორია", icon: History },
    { href: "/account", label: "ანგარიში", icon: UserRound },
  ],
  courier: [
    { href: "/staff", label: "დღის რიგი", icon: ListChecks },
    { href: "/account", label: "ანგარიში", icon: UserRound },
  ],
};

const ROLE_LABEL: Record<UserRole, string> = {
  user: "აბონენტი",
  courier: "ასისტენტი",
  admin: "ადმინისტრატორი",
};

function initials(name: string) {
  return name.trim().slice(0, 2).toUpperCase() || "•";
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { firebaseUser, profile, loading, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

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

  const items = profile ? NAV[profile.role] : [];

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/80 px-4 backdrop-blur md:px-6">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="size-4" />
          </span>
          <span className="font-heading text-lg tracking-wide">Clean Door</span>
        </Link>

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
        {/* Desktop sidebar */}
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

        {/* Main content */}
        <main className="min-w-0 flex-1 pb-24 md:pb-10">{children}</main>
      </div>

      {/* Mobile bottom nav (safe-area aware for iPhone home indicator) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-stretch border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {items.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "relative flex flex-1 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors",
                active ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {active && (
                <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />
              )}
              <item.icon className="size-5" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
