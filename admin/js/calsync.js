// Calendrier du Mac (iCloud) : envoi instantané des rendez-vous, lecture des autres
// calendriers et des modifications faites directement sur le Mac.
import { app } from "./state.js";
import { api } from "./api.js";
import { CalDAV, calErrorText } from "./lib/caldav.js";
import { buildICS, parseICS, expandAll, weeklyRule } from "./lib/ics.js";
import { getSettings, lieuOf, lieuAdresse, serviceOf, isCancelled, uni, BLOCS, fmtPhone } from "./model.js";
import { today, addDays, zonedToUtc } from "./dates.js";

export const UID_SUFFIX = "@homeomed-admin";
const SITE_SUFFIX = "@homeomed-site";
const listeners = new Set();
export const onCalChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

// Connexion : privée (praticienne seule) ou partagée avec l'équipe.
export function getConn() {
  const v = app.vault;
  if (!v) return null;
  const priv = v.all("calpriv")[0];
  const shared = v.get("calconn");
  const c = (priv && priv.enabled !== false && priv.user ? priv : null) || (shared && shared.enabled !== false && shared.user ? shared : null);
  return c || null;
}
export const connReady = (c = getConn()) => !!(c && c.user && c.pass && c.target && c.target.url);

function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

export function apptEvent(a, conn) {
  const st = getSettings(app.vault);
  const l = lieuOf(st, a.lieu);
  const where = l ? (lieuAdresse(l) ? `${l.nom}, ${lieuAdresse(l)}` : l.nom) : "";
  if (a.kind === "bloc") {
    return {
      uid: a.id + UID_SUFFIX, start: a.start, end: a.end, allDay: !!a.allDay,
      summary: a.titre || (BLOCS[a.bloc] || {}).nom || "Indisponible", location: where, description: a.notes || "",
      rrule: a.repeat ? weeklyRule(a.repeatUntil) : "", alarm: 0,
      exdates: a.repeat ? (a.skip || []).map((d) => d + "T" + a.start.slice(11, 16)) : [],
    };
  }
  const p = app.vault.get(a.patientId);
  const svc = serviceOf(st, a.service);
  const what = svc ? svc.nom : uni(a.univers).nom;
  const privacy = (conn && conn.privacy) || "full";
  let who = p ? `${p.prenom || ""} ${p.nom || ""}`.trim() : a.titre || "Rendez-vous";
  if (privacy === "short" && p) who = `${p.prenom || ""} ${(p.nom || "").slice(0, 1)}.`.trim();
  if (privacy === "service") who = "RDV";
  const desc = [what, privacy === "full" && p && p.tel ? "Tél. " + fmtPhone(p.tel) : "", "Ajouté depuis l'espace admin HOMEOMED"].filter(Boolean).join("\n");
  return {
    uid: a.id + UID_SUFFIX, start: a.start, end: a.end, allDay: false,
    summary: `${who} – ${what}`, location: where, description: desc, rrule: "", alarm: Number(conn && conn.alarm) || 0,
  };
}
const sigOf = (ev) => hash(JSON.stringify([ev.start, ev.end, ev.allDay, ev.summary, ev.location, ev.description, ev.rrule, ev.alarm, ev.exdates || []]));

export function calState(a) {
  const conn = getConn();
  if (!connReady(conn)) return "off";
  const c = a.cal || {};
  if (isCancelled(a)) return c.href && c.state !== "deleted" ? "pending" : "ok";
  if (c.state === "ok" && c.target === conn.target.url && c.hash === sigOf(apptEvent(a, conn))) return "ok";
  if (c.state === "error") return "error";
  return "pending";
}

async function saveCal(id, cal) {
  const cur = app.vault.get(id);
  if (!cur) return;
  await app.vault.put({ ...cur, cal });
}

async function pushOne(a, conn, dav) {
  const c = a.cal || {};
  if (isCancelled(a)) {
    if (!c.href || c.state === "deleted") return;
    let r = await dav.del(c.href, c.etag);
    if (r.status === 412) r = await dav.del(c.href);
    if ([200, 204, 404, 410].includes(r.status)) await saveCal(a.id, { state: "deleted", target: c.target, at: Date.now() });
    else await saveCal(a.id, { ...c, state: "error", err: "HTTP " + r.status, at: Date.now() });
    return;
  }
  const ev = apptEvent(a, conn);
  const h = sigOf(ev);
  const sameCal = c.href && c.target === conn.target.url;
  const href = sameCal ? c.href : conn.target.url + encodeURIComponent(a.id) + ".ics";
  const ics = buildICS({ ...ev, seq: (c.seq || 0) + (c.hash && c.hash !== h ? 1 : 0) });
  let r = await dav.put(href, ics, sameCal && c.state !== "deleted" ? c.etag : null);
  if (r.status === 412) r = await dav.putForce(href, ics);
  if (r.status >= 200 && r.status < 300) {
    let etag = r.headers.etag;
    if (!etag) { const g = await dav.get(href); etag = g.headers.etag || ""; }
    await saveCal(a.id, { state: "ok", href, etag, hash: h, target: conn.target.url, seq: (c.seq || 0) + 1, at: Date.now() });
    if (c.href && !sameCal && c.state !== "deleted") dav.del(c.href).catch(() => {});
  } else {
    await saveCal(a.id, { ...c, state: "error", err: "HTTP " + r.status, hash: c.hash, at: Date.now() });
  }
}

let running = null, again = false;
// Envoie au calendrier tout ce qui n'y est pas encore à jour.
export function reconcile() {
  if (running) { again = true; return running; }
  // « finally » passe toujours après cette affectation, même quand il n'y a rien à
  // faire : sinon « running » resterait posé et le calendrier ne serait plus mis à jour.
  running = reconcileOnce().finally(() => {
    running = null;
    emit();
    if (again) { again = false; setTimeout(reconcile, 200); }
  });
  return running;
}

async function reconcileOnce() {
  const conn = getConn();
  if (!connReady(conn) || !navigator.onLine || !app.vault) return;
  const dav = new CalDAV(conn);
  const from = addDays(today(), -45);
  const now = Date.now();
  const todo = app.vault.all("appt").filter((a) => {
    if (a.start.slice(0, 10) < from && !a.repeat) return false;
    const s = calState(a);
    if (s === "error" && a.cal && a.cal.hash === sigOf(apptEvent(a, conn)) && now - (a.cal.at || 0) < 10 * 60000) return false;
    return s === "pending" || s === "error";
  });
  for (const a of todo) {
    if (!app.vault) return;
    try { await pushOne(app.vault.get(a.id) || a, conn, dav); }
    catch (e) { console.warn("calendrier", e); if (e && e.code === "auth") break; if (e && e.code === "network") break; }
  }
  for (const d of app.vault.all("caldel")) {
    try {
      const r = await dav.del(d.href);
      if ([200, 204, 404, 410, 412].includes(r.status)) await app.vault.remove(d.id);
    } catch { break; }
  }
}

// Suppression définitive d'un rendez-vous : on retire aussi l'événement du calendrier.
export async function forgetAppt(a) {
  const c = a.cal || {};
  if (!c.href || c.state === "deleted") return;
  const conn = getConn();
  try {
    if (!connReady(conn) || !navigator.onLine) throw new Error("hors ligne");
    const r = await new CalDAV(conn).del(c.href);
    if (![200, 204, 404, 410].includes(r.status)) throw new Error("HTTP " + r.status);
  } catch {
    await app.vault.put({ t: "caldel", href: c.href });
  }
}

// ---------------------------------------------------------------- Lecture des calendriers
const cache = new Map();
export function clearCalCache() { cache.clear(); }

export async function externalEvents(from, to, { force = false } = {}) {
  const key = from + "|" + to;
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < 120000) return hit;
  const conn = getConn();
  const events = [], errors = [];
  let imported = 0;
  if (conn && conn.user && conn.pass && navigator.onLine) {
    const dav = new CalDAV(conn);
    const fromMs = zonedToUtc(from + "T00:00"), toMs = zonedToUtc(to + "T00:00");
    const cals = [...(conn.show || [])];
    if (conn.target && !cals.some((c) => c.url === conn.target.url)) cals.push({ ...conn.target, hidden: true });
    await Promise.all(cals.map(async (c) => {
      try {
        for (const it of await dav.events(c.url, fromMs, toMs)) {
          const evs = parseICS(it.data);
          const ours = evs.find((e) => e.uid.endsWith(UID_SUFFIX));
          if (ours) { imported += await importMacEdit(ours, it); continue; }
          // Calendrier des rendez-vous non coché : on y montre quand même les appels
          // découverte réservés sur le site.
          if (c.hidden && !evs.some((e) => e.uid.endsWith(SITE_SUFFIX))) continue;
          for (const o of expandAll(evs, from, to)) {
            if (o.transp === "TRANSPARENT" && o.allDay) continue;
            events.push({ ...o, ext: true, calName: c.name, color: c.color });
          }
        }
      } catch (e) { errors.push(`${c.name} : ${calErrorText(e)}`); }
    }));
  }
  for (const f of (conn && conn.feeds) || []) {
    try {
      const r = await api.relay({ url: f.url.replace(/^webcal:/i, "https:"), method: "GET", headers: { Accept: "text/calendar" } });
      if (r.status !== 200) throw new Error("code " + r.status);
      for (const o of expandAll(parseICS(r.body), from, to)) events.push({ ...o, ext: true, calName: f.name || "Calendrier externe", color: f.color || "#8a9096" });
    } catch (e) { errors.push(`${f.name || f.url} : ${e.message || e}`); }
  }
  const res = { at: Date.now(), events, errors, imported };
  cache.set(key, res);
  if (cache.size > 30) cache.delete(cache.keys().next().value);
  return res;
}

// Un rendez-vous déplacé sur le Mac : on reprend le nouvel horaire.
async function importMacEdit(ev, item) {
  const id = ev.uid.slice(0, -UID_SUFFIX.length);
  const a = app.vault.get(id);
  if (!a || a.t !== "appt" || a.repeat || isCancelled(a) || ev.recurrenceId) return 0;
  const c = a.cal || {};
  if (!item.etag || c.etag === item.etag) return 0;
  const conn = getConn();
  if (!ev.allDay && (ev.start !== a.start || ev.end !== a.end)) {
    const upd = { ...a, start: ev.start, end: ev.end };
    await app.vault.put({ ...upd, macEdit: Date.now(), cal: { ...c, state: "ok", etag: item.etag, href: item.href, hash: sigOf(apptEvent(upd, conn)), at: Date.now() } });
    return 1;
  }
  await app.vault.put({ ...a, cal: { ...c, etag: item.etag } });
  return 0;
}

export async function discover({ server, user, pass }) {
  return new CalDAV({ server, user, pass }).discover();
}
export { calErrorText };
