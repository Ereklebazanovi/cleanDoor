/**
 * Clean Door — service worker.
 *
 * 🚧 DELIBERATELY ALMOST EMPTY. It exists for two reasons and no others:
 *
 *   1. Android treats a site with a service worker as a real install (an app
 *      in the launcher) rather than a bookmark shortcut.
 *   2. Losing signal in a stairwell should show our page, not the browser's
 *      dinosaur. The courier works in exactly those places.
 *
 * ⚠️ It caches NO HTML and NO application data, and that is the whole safety
 * argument. This app is a live view of Firestore: a cached screen is a screen
 * showing a visit that already happened, a subscription that has already
 * lapsed, or a route that has already changed.
 *
 * Exactly two things are cached, and neither can go stale:
 *
 *   · the offline notice, which contains no data at all;
 *   · files under `/_next/static/`, whose FILENAME is derived from their
 *     contents. Changing the code changes the URL, so an old entry is never
 *     served in place of a new one - it is simply never asked for again.
 *
 * Everything else, including every Firestore read, write and websocket, is
 * passed straight through untouched.
 *
 * 🔥 Escape hatch: if this ever misbehaves in the wild, replace the body of
 * this file with `self.registration.unregister()` inside the activate handler
 * and deploy. Browsers re-check this script on navigation, so the bad worker
 * removes itself. Do NOT simply delete the file: a 404 leaves the installed
 * worker running on every device that already has it.
 */

const VERSION = "v1";
const CACHE = `clean-door-${VERSION}`;
const OFFLINE_URL = "/offline";

/**
 * Build output with a content hash in the filename. Safe to keep forever and
 * safe to serve without asking: a different build produces a different name.
 */
const IMMUTABLE = "/_next/static/";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // `cache: "reload"` so a new deploy fetches a fresh copy of the notice
      // instead of the one sitting in the HTTP cache.
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" })))
      // A failed precache must not block activation: an install that throws
      // leaves the previous worker in place forever.
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Without this, routing every navigation through the worker delays the
      // request until the worker has booted. Preload runs it in parallel.
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable().catch(() => undefined);
      }
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // 🚨 The line that keeps this worker away from Firestore. Anything that is
  // not a plain GET belongs to the app, not to us.
  if (request.method !== "GET") return;

  // ── Immutable build output: cache first, and never revalidate ────────────
  //
  // Worth doing even though these already carry `max-age=31536000, immutable`:
  // Android evicts the HTTP cache under storage pressure, and a service worker
  // cache is not swept the same way. It is also what makes the shell available
  // at all with no signal, now that Firestore keeps the DATA on disk too.
  if (new URL(request.url).pathname.startsWith(IMMUTABLE)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        // Only store a real success. An opaque or error response cached here
        // would break the page for as long as the entry survives.
        if (response.ok) cache.put(request, response.clone());
        return response;
      })(),
    );
    return;
  }

  // Everything else that is not a page load is none of our business.
  if (request.mode !== "navigate") return;

  event.respondWith(
    (async () => {
      try {
        // The preload is an optimisation, so its failure must not be mistaken
        // for being offline. Swallowed separately: folding it into the catch
        // below served the offline notice to people whose connection was fine
        // and whose preload had merely been cancelled.
        const preloaded = await Promise.resolve(event.preloadResponse).catch(
          () => undefined,
        );
        if (preloaded) return preloaded;
        return await fetch(request);
      } catch {
        // Offline. Not an error worth reporting: it is the case this worker
        // was written for.
        const cache = await caches.open(CACHE);
        const offline = await cache.match(OFFLINE_URL);
        return (
          offline ??
          new Response("კავშირი არ არის.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          })
        );
      }
    })(),
  );
});
