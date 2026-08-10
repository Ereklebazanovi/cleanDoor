"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Share, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * "Add Clean Door to your home screen."
 *
 * 📱 Why this exists at all: the manifest only makes the app installable, it
 * does not ask anyone to install it, and almost nobody finds a browser menu on
 * their own. The icon is what brings a client back between SMS messages, so
 * the ask is worth making once.
 *
 * ⚠️ Once. It is shown after the first completed visit (the caller decides
 * that), and dismissing it is permanent. A concierge brand that nags about
 * installing itself has already lost the argument it is making.
 *
 * Two platforms, two behaviours:
 *   Android/Chrome  fires `beforeinstallprompt`, which we capture and replay
 *                   from our own button, so the ask happens in our words.
 *   iOS/Safari      fires nothing and has no API. The only route is Share →
 *                   Add to Home Screen, so all we can do is point at it.
 * Anywhere else, this renders nothing.
 */

const DISMISS_KEY = "cd:install-dismissed";

/** Not in lib.dom yet: Chrome-only, and still not on a standards track. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface Snapshot {
  /** Already launched from the home screen, so there is nothing to offer. */
  standalone: boolean;
  ios: boolean;
  dismissed: boolean;
}

/**
 * What the server renders. `standalone: true` means "show nothing", which is
 * the right guess to hydrate against: a prompt that flashes on screen and then
 * vanishes is worse than one that appears a frame late.
 */
const SERVER: Snapshot = { standalone: true, ios: false, dismissed: true };

let snapshot: Snapshot | null = null;
const listeners = new Set<() => void>();

function read(): Snapshot {
  if (snapshot) return snapshot;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  let dismissed = false;
  try {
    dismissed = window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    // Storage can throw outright in private mode. Not a reason to hide.
  }
  snapshot = {
    standalone:
      window.matchMedia("(display-mode: standalone)").matches ||
      nav.standalone === true,
    ios: /iphone|ipad|ipod/i.test(nav.userAgent),
    dismissed,
  };
  return snapshot;
}

function invalidate() {
  snapshot = null;
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", invalidate);
  window.addEventListener("storage", invalidate);
  return () => {
    listeners.delete(onChange);
    media.removeEventListener("change", invalidate);
    window.removeEventListener("storage", invalidate);
  };
}

export function InstallPrompt() {
  const { standalone, ios, dismissed } = useSyncExternalStore(
    subscribe,
    read,
    () => SERVER,
  );
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(
    null,
  );

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      // Suppress Chrome's own bar so there is exactly one ask on screen.
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () =>
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const close = useCallback(() => {
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Private mode: it reappears next session. Acceptable.
    }
    invalidate();
  }, []);

  const install = useCallback(async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    // Spent either way: the event cannot be replayed, and someone who said no
    // to the system dialog should not be asked again by ours.
    setDeferred(null);
    close();
  }, [deferred, close]);

  if (standalone || dismissed) return null;
  if (!deferred && !ios) return null;

  return (
    <div className="mt-4 flex items-start gap-3 rounded-lg border border-border px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-sm font-medium">დაამატეთ მთავარ ეკრანზე</p>

        {deferred ? (
          <>
            <p className="text-xs leading-relaxed text-muted-foreground">
              ვიზიტის სტატუსი ერთი შეხებით გაიხსნება, ბრაუზერის ზოლის გარეშე.
            </p>
            <div>
              <Button size="sm" onClick={install}>
                დაყენება
              </Button>
            </div>
          </>
        ) : (
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-relaxed text-muted-foreground">
            დააჭირეთ
            <Share className="size-3.5 shrink-0" aria-label="გაზიარება" />
            და აირჩიეთ
            <SquarePlus className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="font-medium text-foreground">
              Add to Home Screen
            </span>
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={close}
        aria-label="დახურვა"
        className="-mr-1 -mt-1 rounded p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
