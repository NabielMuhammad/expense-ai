const STATIC_CACHE = "expense-ai-static-v1";
const DATA_CACHE = "expense-ai-data-v1";

const STATIC_ASSETS = [
  "/manifest.webmanifest",
  "/icons/icon-192.svg",
  "/icons/icon-512.svg",
];

const CACHEABLE_API_PREFIXES = [
  "/api/dashboard/overview",
  "/api/transactions",
  "/api/analytics",
  "/api/budgets",
  "/api/categories",
  "/api/settings",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE && k !== DATA_CACHE)
            .map((k) => caches.delete(k)),
        ),
      ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    return;
  }

  // Clear cached user API snapshots immediately on logout
  if (url.pathname === "/api/auth/logout" && request.method === "POST") {
    event.waitUntil(caches.delete(DATA_CACHE));
    return;
  }

  // Never cache private receipt images, cron endpoints, or webhook
  if (
    url.pathname.startsWith("/api/receipts/") ||
    url.pathname.startsWith("/api/cron/") ||
    url.pathname.startsWith("/api/telegram/")
  ) {
    return;
  }

  if (request.method !== "GET") {
    return;
  }

  // Network-first with offline fallback snapshot for dashboard GET APIs
  if (CACHEABLE_API_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) {
            const headers = new Headers(cached.headers);
            headers.set("X-Expense-AI-Offline", "1");
            return new Response(cached.body, {
              status: cached.status,
              statusText: cached.statusText,
              headers,
            });
          }
          return new Response(
            JSON.stringify({
              error: "Kamu sedang offline dan data belum tersedia di cache.",
            }),
            {
              status: 503,
              headers: { "Content-Type": "application/json" },
            },
          );
        }),
    );
    return;
  }

  // Static icon / manifest cache-first
  if (STATIC_ASSETS.includes(url.pathname) || url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
            }
            return res;
          }),
      ),
    );
  }
});
