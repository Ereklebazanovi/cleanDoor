"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  CheckCircle2,
  CreditCard,
  Hourglass,
  Package,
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

  useEffect(() => {
    if (!firebaseUser) return;
    return subscribeNotifications(firebaseUser.uid, setItems);
  }, [firebaseUser]);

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
    <div className="relative">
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
        <>
          {/* click-outside backdrop */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          {/* Mobile: viewport-anchored sheet under the header. Desktop: dropdown. */}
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
        </>
      )}
    </div>
  );
}
