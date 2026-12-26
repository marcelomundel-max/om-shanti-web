// Om Shanti Admin PWA 6.5.2 — online only.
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

// Generic notification: no guest names, amounts, IDs, or payment information.
self.addEventListener("push",event=>{
 event.waitUntil(self.registration.showNotification("Om Shanti",{
  body:"Tenés un nuevo aviso del panel. Abrilo para revisar.",
  icon:"/assets/admin-icon-192.png",tag:"om-shanti-attention",renotify:true
 }));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
   const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
   const client=windows.find(w=>{const u=new URL(w.url);return u.origin===self.location.origin&&["/admin","/admin.html","/admin/"].includes(u.pathname);});
   if(client)await client.focus();else await self.clients.openWindow("/admin.html");
 })());
});
