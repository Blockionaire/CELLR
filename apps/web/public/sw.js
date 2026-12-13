/* CELLR service worker — deliberately small.
 *
 *  • NEVER caches pages or API responses: they belong to whoever is signed in, and a shared phone
 *    must not be able to show someone else's cellar offline.
 *  • Caches only immutable build assets (/_next/static, fonts, icons) so the app shell starts fast.
 *  • When a page navigation fails (no connection) it shows /offline.html — a single static file with
 *    everything inline, pre-cached at install, so it looks right with no network at all.
 *
 * Bump VERSION to drop old caches.
 */
const VERSION = "v4"; // v4: the offline page on the app's own colours (same URL, so the old cached copy must go)
const CACHE = `cellr-static-${VERSION}`;
const OFFLINE_URL = "/offline.html"; // fully self-contained: inline CSS and fonts, no JavaScript, no other requests
const SHELL = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("cellr-") && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // private data: straight to the network, never stored

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(OFFLINE_URL)) ?? Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});

// ---- Reminders: "this wine is at its best now" ----------------------------------------------------------------
// The server sends { title, body, url, tag }; a tap opens the app on that page (or focuses it when it is open).
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { title: event.data ? event.data.text() : "CELLR" };
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "CELLR", {
      body: message.body || "",
      tag: message.tag || "cellr",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: {
        url: typeof message.url === "string" && message.url.startsWith("/") ? message.url : "/",
      },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => w.url.startsWith(self.location.origin));
      if (open)
        return open.focus().then((w) => (w && "navigate" in w ? w.navigate(url) : undefined));
      return self.clients.openWindow(url);
    }),
  );
});
