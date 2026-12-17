const BUILD = "2026.12.17.2";
const CACHE_PREFIX = "xr-navigator-v1-";
const CACHE = `${CACHE_PREFIX}${BUILD}`;
const READY = "/__xr_offline_ready__";
const SHELL = ["/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/icon-512.png"];

function pageAssets(html) {
  return [...new Set([...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map(match => match[1]).filter(url => url.startsWith("/_next/static/")))];
}

async function completeCache(cache) {
  const page = await cache.match("/");
  if (!page) return false;
  const assets = pageAssets(await page.clone().text());
  if (!assets.some(url => /\.js(?:\?|$)/.test(url))) return false;
  const found = await Promise.all([...SHELL, ...assets].map(url => cache.match(url)));
  return found.every(Boolean);
}

async function pruneCaches() {
  const keys = await caches.keys();
  const currentIndex = keys.indexOf(CACHE);
  if (currentIndex < 0 || !await completeCache(await caches.open(CACHE))) {
    throw new Error("Cannot activate an incomplete offline cache");
  }
  // CacheStorage keys are in creation order. Caches created after this one may
  // belong to a newer installing/waiting worker and must not be removed here.
  let previousKept = false;
  for (const key of keys.slice(0, currentIndex).reverse()) {
    if (!key.startsWith(CACHE_PREFIX)) continue;
    if (!previousKept && await completeCache(await caches.open(key))) {
      previousKept = true;
    } else await caches.delete(key);
  }
}

async function precacheShell() {
  const cache = await caches.open(CACHE);
  // Activation must fail if even one essential asset is unavailable.
  try {
    const page = await fetch("/", { cache: "reload" });
    if (!page.ok) throw new Error("Offline shell download failed");
    const html = await page.clone().text();
    await cache.put("/", page);
    const assets = pageAssets(html);
    if (!assets.some(url => /\.js(?:\?|$)/.test(url))) throw new Error("Offline scripts missing");
    // Wait for every attempted write before deleting a failed cache.
    const results = await Promise.allSettled([...new Set([...SHELL, ...assets])].map(async url => {
      const response = await fetch(url, { cache: "reload" });
      if (!response.ok) throw new Error(`Offline asset download failed: ${url}`);
      await cache.put(url, response);
    }));
    if (results.some(result => result.status === "rejected")) throw new Error("Offline cache incomplete");
    await cache.put(READY, new Response(BUILD));
  } catch (error) {
    await caches.delete(CACHE);
    throw error;
  }
}

self.addEventListener("install", event => {
  // Updates wait for existing windows to close; never replace a running stage.
  event.waitUntil(precacheShell());
});

self.addEventListener("activate", event => {
  // Installation is complete and existing windows have closed. Retain the
  // current version plus the latest complete predecessor, scoped to this app.
  event.waitUntil(pruneCaches().then(() => self.clients.claim()));
});

self.addEventListener("message", event => {
  if (event.data?.type !== "OFFLINE_STATUS") return;
  event.waitUntil(caches.open(CACHE).then(async cache => {
    const ready = Boolean(await cache.match(READY));
    event.source?.postMessage({ type: "OFFLINE_STATUS", build: BUILD, ready });
  }));
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname === "/sw.js") return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(event.request) || await caches.match(event.request);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    })());
    return;
  }
  if (event.request.mode === "navigate") {
    // Serve the HTML matching this worker's pre-cached scripts, even online.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return await cache.match("/") || fetch(event.request);
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(event.request) || fetch(event.request);
  })());
});
