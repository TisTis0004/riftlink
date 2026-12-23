const CACHE_NAME = "riftlink-pwa-v2";
const CDN_CACHE_NAME = "riftlink-cdn-v1";

function getScopeUrl() {
  return (self.registration && self.registration.scope) || self.location.href;
}

function getAppShellUrls() {
  const scope = getScopeUrl();
  return [
    new URL("./", scope).toString(),
    new URL("index.html", scope).toString(),
    new URL("manifest.json", scope).toString(),
  ];
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(getAppShellUrls()))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== CDN_CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    url.hostname === "ddragon.leagueoflegends.com" ||
    url.hostname === "raw.communitydragon.org"
  ) {
    event.respondWith(
      caches.open(CDN_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        try {
          const resp = await fetch(event.request);
          if (resp.ok) cache.put(event.request, resp.clone());
          return resp;
        } catch {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  if (event.request.mode === "navigate") {
    const indexFallbackUrl = new URL("index.html", getScopeUrl()).toString();
    event.respondWith(
      fetch(event.request).catch(async () => {
        const cached = await caches.match(indexFallbackUrl);
        return cached || Response.error();
      })
    );
  }
});
