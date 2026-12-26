// Om Shanti Admin PWA 6.5.0 — online only.
// No Cache Storage, offline database, or persisted guest data.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

// Authenticated reads from Supabase must go to the network, never HTTP cache.
// Leave writes, external resources and other requests to the browser as before.
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === "https://gptevruejeluzmnrfkks.supabase.co") {
    event.respondWith(fetch(req, {cache: "no-store"}));
  }
});
