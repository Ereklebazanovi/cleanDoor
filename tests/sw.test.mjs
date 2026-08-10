/**
 * Clean Door — the service worker.
 *
 * This file is tested harder than its size suggests, because it is the only
 * code we ship that OUTLIVES a deploy. Every other mistake is fixed by pushing
 * a new build; a bad service worker is already installed on the phone and gets
 * to decide for itself whether it will fetch the fix.
 *
 * Three properties matter more than the rest, and all three are asserted:
 *
 *   1. Firestore is never touched. Reads, writes and websockets must pass
 *      through, or the app stops being a live view of the database and
 *      becomes a cache-coherence problem.
 *   2. Only content that CANNOT go stale is cached: the data-free offline
 *      notice, and build output whose filename is a hash of its own contents.
 *      No HTML, ever.
 *   3. Nothing that can fail ends in a hang. A precache that throws, a
 *      preload that is cancelled, an empty cache — each still answers.
 *
 * The worker is loaded as text and run against mocked globals rather than
 * imported, because it is written for the service-worker scope (`self`,
 * `caches`, `event.respondWith`) which Node does not provide.
 *
 * Run with: npm run test:sw
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, "..", "public", "sw.js"), "utf8");

/** The cache name the worker builds from its own VERSION constant. */
const CACHE = "clean-door-v1";
const ORIGIN = "https://www.cleandoor.ge";

/**
 * A fake service-worker global scope.
 *
 * `networkFails` simulates the stairwell: `fetch` rejects and precaching
 * throws. `networkNotOk` simulates a 404/500, which is a response but not one
 * worth keeping.
 */
function makeScope({
  networkFails = false,
  networkNotOk = false,
  seedOffline = false,
} = {}) {
  // A cache left over from an earlier VERSION, so activate has something to
  // prove it cleans up.
  const stores = new Map([["clean-door-STALE", new Map([["/junk", "old"]])]]);
  if (seedOffline) {
    stores.set(CACHE, new Map([["/offline", { body: "cached:/offline", from: "cache" }]]));
  }

  const log = { claimed: false, skipped: false, preloadEnabled: false, fetches: [] };

  const keyOf = (target) => (typeof target === "string" ? target : target.url);

  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async add(request) {
          if (networkFails) throw new Error("offline during install");
          const key = keyOf(request);
          store.set(key, { body: `cached:${key}`, from: "cache" });
        },
        async put(request, response) {
          store.set(keyOf(request), { ...response, from: "cache" });
        },
        async match(request) {
          return store.get(keyOf(request));
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
  };

  const handlers = {};
  const self = {
    addEventListener: (type, fn) => {
      handlers[type] = fn;
    },
    skipWaiting: () => {
      log.skipped = true;
    },
    clients: {
      claim: async () => {
        log.claimed = true;
      },
    },
    registration: {
      navigationPreload: {
        enable: async () => {
          log.preloadEnabled = true;
        },
      },
    },
  };

  const fetchImpl = async (request) => {
    log.fetches.push(keyOf(request));
    if (networkFails) throw new Error("network down");
    const response = {
      body: `network:${keyOf(request)}`,
      from: "network",
      ok: !networkNotOk,
      status: networkNotOk ? 404 : 200,
    };
    response.clone = () => ({ ...response });
    return response;
  };

  class RequestImpl {
    constructor(url) {
      this.url = url;
    }
  }
  class ResponseImpl {
    constructor(body, init) {
      this.body = body;
      Object.assign(this, init);
    }
  }

  // Parameters shadow the globals the worker expects.
  new Function("self", "caches", "fetch", "Response", "Request", SOURCE)(
    self,
    caches,
    fetchImpl,
    ResponseImpl,
    RequestImpl,
  );

  return { handlers, stores, log };
}

/** Fire one event and settle whatever the handler passed to waitUntil/respondWith. */
async function dispatch(handlers, type, event = {}) {
  let waited;
  let responded;
  handlers[type]({
    ...event,
    waitUntil: (promise) => {
      waited = promise;
    },
    respondWith: (promise) => {
      responded = promise;
    },
  });
  if (waited) await waited;
  return responded ? await responded : undefined;
}

const navigation = (path = "/portal") => ({
  method: "GET",
  mode: "navigate",
  url: `${ORIGIN}${path}`,
});

const asset = (path = "/_next/static/chunks/abc123.js") => ({
  method: "GET",
  mode: "no-cors",
  url: `${ORIGIN}${path}`,
});

describe("install", () => {
  test("precaches the offline notice and takes over immediately", async () => {
    const { handlers, stores, log } = makeScope();
    await dispatch(handlers, "install", {});

    assert.equal(log.skipped, true, "should call skipWaiting()");
    assert.ok(stores.has(CACHE), "the versioned cache should exist");
    assert.ok(
      stores.get(CACHE).has("/offline"),
      "the offline notice should be precached",
    );
  });

  test("survives a precache that fails", async () => {
    // An install that throws leaves the PREVIOUS worker in place forever, so
    // a client who first loads the app on a bad connection would never get
    // the new one. Failing soft is the whole point.
    const { handlers } = makeScope({ networkFails: true });
    await assert.doesNotReject(() => dispatch(handlers, "install", {}));
  });
});

describe("activate", () => {
  test("purges old caches, enables preload, claims open pages", async () => {
    const { handlers, stores, log } = makeScope();
    await dispatch(handlers, "install", {});
    await dispatch(handlers, "activate", {});

    assert.equal(log.preloadEnabled, true, "navigation preload should be on");
    assert.equal(log.claimed, true, "open pages should be claimed");
    assert.deepEqual(
      [...stores.keys()],
      [CACHE],
      "caches from earlier versions should be deleted",
    );
  });
});

describe("what is never intercepted", () => {
  test("Firestore and every other non-GET or third-party call passes through", async () => {
    // 🚨 The load-bearing assertion of this file. If the worker ever starts
    // answering these, Firestore stops being live.
    const { handlers } = makeScope();
    const passthrough = [
      { method: "GET", mode: "cors", url: "https://firestore.googleapis.com/read" },
      { method: "POST", mode: "cors", url: "https://firestore.googleapis.com/write" },
      { method: "POST", mode: "navigate", url: `${ORIGIN}/api/subscription` },
      { method: "PATCH", mode: "cors", url: `${ORIGIN}/api/subscription` },
      // Generated at build but NOT under /_next/static: not hash-named, so
      // caching it could pin a stale icon after a logo change.
      { method: "GET", mode: "same-origin", url: `${ORIGIN}/icons/192` },
      { method: "GET", mode: "cors", url: `${ORIGIN}/manifest.webmanifest` },
    ];

    for (const request of passthrough) {
      const answer = await dispatch(handlers, "fetch", { request });
      assert.equal(
        answer,
        undefined,
        `${request.method} ${request.mode} ${request.url} must pass through`,
      );
    }
  });
});

describe("immutable build output", () => {
  test("is fetched once and served from cache afterwards", async () => {
    const { handlers, log } = makeScope();
    const request = asset();

    const first = await dispatch(handlers, "fetch", { request });
    assert.equal(first.from, "network", "a cache miss should hit the network");

    const second = await dispatch(handlers, "fetch", { request });
    assert.equal(second.from, "cache", "a second request should be served locally");
    assert.equal(log.fetches.length, 1, "the network should be hit exactly once");
  });

  test("a failed response is not cached", async () => {
    // Caching a 404 here would break the page for as long as the entry lives,
    // and these entries are meant to live forever.
    const { handlers, stores } = makeScope({ networkNotOk: true });
    const answer = await dispatch(handlers, "fetch", { request: asset() });

    assert.equal(answer.status, 404, "the failure should still reach the page");
    assert.equal(
      stores.get(CACHE)?.size ?? 0,
      0,
      "nothing should have been stored",
    );
  });
});

describe("page navigations", () => {
  test("serve the network when online", async () => {
    const { handlers } = makeScope();
    await dispatch(handlers, "install", {});
    const answer = await dispatch(handlers, "fetch", {
      request: navigation(),
      preloadResponse: Promise.resolve(undefined),
    });
    assert.equal(answer.from, "network");
  });

  test("prefer the preloaded response when there is one", async () => {
    const { handlers } = makeScope();
    const answer = await dispatch(handlers, "fetch", {
      request: navigation(),
      preloadResponse: Promise.resolve({ from: "preload" }),
    });
    assert.equal(answer.from, "preload");
  });

  test("a cancelled preload still reaches the network", async () => {
    // ⚠️ REGRESSION. The first version awaited `preloadResponse` inside the
    // same try as the fetch, so a cancelled preload skipped the network
    // entirely and showed the offline notice to someone with four bars.
    const { handlers } = makeScope();
    await dispatch(handlers, "install", {});
    const answer = await dispatch(handlers, "fetch", {
      request: navigation(),
      preloadResponse: Promise.reject(new Error("preload cancelled")),
    });
    assert.equal(
      answer.from,
      "network",
      "a failed preload is not evidence of being offline",
    );
  });

  test("fall back to the cached notice when the network is gone", async () => {
    const { handlers } = makeScope({ networkFails: true, seedOffline: true });
    const answer = await dispatch(handlers, "fetch", {
      request: navigation(),
      preloadResponse: Promise.resolve(undefined),
    });
    assert.equal(answer.from, "cache");
    assert.equal(answer.body, "cached:/offline");
  });

  test("still answer when offline with nothing cached", async () => {
    // The worst case: first load happened on a dead connection, so the notice
    // was never cached either. It must still resolve, not hang the tab.
    const { handlers } = makeScope({ networkFails: true });
    const answer = await dispatch(handlers, "fetch", {
      request: navigation(),
      preloadResponse: Promise.resolve(undefined),
    });
    assert.equal(answer.status, 503);
  });

  test("no HTML is ever written to the cache", async () => {
    // The one rule that keeps a stale visit status off the screen.
    const { handlers, stores } = makeScope();
    await dispatch(handlers, "install", {});
    await dispatch(handlers, "fetch", {
      request: navigation("/portal"),
      preloadResponse: Promise.resolve(undefined),
    });
    await dispatch(handlers, "fetch", {
      request: navigation("/staff"),
      preloadResponse: Promise.resolve(undefined),
    });

    assert.deepEqual(
      [...stores.get(CACHE).keys()],
      ["/offline"],
      "only the offline notice may be cached from a navigation",
    );
  });
});
