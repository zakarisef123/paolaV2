// Coffre local : enregistrements chiffrés dans IndexedDB, déchiffrés en mémoire
// pendant la session, et synchronisés avec le serveur (qui ne voit que du chiffré).
import * as C from "./crypto.js";
import { api, ApiError } from "./api.js";

export const MED_TYPES = new Set(["dossier", "consult", "sleep", "isi", "programme", "mdoc"]);
export const PRIVATE_TYPES = new Set(["prefs", "calpriv"]);

export const kOf = (id) => (id.startsWith("m.") ? "med" : id.startsWith("u.") ? "u:" + id.slice(2).split(".")[0] : "main");

// ---------- IndexedDB ----------
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error("abort")); });
function openDB(name, upgrade) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => upgrade(r.result);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("Base locale bloquée : fermez les autres onglets de l'espace admin."));
  });
}

let accDb = null;
async function accounts() {
  if (!accDb) accDb = await openDB("hm-admin", (db) => db.createObjectStore("accounts", { keyPath: "id" }));
  return accDb;
}
export async function listAccounts() {
  const db = await accounts();
  return req2p(db.transaction("accounts").objectStore("accounts").getAll());
}
export async function getAccount(id) {
  const db = await accounts();
  return req2p(db.transaction("accounts").objectStore("accounts").get(id));
}
export async function saveAccount(a) {
  const db = await accounts();
  const t = db.transaction("accounts", "readwrite");
  t.objectStore("accounts").put(a);
  return txDone(t);
}
export async function wipeDevice() {
  const accs = await listAccounts().catch(() => []);
  if (accDb) { accDb.close(); accDb = null; }
  const names = ["hm-admin", ...accs.map((a) => "hm-admin-" + a.id)];
  await Promise.all(names.map((n) => req2p(indexedDB.deleteDatabase(n)).catch(() => {})));
  if ("caches" in self) for (const k of await caches.keys()) await caches.delete(k);
}

// ---------- Coffre ----------
export class Vault {
  constructor(user, keys) {
    this.user = user;
    this.keys = keys;
    this.recs = new Map();
    this.types = new Map();
    this.meta = new Map(); // id → { etag, dirty, u, k }
    this.listeners = new Set();
    this.status = { state: "idle", pending: 0, last: 0, error: "" };
    this._changed = new Set();
    this.closed = false;
    this.bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("hm-admin-" + user.id) : null;
  }

  keyFor(k) {
    if (k === "main") return this.keys.main;
    if (k === "med") return this.keys.med || null;
    if (k === "u:" + this.user.id) return this.keys.user;
    return null;
  }
  canMed() { return !!this.keys.med; }

  async open() {
    this.db = await openDB("hm-admin-" + this.user.id, (db) => {
      db.createObjectStore("env", { keyPath: "id" });
      db.createObjectStore("kv");
      db.createObjectStore("files");
    });
    let rows = await req2p(this.db.transaction("env").objectStore("env").getAll());
    if (!this.keys.med) {
      const med = rows.filter((r) => r.env.k === "med").map((r) => r.id);
      if (med.length) await this._deleteRows(med);
      rows = rows.filter((r) => r.env.k !== "med");
    }
    for (const r of rows) this.meta.set(r.id, { etag: r.etag, dirty: r.dirty, u: r.env.u, k: r.env.k });
    await this._decryptInto(rows);
    if (this.bc) this.bc.onmessage = (e) => this._reloadIds(e.data && e.data.ids).catch(() => {});
    this._updatePending();
  }

  close() {
    this.closed = true;
    clearTimeout(this._pt);
    if (this.bc) this.bc.close();
    if (this.db) this.db.close();
    this.recs.clear();
    this.types.clear();
    this.listeners.clear();
  }

  // ---------- Lecture ----------
  get(id) { return this.recs.get(id); }
  all(type) { const m = this.types.get(type); return m ? [...m.values()] : []; }
  count(type) { const m = this.types.get(type); return m ? m.size : 0; }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  newId(type) {
    const r = C.b64e(C.randomBytes(6)).replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toLowerCase();
    const base = `${type}-${Date.now().toString(36)}${r}`;
    if (MED_TYPES.has(type)) return "m." + base;
    if (PRIVATE_TYPES.has(type)) return `u.${this.user.id}.${base}`;
    return base;
  }

  // ---------- Écriture ----------
  async put(input) { const [r] = await this.putMany([input]); return r; }

  async putMany(inputs) {
    const now = Date.now();
    const rows = [], recs = [];
    for (const input of inputs) {
      const rec = JSON.parse(JSON.stringify(input));
      if (!rec.t) throw new Error("type manquant");
      if (!rec.id) rec.id = this.newId(rec.t);
      const prev = this.recs.get(rec.id);
      delete rec._u; delete rec._by;
      if (!rec.createdAt) { rec.createdAt = (prev && prev.createdAt) || now; rec.createdBy = (prev && prev.createdBy) || this.user.id; }
      const k = kOf(rec.id);
      const key = this.keyFor(k);
      if (!key) throw new Error("Accès non autorisé à ces données.");
      const m = this.meta.get(rec.id);
      const u = Math.max(now, (m ? m.u : 0) + 1);
      const box = await C.sealJSON(key, rec, `${rec.id}|${k}`);
      rows.push({ id: rec.id, env: { id: rec.id, k, u, by: this.user.id, del: false, iv: box.iv, ct: box.ct, v: 1 }, etag: m ? m.etag : null, dirty: 1 });
      rec._u = u; rec._by = this.user.id;
      recs.push(rec);
    }
    await this._writeRows(rows);
    for (const rec of recs) this._setMem(rec.id, rec);
    this._emit();
    this._broadcast(recs.map((r) => r.id));
    this.schedulePush();
    return recs;
  }

  async remove(id) {
    const prev = this.recs.get(id);
    const k = kOf(id);
    const key = this.keyFor(k);
    if (!key) throw new Error("Accès non autorisé.");
    const m = this.meta.get(id);
    const u = Math.max(Date.now(), (m ? m.u : 0) + 1);
    const box = await C.sealJSON(key, { del: true, t: prev && prev.t }, `${id}|${k}`);
    await this._writeRows([{ id, env: { id, k, u, by: this.user.id, del: true, iv: box.iv, ct: box.ct, v: 1 }, etag: m ? m.etag : null, dirty: 1 }]);
    this._setMem(id, null, prev && prev.t);
    this._emit();
    this._broadcast([id]);
    this.schedulePush();
  }

  // ---------- Fichiers chiffrés ----------
  async putFile(id, bytes) {
    const k = kOf(id);
    const key = this.keyFor(k);
    if (!key) throw new Error("Accès non autorisé.");
    const sealed = await C.sealBytes(key, bytes, `${id}|${k}`);
    await api.filePut(id, C.b64e(sealed));
    await this._kvPut("files", id, sealed).catch(() => {});
  }
  async getFile(id) {
    const k = kOf(id);
    const key = this.keyFor(k);
    if (!key) throw new Error("Accès non autorisé.");
    let sealed = await this._kvGet("files", id).catch(() => null);
    if (!sealed) {
      sealed = await api.fileGet(id);
      await this._kvPut("files", id, sealed).catch(() => {});
    }
    return C.openBytes(key, sealed, `${id}|${k}`);
  }
  async deleteFile(id) {
    await api.fileDelete(id).catch((e) => { if (!(e instanceof ApiError && e.status === 404)) throw e; });
    const t = this.db.transaction("files", "readwrite");
    t.objectStore("files").delete(id);
    await txDone(t);
  }

  // ---------- Synchronisation ----------
  schedulePush(ms = 600) {
    if (this.closed) return;
    clearTimeout(this._pt);
    this._pt = setTimeout(() => this.sync(), ms);
  }

  sync({ full = false } = {}) {
    if (this.closed) return Promise.resolve();
    if (this._syncing) { this._again = this._again || { full }; return this._syncing; }
    this._syncing = (async () => {
      this._setStatus({ state: "syncing" });
      try {
        await this._push();
        await this._pull(full);
        await this._push();
        this._setStatus({ state: "ok", last: Date.now(), error: "" });
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) this._setStatus({ state: "offline", error: "" });
        else if (e instanceof ApiError && (e.status === 401 || e.status === 429)) {
          this._setStatus({ state: "error", error: "auth" });
          if (this.onAuthLost) this.onAuthLost(e);
        } else {
          console.error(e);
          this._setStatus({ state: "error", error: (e && e.message) || "erreur" });
        }
      } finally {
        this._syncing = null;
        if (this._again && !this.closed) { const a = this._again; this._again = null; setTimeout(() => this.sync(a), 30); }
      }
    })();
    return this._syncing;
  }

  async _push() {
    for (let guard = 0; guard < 100 && !this.closed; guard++) {
      const ids = [];
      for (const [id, m] of this.meta) if (m.dirty === 1) ids.push(id);
      this._updatePending();
      if (!ids.length) return;
      const batch = ids.slice(0, 150);
      const rows = await this._getRows(batch);
      const res = await api.push(rows.filter(Boolean).map((r) => r.env));
      const okIds = new Map(res.ok.map((o) => [o.id, o]));
      const fresh = await this._getRows(batch);
      const updates = [];
      for (const row of fresh) {
        if (!row) continue;
        const o = okIds.get(row.id);
        if (o) {
          if (row.env.u === o.u) updates.push({ ...row, etag: o.etag || row.etag, dirty: 0 });
          continue;
        }
        const rej = res.rejected.find((x) => x.id === row.id);
        if (rej) { updates.push({ ...row, dirty: 2, err: rej.reason }); console.warn("Refusé par le serveur", row.id, rej.reason); }
      }
      await this._writeRows(updates);
      if (res.conflicts.length) await this._applyRemote(res.conflicts, true);
      if (!res.ok.length && !res.conflicts.length && !res.rejected.length) return;
    }
  }

  async _pull(full) {
    const since = full ? 0 : await this._kvGet("kv", "since");
    if (since) {
      const r = await api.changes(since);
      if (!r.full) {
        await this._applyRemote(r.records);
        await this._kvPut("kv", "since", r.time);
        return;
      }
    }
    const idx = await api.index();
    const server = new Map(idx.items);
    const need = [];
    for (const [id, etag] of server) {
      const m = this.meta.get(id);
      if (!m || (m.etag !== etag && m.dirty !== 1)) need.push(id);
    }
    for (let i = 0; i < need.length; i += 400) {
      const r = await api.fetch(need.slice(i, i + 400));
      await this._applyRemote(r.records);
    }
    // Présent ici mais absent du serveur : on le renvoie (on ne supprime jamais sur absence).
    const lost = [];
    for (const [id, m] of this.meta) if (!server.has(id) && m.dirty === 0 && this.keyFor(m.k)) lost.push(id);
    if (lost.length) {
      const rows = (await this._getRows(lost)).filter(Boolean).map((r) => ({ ...r, dirty: 1 }));
      await this._writeRows(rows);
    }
    await this._kvPut("kv", "since", idx.time);
  }

  async _applyRemote(list, fromConflict = false) {
    const rows = [];
    for (const item of list) {
      const env = item && item.env;
      if (!env || !env.id) continue;
      const m = this.meta.get(env.id);
      if (m && m.dirty === 1 && m.u > env.u && !fromConflict) continue;
      if (m && m.etag && m.etag === item.etag && m.u === env.u && m.dirty !== 1) continue;
      rows.push({ id: env.id, env, etag: item.etag || null, dirty: 0 });
    }
    if (!rows.length) return;
    await this._writeRows(rows);
    await this._decryptInto(rows);
    this._emit();
    this._broadcast(rows.map((r) => r.id));
  }

  async _decryptInto(rows) {
    for (let i = 0; i < rows.length; i += 200) {
      const part = rows.slice(i, i + 200);
      const recs = await Promise.all(part.map((r) => (r.env.del ? null : this._decrypt(r.env))));
      part.forEach((r, j) => this._setMem(r.id, recs[j]));
    }
  }

  async _decrypt(env) {
    const key = this.keyFor(env.k);
    if (!key) return null;
    try {
      const rec = await C.openJSON(key, env, `${env.id}|${env.k}`);
      rec.id = env.id; rec._u = env.u; rec._by = env.by;
      return rec;
    } catch (e) {
      console.warn("Déchiffrement impossible", env.id);
      return null;
    }
  }

  async _reloadIds(ids) {
    if (!Array.isArray(ids) || this.closed) return;
    const rows = await this._getRows(ids);
    for (const r of rows) if (r) this.meta.set(r.id, { etag: r.etag, dirty: r.dirty, u: r.env.u, k: r.env.k });
    await this._decryptInto(rows.filter(Boolean));
    this._updatePending();
    this._emit();
  }

  // ---------- Mémoire ----------
  _setMem(id, rec, typeHint) {
    const prev = this.recs.get(id);
    if (prev) { const mm = this.types.get(prev.t); if (mm) mm.delete(id); }
    if (rec && rec.t) {
      this.recs.set(id, rec);
      if (!this.types.has(rec.t)) this.types.set(rec.t, new Map());
      this.types.get(rec.t).set(id, rec);
      this._changed.add(rec.t);
    } else this.recs.delete(id);
    if (prev) this._changed.add(prev.t);
    if (typeHint) this._changed.add(typeHint);
  }
  _emit() {
    if (this._emitting) return;
    this._emitting = true;
    queueMicrotask(() => {
      this._emitting = false;
      const types = this._changed;
      this._changed = new Set();
      for (const fn of this.listeners) { try { fn({ kind: "data", types }); } catch (e) { console.error(e); } }
    });
  }
  _setStatus(patch) {
    Object.assign(this.status, patch);
    for (const fn of this.listeners) { try { fn({ kind: "status", status: this.status }); } catch (e) { console.error(e); } }
  }
  _updatePending() {
    let n = 0, err = 0;
    for (const m of this.meta.values()) { if (m.dirty === 1) n++; else if (m.dirty === 2) err++; }
    if (n !== this.status.pending || err !== this.status.rejected) this._setStatus({ pending: n, rejected: err });
  }
  _broadcast(ids) { if (this.bc) try { this.bc.postMessage({ ids }); } catch { /* ignore */ } }

  // ---------- Accès IndexedDB ----------
  async _writeRows(rows) {
    if (!rows.length) return;
    const t = this.db.transaction("env", "readwrite");
    const os = t.objectStore("env");
    for (const r of rows) os.put(r);
    await txDone(t);
    for (const r of rows) this.meta.set(r.id, { etag: r.etag, dirty: r.dirty, u: r.env.u, k: r.env.k });
    this._updatePending();
  }
  async _deleteRows(ids) {
    const t = this.db.transaction("env", "readwrite");
    for (const id of ids) t.objectStore("env").delete(id);
    await txDone(t);
    for (const id of ids) this.meta.delete(id);
  }
  async _getRows(ids) {
    const t = this.db.transaction("env");
    const os = t.objectStore("env");
    return Promise.all(ids.map((id) => req2p(os.get(id))));
  }
  async _kvGet(store, key) { return req2p(this.db.transaction(store).objectStore(store).get(key)); }
  async _kvPut(store, key, value) {
    const t = this.db.transaction(store, "readwrite");
    t.objectStore(store).put(value, key);
    return txDone(t);
  }
  async allEnvs() { return req2p(this.db.transaction("env").objectStore("env").getAll()); }
}
