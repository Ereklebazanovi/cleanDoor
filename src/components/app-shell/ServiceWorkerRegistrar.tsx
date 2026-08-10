"use client";

import { useEffect } from "react";

/**
 * Registers `/sw.js` once, on the client, in production only.
 *
 * ⚠️ Production only on purpose. A service worker in `next dev` intercepts
 * navigations while Turbopack is rewriting the very pages it is intercepting,
 * which turns an ordinary edit into a mystery about whether you are looking at
 * your change or a copy of it. Test it with `npm run build && npm start`.
 *
 * Failure is swallowed: the worker only adds the offline notice and Android's
 * install treatment, so a browser that refuses it loses nothing that the app
 * depends on.
 */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  return null;
}
