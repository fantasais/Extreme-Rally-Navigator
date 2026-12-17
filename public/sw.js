const BUILD = "2026.12.17.1";
const CACHE_PREFIX = "xr-navigator-v1-";
const CACHE = `${CACHE_PREFIX}${BUILD}`;
const READY = "/__xr_offline_ready__";
const SHELL = ["/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/icon-512.png"];

async function precacheShell() {
  const cache = await caches.open(CACHE);
  // Activation must fail if even one essential asset is unavailable.
  try {
    const page = await fetch("/", { cache: "reload" });
    if (!page.ok) throw new Error("Offline shell download failed");
    const html = await page.clone().text();
    await cache.put("/", page);
    const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
      .map(match => match[1])
      .filter(url => url.startsWith("/_next/static/"));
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
  // Keep previous versions available for existing hashed-asset requests.
  event.waitUntil(self.clients.claim());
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
