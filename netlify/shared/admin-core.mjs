// Espace admin HOMEOMED — cœur du serveur.
//
// Le serveur ne voit jamais les données en clair : tout est chiffré dans le
// navigateur (AES-GCM 256) avant l'envoi. Il stocke des enveloppes chiffrées,
// les clés « emballées » de chaque utilisateur et l'empreinte SHA-256 d'un
// jeton dérivé du mot de passe (le mot de passe lui-même ne quitte jamais
// l'appareil).
//
// Clés de stockage (Netlify Blobs, magasin « homeomed-admin ») :
//   meta                    comptes, clés emballées, clé de secours
//   r/<id>                  enveloppe chiffrée d'un enregistrement
//   c/<AAAAMMJJ>/<ms>~<id>~<x>  marqueur de modification (synchro rapide)
//   f/<id>                  pièce jointe chiffrée
//   a/<AAAAMM>/<ms>-<x>     journal des connexions et actions sensibles
//   l/<utilisateur>         compteur d'échecs de connexion
//   n/…                     e-mails automatiques et changement d'horaire en ligne
//                           (voir notify-core.mjs : seule partie lisible par le serveur)
//
// Le préfixe de l'identifiant fixe la clé de chiffrement d'un enregistrement :
//   m.…         données médicales (praticienne + accès complet)
//   u.<uid>.…   données privées d'un utilisateur
//   autre       données de gestion (tous les utilisateurs)

import { createHash, timingSafeEqual } from "node:crypto";
import { createNotify, NotifyError } from "./notify-core.mjs";

// Empreinte SHA-256 du code d'installation (le code n'est pas dans le dépôt).
const DEFAULT_SETUP_HASH = "23c4726cc5c70a9ed6b610e66b56021ff26de8cd789d010155faac113d55c53e";

const USER_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const REC_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{5,95}$/;
const B64_RE = /^[A-Za-z0-9_-]+$/;
const MAX_BODY = 6_000_000;
const LOCK_AFTER = 8;
const LOCK_WINDOW = 15 * 60_000;
const CHANGES_WINDOW = 36 * 3600_000;
const RELAY_METHODS = new Set(["GET", "PUT", "DELETE", "PROPFIND", "REPORT"]);
const RELAY_HEADERS = ["depth", "content-type", "if-match", "if-none-match", "prefer", "authorization", "accept"];

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const safeEq = (a, b) => {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && timingSafeEqual(A, B);
};
const BASE_HEADERS = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...BASE_HEADERS, "content-type": "application/json; charset=utf-8" } });

// Routes publiques que le site peut appeler depuis son propre domaine (voir handle()).
const PUBLIC_PATHS = new Set(["public/appels", "public/rdv"]);
const DEFAULT_CORS_ORIGINS = "https://homeomed.ch,https://www.homeomed.ch";

class HttpError extends Error {
  constructor(status, code, detail) { super(code); this.status = status; this.code = code; this.detail = detail; }
}

export const kOf = (id) => {
  if (id.startsWith("m.")) return "med";
  if (id.startsWith("u.")) return "u:" + id.slice(2).split(".")[0];
  return "main";
};
const canMed = (role) => role === "owner" || role === "full";
const canRead = (k, u) => k === "main" || (k === "med" && canMed(u.role)) || k === "u:" + u.id;
const dayKey = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");
const pad13 = (n) => String(Math.floor(n)).padStart(13, "0");
const rnd = (n = 6) => Math.random().toString(36).slice(2, 2 + n).padEnd(n, "0");
const publicUser = (u) => ({ id: u.id, name: u.name, role: u.role, mustChange: !!u.mustChange, disabled: !!u.disabled, createdAt: u.createdAt || 0 });

function isWrapped(w) {
  return !!w && typeof w.iv === "string" && typeof w.ct === "string" && B64_RE.test(w.iv) && B64_RE.test(w.ct) && w.iv.length <= 32 && w.ct.length <= 200;
}
function checkCreds(b) {
  if (!b || typeof b.salt !== "string" || !B64_RE.test(b.salt) || b.salt.length < 16 || b.salt.length > 64) throw new HttpError(400, "bad_salt");
  if (!Number.isInteger(b.iter) || b.iter < 100_000 || b.iter > 5_000_000) throw new HttpError(400, "bad_iter");
  if (typeof b.token !== "string" || !B64_RE.test(b.token) || b.token.length !== 43) throw new HttpError(400, "bad_token");
}
function checkSlots(slots, needed) {
  if (!slots || typeof slots !== "object") throw new HttpError(400, "bad_slots");
  const out = {};
  for (const k of needed) {
    if (!isWrapped(slots[k])) throw new HttpError(400, "bad_slots", k);
    out[k] = { iv: slots[k].iv, ct: slots[k].ct };
  }
  return out;
}
function checkEnv(e) {
  if (!e || typeof e !== "object") throw new HttpError(400, "bad_record");
  if (typeof e.id !== "string" || !REC_RE.test(e.id)) throw new HttpError(400, "bad_record", "id");
  const k = kOf(e.id);
  if (e.k !== k) throw new HttpError(400, "bad_record", "k");
  if (k.startsWith("u:") && !USER_RE.test(k.slice(2))) throw new HttpError(400, "bad_record", "k");
  if (!Number.isFinite(e.u) || e.u < 1.5e12 || e.u > 5e12) throw new HttpError(400, "bad_record", "u");
  if (typeof e.iv !== "string" || !B64_RE.test(e.iv) || e.iv.length > 32) throw new HttpError(400, "bad_record", "iv");
  if (typeof e.ct !== "string" || !B64_RE.test(e.ct) || e.ct.length > 1_500_000) throw new HttpError(400, "bad_record", "ct");
  return { id: e.id, k, u: Math.floor(e.u), by: "", del: !!e.del, iv: e.iv, ct: e.ct, v: 1 };
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const j = i++; out[j] = await fn(items[j], j); }
  });
  await Promise.all(workers);
  return out;
}

// Refuse les adresses internes (protection du relais calendrier).
function checkRelayUrl(raw, allowLocal) {
  let u;
  try { u = new URL(String(raw)); } catch { throw new HttpError(400, "bad_url"); }
  if (u.username || u.password) throw new HttpError(400, "bad_url");
  if (allowLocal && u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u;
  if (u.protocol !== "https:") throw new HttpError(400, "https_only");
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")
    || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(h)) throw new HttpError(400, "host_refused");
  return u;
}

export function createApi(getStore, opts = {}) {
  const now = opts.now || (() => Date.now());
  const doFetch = opts.fetch || ((...a) => fetch(...a));
  const getEnv = opts.getEnv || ((name) => globalThis.Netlify?.env?.get?.(name) ?? process.env[name]);

  const notifyFor = (store) => createNotify({ store, now, doFetch, sendMail: opts.sendMail, sms: opts.sms, allowLocal: !!opts.allowLocalRelay, timeout: Number(opts.relayTimeout || 8000) });

  // Site public servi par un autre domaine (thème WordPress sur homeomed.ch) : seules les deux routes
  // publiques (créneaux d'appel découverte, page « Mon rendez-vous ») acceptent ses demandes.
  // L'espace admin reste fermé à tout autre site. Liste modifiable par la variable PUBLIC_CORS_ORIGINS.
  const corsOrigins = () => {
    const raw = getEnv("PUBLIC_CORS_ORIGINS");
    return String(raw == null || raw === "" ? DEFAULT_CORS_ORIGINS : raw).split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);
  };

  async function handle(req, ctx = {}) {
    const path = new URL(req.url).pathname.replace(/^\/api\/admin\/?/, "").replace(/\/+$/, "");
    if (!PUBLIC_PATHS.has(path)) return inner(req, ctx);
    const origin = req.headers.get("origin") || "";
    const allowed = !!origin && corsOrigins().includes(origin);
    if (req.method === "OPTIONS" && allowed) {
      return new Response(null, { status: 204, headers: { ...BASE_HEADERS, vary: "Origin",
        "access-control-allow-origin": origin, "access-control-allow-methods": "POST",
        "access-control-allow-headers": "content-type", "access-control-max-age": "600" } });
    }
    const res = await inner(req, ctx);
    res.headers.append("vary", "Origin");
    if (allowed) res.headers.set("access-control-allow-origin", origin);
    return res;
  }

  async function inner(req, ctx = {}) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\/admin\/?/, "").replace(/\/+$/, "");
    const store = getStore();
    const t0 = now();
    let metaCache;

    const loadMeta = async (fresh = false) => {
      if (metaCache && !fresh) return metaCache;
      const r = await store.getWithMetadata("meta", { type: "json", consistency: "strong" });
      metaCache = r ? { meta: r.data, etag: r.etag } : { meta: null, etag: undefined };
      return metaCache;
    };
    const saveMeta = async (mutate) => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { meta, etag } = await loadMeta(true);
        if (!meta) throw new HttpError(409, "not_initialized");
        mutate(meta);
        const res = await store.setJSON("meta", meta, etag ? { onlyIfMatch: etag } : {});
        if (!res || res.modified !== false) { metaCache = undefined; return meta; }
      }
      throw new HttpError(409, "busy");
    };
    const audit = async (user, ev, extra = {}) => {
      try {
        await store.setJSON(`a/${dayKey(t0).slice(0, 6)}/${pad13(t0)}-${rnd()}`, { t: t0, user, ev, ip: ctx.ip || "", ua: (req.headers.get("user-agent") || "").slice(0, 160), ...extra });
      } catch { /* le journal ne doit jamais bloquer */ }
    };
    const lockState = async (user) => {
      try { return (await store.get("l/" + user, { type: "json", consistency: "strong" })) || null; } catch { return null; }
    };
    const noteFailure = async (user) => {
      const s = (await lockState(user)) || { n: 0, first: t0 };
      if (t0 - s.first > LOCK_WINDOW) { s.n = 0; s.first = t0; delete s.until; }
      s.n += 1;
      if (s.n >= LOCK_AFTER) s.until = t0 + LOCK_WINDOW;
      await store.setJSON("l/" + user, s);
      await audit(user, "login_failed", { n: s.n });
    };

    // « Authorization: HM <identifiant>:<jeton> »
    const authenticate = async (allowRecovery = false) => {
      const m = /^HM ([a-z0-9_-]{2,32}):([A-Za-z0-9_-]{43})$/.exec(req.headers.get("authorization") || "");
      if (!m) throw new HttpError(401, "unauthorized");
      const [, uid, token] = m;
      const ls = await lockState(uid);
      if (ls && ls.until && ls.until > t0) throw new HttpError(429, "locked", Math.ceil((ls.until - t0) / 60000));
      const { meta } = await loadMeta();
      if (!meta) throw new HttpError(409, "not_initialized");
      if (uid === "_recovery") {
        if (!allowRecovery || !meta.recovery || !safeEq(sha256(token), meta.recovery.authHash)) {
          await noteFailure(uid);
          throw new HttpError(401, "unauthorized");
        }
        return { id: "_recovery", name: "Clé de secours", role: "recovery" };
      }
      const u = meta.users[uid];
      if (!u || u.disabled || !safeEq(sha256(token), u.authHash)) {
        await noteFailure(uid);
        throw new HttpError(401, "unauthorized");
      }
      if (ls) await store.delete("l/" + uid).catch(() => {});
      return u;
    };
    const requireOwner = async () => {
      const u = await authenticate();
      if (u.role !== "owner") throw new HttpError(403, "forbidden");
      return u;
    };

    try {
      if (req.method === "GET" && path === "status") {
        const { meta } = await loadMeta();
        return json({ initialized: !!meta, time: t0, v: 1 });
      }
      if (req.method === "GET" && path === "file") {
        const u = await authenticate();
        const id = url.searchParams.get("id") || "";
        if (!REC_RE.test(id)) return json({ error: "bad_id" }, 400);
        if (!canRead(kOf(id), u)) return json({ error: "forbidden" }, 403);
        const data = await store.get("f/" + id, { type: "arrayBuffer", consistency: "strong" });
        if (!data) return json({ error: "not_found" }, 404);
        return new Response(data, { status: 200, headers: { ...BASE_HEADERS, "content-type": "application/octet-stream" } });
      }
      if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

      const text = await req.text();
      if (text.length > MAX_BODY) return json({ error: "too_large" }, 413);
      let body = {};
      try { body = text ? JSON.parse(text) : {}; } catch { return json({ error: "bad_json" }, 400); }
      if (!body || typeof body !== "object") body = {};

      // ---------------- Page publique « Mon rendez-vous » (lien reçu par e-mail) ----------------
      if (path === "public/rdv") return json(await notifyFor(store).publicRdv(body, ctx.ip || ""));
      // ---------------- Site : créneaux libres et réservation des appels découverte ----------------
      if (path === "public/appels") return json(await notifyFor(store).publicCalls(body, ctx.ip || ""));
      // ---------------- E-mails automatiques (espace admin) ----------------
      if (path.startsWith("notify/")) {
        const u = await authenticate();
        return json(await notifyFor(store).admin(path, body, u));
      }

      switch (path) {
        // ---------------- Installation (une seule fois) ----------------
        case "setup": {
          const { meta } = await loadMeta();
          if (meta) return json({ error: "already_initialized" }, 409);
          const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
          const expected = getEnv("ADMIN_SETUP_CODE_SHA256") || opts.setupHash || DEFAULT_SETUP_HASH;
          const ls = await lockState("_setup");
          if (ls && ls.until && ls.until > t0) return json({ error: "locked" }, 429);
          if (!code || !safeEq(sha256(code), expected)) { await noteFailure("_setup"); return json({ error: "bad_setup_code" }, 403); }
          const id = String(body.user && body.user.id || "").toLowerCase();
          if (!USER_RE.test(id)) return json({ error: "bad_user_id" }, 400);
          checkCreds(body);
          checkCreds(body.recovery);
          const owner = {
            id, name: String(body.user.name || id).slice(0, 60), role: "owner",
            salt: body.salt, iter: body.iter, authHash: sha256(body.token),
            slots: checkSlots(body.slots, ["main", "med", "user"]), mustChange: false, disabled: false, createdAt: t0, updatedAt: t0,
          };
          const fresh = {
            v: 1, createdAt: t0, users: { [id]: owner },
            recovery: { salt: body.recovery.salt, iter: body.recovery.iter, authHash: sha256(body.recovery.token), slots: checkSlots(body.recovery.slots, ["main", "med", "user"]), at: t0 },
          };
          const res = await store.setJSON("meta", fresh, { onlyIfNew: true });
          if (res && res.modified === false) return json({ error: "already_initialized" }, 409);
          await store.delete("l/_setup").catch(() => {});
          await audit(id, "setup");
          return json({ ok: true, user: publicUser(owner), time: t0 });
        }

        // ---------------- Connexion ----------------
        case "prelogin": {
          const uid = String(body.user || "").toLowerCase().trim();
          const { meta } = await loadMeta();
          if (!meta) return json({ error: "not_initialized" }, 409);
          if (uid === "_recovery" && meta.recovery) return json({ salt: meta.recovery.salt, iter: meta.recovery.iter });
          const u = meta.users[uid];
          if (u && !u.disabled) return json({ salt: u.salt, iter: u.iter });
          // Identifiant inconnu : réponse plausible, pour ne pas révéler qui existe.
          return json({ salt: Buffer.from(sha256("homeomed:" + uid), "hex").toString("base64url").slice(0, 22), iter: 600_000 });
        }
        case "login": {
          const u = await authenticate(true);
          const { meta } = await loadMeta();
          if (u.id === "_recovery") {
            await audit("_recovery", "recovery_login");
            const owner = Object.values(meta.users).find((x) => x.role === "owner");
            return json({ recovery: true, slots: meta.recovery.slots, owner: owner ? publicUser(owner) : null, time: t0 });
          }
          await audit(u.id, "login");
          return json({
            user: publicUser(u), slots: u.slots, salt: u.salt, iter: u.iter,
            users: Object.values(meta.users).map(publicUser), time: t0,
          });
        }
        case "password": {
          const u = await authenticate();
          checkCreds(body);
          const slots = checkSlots(body.slots, canMed(u.role) ? ["main", "med", "user"] : ["main", "user"]);
          await saveMeta((m) => {
            const x = m.users[u.id];
            if (!x) throw new HttpError(404, "no_user");
            Object.assign(x, { salt: body.salt, iter: body.iter, authHash: sha256(body.token), slots, mustChange: false, updatedAt: t0 });
          });
          await audit(u.id, "password_changed");
          return json({ ok: true });
        }
        case "recover": {
          const r = await authenticate(true);
          if (r.id !== "_recovery") return json({ error: "forbidden" }, 403);
          checkCreds(body);
          const slots = checkSlots(body.slots, ["main", "med", "user"]);
          let ownerId = "";
          await saveMeta((m) => {
            const owner = Object.values(m.users).find((x) => x.role === "owner");
            if (!owner) throw new HttpError(404, "no_owner");
            ownerId = owner.id;
            Object.assign(owner, { salt: body.salt, iter: body.iter, authHash: sha256(body.token), slots, mustChange: false, disabled: false, updatedAt: t0 });
          });
          await store.delete("l/" + ownerId).catch(() => {});
          await audit(ownerId, "password_reset_with_recovery_key");
          return json({ ok: true, user: ownerId });
        }

        // ---------------- Accès (praticienne uniquement) ----------------
        case "users/save": {
          const u = await requireOwner();
          const id = String(body.id || "").toLowerCase().trim();
          if (!USER_RE.test(id) || id === u.id) return json({ error: "bad_user_id" }, 400);
          const role = body.role === "full" ? "full" : "gestion";
          checkCreds(body);
          const slots = checkSlots(body.slots, role === "full" ? ["main", "med", "user"] : ["main", "user"]);
          await saveMeta((m) => {
            const prev = m.users[id];
            if (prev && prev.role === "owner") throw new HttpError(400, "bad_user_id");
            m.users[id] = {
              id, name: String(body.name || id).slice(0, 60), role, salt: body.salt, iter: body.iter, authHash: sha256(body.token),
              slots, mustChange: true, disabled: false, createdAt: prev ? prev.createdAt : t0, updatedAt: t0,
            };
          });
          await store.delete("l/" + id).catch(() => {});
          await audit(u.id, "user_saved", { target: id, role });
          return json({ ok: true });
        }
        case "users/disable": {
          const u = await requireOwner();
          const id = String(body.id || "");
          await saveMeta((m) => {
            const x = m.users[id];
            if (!x || x.role === "owner") throw new HttpError(400, "bad_user_id");
            x.disabled = !!body.disabled; x.updatedAt = t0;
          });
          await audit(u.id, body.disabled ? "user_disabled" : "user_enabled", { target: id });
          return json({ ok: true });
        }
        case "users/delete": {
          const u = await requireOwner();
          const id = String(body.id || "");
          await saveMeta((m) => {
            const x = m.users[id];
            if (!x || x.role === "owner") throw new HttpError(400, "bad_user_id");
            delete m.users[id];
          });
          await audit(u.id, "user_deleted", { target: id });
          return json({ ok: true });
        }
        case "users/list": {
          await authenticate();
          const { meta } = await loadMeta();
          return json({ users: Object.values(meta.users).map(publicUser) });
        }
        case "recovery/save": {
          const u = await requireOwner();
          checkCreds(body);
          const slots = checkSlots(body.slots, ["main", "med", "user"]);
          await saveMeta((m) => { m.recovery = { salt: body.salt, iter: body.iter, authHash: sha256(body.token), slots, at: t0 }; });
          await store.delete("l/_recovery").catch(() => {});
          await audit(u.id, "recovery_key_renewed");
          return json({ ok: true });
        }
        case "audit": {
          await requireOwner();
          const months = [...new Set([dayKey(t0).slice(0, 6), dayKey(t0 - 31 * 86400_000).slice(0, 6)])];
          const keys = [];
          for (const mo of months) {
            const { blobs } = await store.list({ prefix: `a/${mo}/` });
            keys.push(...blobs.map((b) => b.key));
          }
          keys.sort().reverse();
          const items = await pool(keys.slice(0, 150), 12, (k) => store.get(k, { type: "json" }).catch(() => null));
          return json({ items: items.filter(Boolean) });
        }

        // ---------------- Synchronisation ----------------
        case "push": {
          const u = await authenticate();
          if (!Array.isArray(body.records) || body.records.length > 250) return json({ error: "bad_records" }, 400);
          const ok = [], conflicts = [], rejected = [];
          await pool(body.records, 8, async (raw) => {
            let e;
            try { e = checkEnv(raw); } catch (err) { rejected.push({ id: raw && raw.id, reason: err.detail || err.code }); return; }
            if (!canRead(e.k, u)) { rejected.push({ id: e.id, reason: "forbidden" }); return; }
            const prev = await store.getMetadata("r/" + e.id, { consistency: "strong" });
            if (prev && Number(prev.metadata && prev.metadata.u || 0) > e.u) {
              const cur = await store.getWithMetadata("r/" + e.id, { type: "json", consistency: "strong" });
              if (cur) conflicts.push({ env: cur.data, etag: cur.etag });
              return;
            }
            e.by = u.id;
            const res = await store.setJSON("r/" + e.id, e, { metadata: { u: e.u, by: e.by, del: e.del } });
            await store.set(`c/${dayKey(t0)}/${pad13(t0)}~${e.id}~${rnd(4)}`, "1");
            ok.push({ id: e.id, etag: res && res.etag, u: e.u });
          });
          if (Math.random() < 0.03) await pruneMarkers(store, t0).catch(() => {});
          return json({ ok, conflicts, rejected, time: t0 });
        }
        case "changes": {
          const u = await authenticate();
          const since = Number(body.since || 0);
          if (!since || since < t0 - CHANGES_WINDOW || since > t0 + 300_000) return json({ full: true, time: t0 });
          const from = since - 120_000;
          const days = [];
          for (let d = from - 86400_000; d <= t0 + 86400_000; d += 86400_000) { const k = dayKey(d); if (!days.includes(k)) days.push(k); }
          const ids = new Set();
          for (const d of days) {
            const prefix = `c/${d}/`;
            const { blobs } = await store.list({ prefix });
            for (const b of blobs) {
              const [ts, id] = b.key.slice(prefix.length).split("~");
              if (Number(ts) >= from && id && canRead(kOf(id), u)) ids.add(id);
            }
          }
          const list = [...ids];
          if (list.length > 1500) return json({ full: true, time: t0 });
          const recs = await pool(list, 12, (id) => store.getWithMetadata("r/" + id, { type: "json", consistency: "strong" }).catch(() => null));
          return json({ full: false, records: recs.filter(Boolean).map((r) => ({ env: r.data, etag: r.etag })), time: t0 });
        }
        case "index": {
          const u = await authenticate();
          const { blobs } = await store.list({ prefix: "r/" });
          const items = [];
          for (const b of blobs) { const id = b.key.slice(2); if (canRead(kOf(id), u)) items.push([id, b.etag]); }
          return json({ items, time: t0 });
        }
        case "fetch": {
          const u = await authenticate();
          const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === "string" && REC_RE.test(x) && canRead(kOf(x), u)).slice(0, 500) : [];
          const recs = await pool(ids, 12, (id) => store.getWithMetadata("r/" + id, { type: "json", consistency: "strong" }).catch(() => null));
          return json({ records: recs.filter(Boolean).map((r) => ({ env: r.data, etag: r.etag })), time: t0 });
        }

        // ---------------- Pièces jointes chiffrées ----------------
        case "file/put": {
          const u = await authenticate();
          const id = String(body.id || ""), data = String(body.data || "");
          if (!REC_RE.test(id) || !data || !B64_RE.test(data)) return json({ error: "bad_file" }, 400);
          if (!canRead(kOf(id), u)) return json({ error: "forbidden" }, 403);
          const bytes = Buffer.from(data, "base64url");
          if (bytes.byteLength > 4_300_000) return json({ error: "too_large" }, 413);
          const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          await store.set("f/" + id, ab, { metadata: { by: u.id, size: bytes.byteLength, at: t0 } });
          return json({ ok: true, size: bytes.byteLength });
        }
        case "file/delete": {
          const u = await authenticate();
          const id = String(body.id || "");
          if (!REC_RE.test(id)) return json({ error: "bad_id" }, 400);
          if (!canRead(kOf(id), u)) return json({ error: "forbidden" }, 403);
          await store.delete("f/" + id);
          return json({ ok: true });
        }

        // ---------------- Relais calendrier (iCloud CalDAV, flux .ics) ----------------
        // Le navigateur ne peut pas parler directement à iCloud (CORS) : ce relais
        // transmet la requête telle quelle. Les identifiants Apple viennent du
        // navigateur à chaque appel et ne sont pas enregistrés ici (sauf si la
        // praticienne active la vérification des disponibilités : voir notify-core).
        case "relay": {
          await authenticate();
          const method = String(body.method || "GET").toUpperCase();
          if (!RELAY_METHODS.has(method)) return json({ error: "bad_method" }, 400);
          const target = checkRelayUrl(body.url, !!opts.allowLocalRelay);
          const headers = { "user-agent": "HOMEOMED-admin/1.0" };
          const inH = body.headers && typeof body.headers === "object" ? body.headers : {};
          for (const [k, v] of Object.entries(inH)) {
            const lk = k.toLowerCase();
            if (RELAY_HEADERS.includes(lk) && typeof v === "string" && v.length < 2000 && !/[\r\n]/.test(v)) headers[lk] = v;
          }
          if (headers.authorization && !/^Basic [A-Za-z0-9+/=]+$/.test(headers.authorization)) delete headers.authorization;
          const payload = typeof body.body === "string" ? body.body : undefined;
          if (payload && payload.length > 2_000_000) return json({ error: "too_large" }, 413);
          let res;
          try {
            res = await doFetch(target.toString(), {
              method, headers, body: method === "GET" || method === "DELETE" ? undefined : payload,
              redirect: "manual", signal: AbortSignal.timeout(Number(opts.relayTimeout || 9000)),
            });
          } catch (err) {
            return json({ error: "relay_failed", message: String(err && err.name === "TimeoutError" ? "timeout" : err && err.message || err).slice(0, 200) }, 502);
          }
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 4_500_000) return json({ error: "too_large" }, 502);
          const out = {};
          for (const h of ["etag", "location", "content-type", "dav", "www-authenticate", "last-modified"]) {
            const v = res.headers.get(h);
            if (v) out[h] = v;
          }
          return json({ status: res.status, headers: out, body: new TextDecoder().decode(buf) });
        }
      }
      return json({ error: "not_found" }, 404);
    } catch (e) {
      if (e instanceof HttpError || e instanceof NotifyError) return json({ error: e.code, detail: e.detail }, e.status);
      console.error("admin-api", e);
      return json({ error: "server_error" }, 500);
    }
  }
  // Tâche planifiée : rappels 24 h avant, envois en attente, ménage.
  handle.cron = () => notifyFor(getStore()).cron();
  return handle;
}

async function pruneMarkers(store, t0) {
  const { directories = [] } = await store.list({ prefix: "c/", directories: true });
  const limit = dayKey(t0 - 10 * 86400_000);
  let budget = 300;
  for (const dir of directories) {
    const d = dir.replace(/^c\//, "").replace(/\/$/, "");
    if (d >= limit) continue;
    const { blobs } = await store.list({ prefix: `c/${d}/` });
    for (const b of blobs) {
      if (budget-- <= 0) return;
      await store.delete(b.key);
    }
  }
}
