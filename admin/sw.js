// Espace admin hors connexion : l'application (pas les données, qui restent chiffrées
// dans IndexedDB) est gardée en cache. Toujours la version du réseau quand il répond.
const CACHE = "homeomed-admin-v1";
const CORE = [
  "/admin/",
  "/admin/css/admin.css",
  "/admin/js/api.js",
  "/admin/js/app.js",
  "/admin/js/calsync.js",
  "/admin/js/components.js",
  "/admin/js/crypto.js",
  "/admin/js/dates.js",
  "/admin/js/db.js",
  "/admin/js/lib/caldav.js",
  "/admin/js/lib/charts.js",
  "/admin/js/lib/csv.js",
  "/admin/js/lib/docpdf.js",
  "/admin/js/lib/ics.js",
  "/admin/js/lib/pdf.js",
  "/admin/js/lib/qrbill.js",
  "/admin/js/lib/qrcode.js",
  "/admin/js/lib/importer.js",
  "/admin/js/lib/sheet.js",
  "/admin/js/lib/sms.js",
  "/admin/js/model.js",
  "/admin/js/notify.js",
  "/admin/js/state.js",
  "/admin/js/ui.js",
  "/admin/js/views/agenda.js",
  "/admin/js/views/finances.js",
  "/admin/js/views/import.js",
  "/admin/js/views/index.js",
  "/admin/js/views/invoices.js",
  "/admin/js/views/medical.js",
  "/admin/js/views/messages.js",
  "/admin/js/views/patients.js",
  "/admin/js/views/settings.js",
  "/admin/js/views/tasks.js",
  "/admin/js/views/today.js",
  "/admin/manifest.webmanifest",
  "/assets/fonts/lato-latin-700-normal.woff2",
  "/assets/fonts/work-sans-latin-400-normal.woff2",
  "/assets/fonts/work-sans-latin-500-normal.woff2",
  "/assets/fonts/work-sans-latin-600-normal.woff2",
  "/assets/img/apple-touch-icon.png",
  "/assets/img/favicon-192.png",
  "/assets/img/favicon-32.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("homeomed-admin") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const mine = (u) => u.pathname.startsWith("/admin/") || u.pathname.startsWith("/assets/fonts/") || u.pathname.startsWith("/assets/img/favicon") || u.pathname === "/assets/img/apple-touch-icon.png";

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || u.pathname.startsWith("/api/") || !mine(u)) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: "no-cache" });
      if (res.ok && res.type === "basic") {
        const c = await caches.open(CACHE);
        await c.put(req.mode === "navigate" ? "/admin/" : req, res.clone());
      }
      return res;
    } catch {
      const hit = await caches.match(req.mode === "navigate" ? "/admin/" : req, { ignoreSearch: true });
      return hit || Response.error();
    }
  })());
});
