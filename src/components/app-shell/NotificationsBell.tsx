"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bell,
  CheckCircle2,
  CreditCard,
  Hourglass,
  Package,
  UserPlus,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  subscribeNotifications,
  markAllRead,
  type NotificationWithId,
} from "@/lib/notifications";
import { formatGeorgianDateShort, formatGeorgianTime } from "@/lib/date";
import type { NotificationType } from "@/types";
import { cn } from "@/lib/utils";

const TYPE_ICON: Record<
  NotificationType,
  { icon: typeof Bell; className: string }
> = {
  pickup_done: {
    icon: CheckCircle2,
    className: "text-emerald-600 dark:text-emerald-400",
  },
  pickup_failed: { icon: XCircle, className: "text-red-500" },
  subscription: { icon: CreditCard, className: "text-foreground" },
  waitlist: { icon: Hourglass, className: "text-primary" },
  bags: { icon: Package, className: "text-foreground" },
  // The only kind an admin, rather than a client, is meant to read.
  staff: { icon: UserPlus, className: "text-primary" },
};

function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = formatGeorgianTime(d);
  return sameDay ? time : `${formatGeorgianDateShort(d)}, ${time}`;
}

export function NotificationsBell() {
  const { firebaseUser } = useAuth();
  const [items, setItems] = useState<NotificationWithId[]>([]);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    return subscribeNotifications(firebaseUser.uid, setItems);
  }, [firebaseUser]);

  /**
   * Close on a tap anywhere else, or on Escape.
   *
   * ⚠️ This replaced a full-screen backdrop div, which is the usual way to do
   * it and DID NOT WORK HERE. The header carries `backdrop-blur`, and any
   * `backdrop-filter` makes an element the containing block for its
   * position-fixed descendants: `fixed inset-0` therefore resolved against the
   * 56px header strip instead of the viewport, so every tap below the header
   * missed it. The panel looked right because it sits inside that strip's
   * width anyway, which is why this survived until somebody tried to close it.
   *
   * A document listener has no geometry to get wrong. `pointerdown` rather
   * than `click`, so the panel is gone before the tap has finished landing.
   */
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const unread = items.filter((n) => !n.read);

  function onOpenToggle() {
    const next = !open;
    setOpen(next);
    // Opening the panel marks everything as read (fire-and-forget).
    if (next && unread.length > 0) {
      void markAllRead(unread.map((n) => n.id)).catch(() => {});
    }
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        onClick={onOpenToggle}
        aria-label={`შეტყობინებები${unread.length ? ` (${unread.length} წაუკითხავი)` : ""}`}
        className="relative grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Bell className="size-4" />
        {unread.length > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-4 text-white">
            {unread.length > 9 ? "9+" : unread.length}
          </span>
        )}
      </button>

      {open && (
        /* Mobile: viewport-anchored sheet under the header. Desktop: dropdown. */
        <div className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-xl border bg-popover shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80">
          <div className="border-b px-4 py-2.5 text-sm font-semibold">
            შეტყობინებები
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              შეტყობინებები ჯერ არ არის.
            </p>
          ) : (
            <ul className="max-h-96 overflow-y-auto">
              {items.map((n) => {
                const { icon: Icon, className } = TYPE_ICON[n.type];
                return (
                  <li
                    key={n.id}
                    className={cn(
                      "flex gap-3 border-b px-4 py-3 text-sm last:border-b-0",
                      !n.read && "bg-primary/5",
                    )}
                  >
                    <Icon className={cn("mt-0.5 size-4 shrink-0", className)} />
                    <div className="min-w-0 flex-1">
                      <p className="leading-snug">{n.body}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {when(n.createdAt)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
