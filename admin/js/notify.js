// E-mails et SMS automatiques aux patients : l'espace admin envoie au serveur les
// rendez-vous à venir (prénom, nom, e-mail, portable, horaire, lieu, prestation — jamais
// de données médicales) et récupère les changements d'horaire faits en ligne par les patients.
import { app } from "./state.js";
import { call } from "./api.js";
import { getSettings, lieuOf, lieuAdresse, serviceOf, uni, contactEmail, isCancelled, fmtPhone, fullName } from "./model.js";
import { today, addDays, fmtDate, timeOf } from "./dates.js";
import { ownEvents } from "./views/agenda.js";
import { externalEvents, getConn } from "./calsync.js";
import { mobileE164, SMS_KINDS } from "./lib/sms.js";

export { SMS_KINDS };

export const MAIL_KINDS = {
  confirm: { nom: "Confirmation à la prise de rendez-vous", court: "Confirmation" },
  remind: { nom: "Rappel 24 h avant le rendez-vous", court: "Rappel 24 h" },
  change: { nom: "Modification d'horaire ou de lieu", court: "Modification" },
  cancel: { nom: "Annulation", court: "Annulation" },
  resched: { nom: "Confirmation au patient qui change son horaire en ligne", court: "Changement en ligne" },
  notify: { nom: "Alerte à la praticienne quand un patient change son horaire", court: "Alerte praticienne" },
};

// Par défaut, un rendez-vous à Fribourg ne peut être déplacé que sur un jeudi ; les autres
// cabinets, sur tous les jours ouverts (réglable dans Paramètres › E-mails automatiques).
function defaultLieuxJour(st) {
  const phys = (st.lieux || []).filter((l) => l.rue).map((l) => l.id);
  if (!phys.includes("fribourg")) return {};
  const out = {};
  for (const d of [1, 2, 3, 4, 5]) out[d] = d === 4 ? phys : phys.filter((id) => id !== "fribourg");
  return out;
}

// Fribourg : le 2e jeudi du mois (jours 8 à 14), de 9 h à 12 h et de 13 h 30 à 18 h.
const hasFribourg = (st) => (st.lieux || []).some((l) => l.id === "fribourg" && l.rue);
const defaultLieuxMois = (st) => (hasFribourg(st) ? { fribourg: [2] } : {});
const defaultLieuxHeures = (st) => (hasFribourg(st) ? { fribourg: "09:00-12:00, 13:30-18:00" } : {});

export function mailSettings(st = getSettings(app.vault)) {
  const m = st.mail || {};
  return {
    on: !!m.on, since: m.since || 0,
    enabled: { confirm: true, remind: true, change: true, cancel: true, resched: true, notify: true, ...(m.enabled || {}) },
    reschedOn: m.reschedOn !== false, delaiH: m.delaiH || 24, maxChanges: m.maxChanges || 2, pas: m.pas || 30, fenetre: m.fenetre || 28,
    notifyEmail: m.notifyEmail || "", replyTo: m.replyTo || "", fromName: m.fromName || "",
    templates: m.templates || {}, lieuxJour: m.lieuxJour || defaultLieuxJour(st), siteUrl: m.siteUrl || "",
    lieuxMois: m.lieuxMois || defaultLieuxMois(st), lieuxHeures: m.lieuxHeures || defaultLieuxHeures(st),
  };
}

// Le patient (ou son représentant, pour un enfant) qui reçoit les e-mails.
export function mailRecipient(p) {
  if (!p) return null;
  if (p.email) return { email: p.email, prenom: p.prenom || "", nom: p.nom || "", pour: "" };
  const r = p.representant || {};
  if (r.email) return { email: r.email, prenom: r.nom || "", nom: "", pour: p.prenom || fullName(p) };
  return null;
}
export const apptMailOn = (a) => a && a.kind !== "bloc" && a.mail !== false;

// ---------------------------------------------------------------- SMS
export function smsSettings(st = getSettings(app.vault)) {
  const s = st.sms || {};
  return { on: !!s.on, since: s.since || 0, enabled: { confirm: true, remind: true, ...(s.enabled || {}) }, from: s.from || "", templates: s.templates || {} };
}
// Portable du patient, sinon de son représentant (enfant).
export function smsRecipient(p) {
  if (!p) return null;
  const t = mobileE164(p.tel);
  if (t) return { tel: t, prenom: p.prenom || "", nom: p.nom || "", pour: "" };
  const r = p.representant || {};
  const rt = mobileE164(r.tel);
  if (rt) return { tel: rt, prenom: r.nom || "", nom: "", pour: p.prenom || fullName(p) };
  return null;
}
export const apptSmsOn = (a) => a && a.kind !== "bloc" && a.sms !== false;

const physical = (l) => !!(l && l.rue);
export function notifyConfig(st = getSettings(app.vault)) {
  const m = mailSettings(st);
  const sm = smsSettings(st);
  const c = st.cabinet || {};
  const first = st.lieux.find(physical);
  const site = m.siteUrl || (/^https:/.test(location.origin) || /^http:\/\/(127\.0\.0\.1|localhost)/.test(location.origin) ? location.origin : "");
  return {
    enabled: m.on ? m.enabled : {}, reschedOn: m.on && m.reschedOn, templates: m.templates,
    horaires: st.agenda.horaires, lieuxJour: m.lieuxJour, lieuxMois: m.lieuxMois, lieuxHeures: m.lieuxHeures,
    lieux: st.lieux.map((l) => ({ id: l.id, nom: l.nom || "", adresse: lieuAdresse(l), physique: physical(l) })),
    cabinet: { nom: c.nom, praticienne: c.praticienne, titre: c.titre, tel: fmtPhone(c.tel), email: c.email, site: c.site, adresse: lieuAdresse(first) },
    pas: m.pas, fenetre: m.fenetre, delaiH: m.delaiH, maxChanges: m.maxChanges,
    notifyEmail: m.notifyEmail, replyTo: m.replyTo, fromName: m.fromName, siteUrl: site,
    sms: sm.on ? sm.enabled : {}, smsFrom: sm.from, smsTemplates: sm.templates,
  };
}

function jobFor(a, st, m, sm) {
  if (!a || a.kind === "bloc" || !/^appt-/.test(a.id)) return null;
  const p = app.vault.get(a.patientId);
  const to = m.on && apptMailOn(a) ? mailRecipient(p) : null;
  const ph = sm.on && apptSmsOn(a) ? smsRecipient(p) : null;
  if (!to && !ph) return null;
  const who = to || ph;
  const l = lieuOf(st, a.lieu);
  const svc = serviceOf(st, a.service);
  const what = (svc ? svc.libelle || svc.nom : uni(a.univers).nom) + (who.pour ? ` (${who.pour})` : "");
  return {
    id: a.id, email: to ? to.email : "", prenom: who.prenom, nom: who.nom, start: a.start, end: a.end, service: what,
    lieu: a.lieu || "", lieuNom: l ? l.nom : "", lieuAdresse: lieuAdresse(l), statut: a.statut || "prevu",
    calHref: (a.cal && a.cal.state === "ok" && a.cal.href) || "", mail: !!to, resched: a.resched !== false,
    confirm: !!(to && m.since && (a.createdAt || 0) >= m.since),
    tel: ph ? ph.tel : "", sms: !!ph, confirmSms: !!(ph && sm.since && (a.createdAt || 0) >= sm.since),
  };
}

// Plages occupées (sans aucun nom) pour proposer des créneaux libres aux patients.
async function busyItems(st, m) {
  const from = today(), to = addDays(from, (m.fenetre || 28) + 2);
  const items = [];
  for (const e of ownEvents(from, to)) {
    if (e.kind !== "bloc" && (isCancelled(e) || e.statut === "absent")) continue;
    const s = e.start.length === 10 ? e.start + "T00:00" : e.start;
    const f = e.end.length === 10 ? e.end + "T00:00" : e.end;
    items.push([s, f, e.kind === "bloc" ? "" : e.id]);
  }
  if (getConn() && navigator.onLine) {
    try {
      // Le calendrier ne doit jamais retarder les e-mails : 10 s au plus.
      const r = await Promise.race([externalEvents(from, to), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 10000))]);
      for (const e of r.events) {
        if (e.transp === "TRANSPARENT") continue;
        if (e.allDay) items.push([e.start.slice(0, 10) + "T00:00", (e.end || addDays(e.start.slice(0, 10), 1)).slice(0, 10) + "T00:00", ""]);
        else items.push([e.start, e.end, ""]);
      }
    } catch { /* calendrier indisponible : on garde l'agenda */ }
  }
  return items.filter((x) => x[1] > x[0]);
}

// ---------------------------------------------------------------- Synchronisation
const state = { last: 0, hash: "", running: null, again: false, timer: 0, result: null, error: "", pulled: 0 };
export const notifyState = () => state;
export function resetNotify() { clearTimeout(state.timer); Object.assign(state, { last: 0, hash: "", again: false, result: null, error: "", pulled: 0 }); }

function hashOf(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36) + ":" + s.length;
}

export function scheduleNotify(ms = 2500) {
  clearTimeout(state.timer);
  state.timer = setTimeout(() => runNotify().catch((e) => console.warn("e-mails", e)), ms);
}

export function runNotify({ force = false } = {}) {
  if (state.running) { state.again = true; return state.running; }
  // « finally » passe toujours après cette affectation, même quand il n'y a rien à
  // attendre : sinon « running » resterait posé et plus rien ne partirait.
  state.running = notifyOnce(force).finally(() => {
    state.running = null;
    if (state.again) { state.again = false; scheduleNotify(500); }
  });
  return state.running;
}

async function notifyOnce(force) {
  try {
    if (!app.vault || !navigator.onLine) return;
    const st = getSettings(app.vault);
    const m = mailSettings(st);
    const sm = smsSettings(st);
    if (!m.on && !sm.on) {
      // Tout est désactivé : on efface une seule fois ce que le serveur garde encore.
      const off = [st.mail && st.mail.off, st.sms && st.sms.off].filter(Boolean).sort().pop();
      if (off && off !== state.hash) {
        await call("notify/sync", { config: notifyConfig(st), jobs: [], full: true, from: "2000-01-01", busy: { items: [] } });
        state.hash = off;
      }
      // Changements faits dans le calendrier : repris même sans e-mails automatiques.
      if (force || Date.now() - state.pulled > 170000) { state.pulled = Date.now(); await applyChanges(); }
      return;
    }
    const from = addDays(today(), -1);
    const jobs = app.vault.all("appt").filter((a) => a.start >= from + "T00:00").map((a) => jobFor(a, st, m, sm)).filter(Boolean);
    const config = notifyConfig(st);
    const items = await busyItems(st, m);
    const h = hashOf(JSON.stringify([config, jobs, items]));
    if (force || h !== state.hash || Date.now() - state.last > 30 * 60000) {
      const r = await call("notify/sync", { config, jobs, full: true, from, busy: { items } });
      state.result = r;
      state.error = "";
      // Beaucoup de fiches nouvelles d'un coup : le serveur traite par lots, on renvoie.
      if (r.partial) { state.again = true; return; }
      state.hash = h;
      state.last = Date.now();
    }
    // Changements faits par les patients : vérifiés toutes les 3 minutes au plus.
    if (force || Date.now() - state.pulled > 170000) { state.pulled = Date.now(); await applyChanges(); }
  } catch (e) {
    state.error = (e && e.code) || (e && e.message) || "erreur";
  }
}

// Changements faits par les patients sur la page « Mon rendez-vous ».
async function applyChanges() {
  const r = await call("notify/changes", {});
  const done = [];
  for (const c of r.changes || []) {
    const a = app.vault.get(c.id);
    if (!a) { done.push(c.id); continue; }
    // Rendez-vous supprimé ou annulé par Paola dans son calendrier (Mac, iPhone).
    if (c.cancel) {
      if (!isCancelled(a)) await app.vault.put({ ...a, statut: "annule", ...(c.client ? { selfCancel: c.at } : { macCancel: c.at }), cal: { ...(a.cal || {}), state: "deleted", at: Date.now() } });
      done.push(c.id);
      continue;
    }
    if (a.start === c.to.start && a.end === c.to.end) { done.push(c.id); continue; }
    if (a.start === c.from.start && a.end === c.from.end) {
      await app.vault.put(c.mac
        ? { ...a, start: c.to.start, end: c.to.end, macEdit: c.at }
        : { ...a, start: c.to.start, end: c.to.end, selfResched: { at: c.at, from: c.from.start, seen: false } });
      done.push(c.id);
      continue;
    }
    // Modifié entre-temps dans l'agenda : la version de l'agenda l'emporte.
    done.push(c.id);
  }
  if (done.length) await call("notify/ack", { ids: done });
}

export function selfReschedList() {
  if (!app.vault) return [];
  return app.vault.all("appt").filter((a) => a.selfResched && !a.selfResched.seen).sort((x, y) => (x.selfResched.at < y.selfResched.at ? 1 : -1));
}
export async function markSeen(id) {
  const a = app.vault.get(id);
  if (a && a.selfResched) await app.vault.put({ ...a, selfResched: { ...a.selfResched, seen: true } });
}
export const reschedText = (a) => `${fmtDate(a.selfResched.from, { dow: true, noYear: true })} à ${timeOf(a.selfResched.from)} → ${fmtDate(a.start, { dow: true, noYear: true })} à ${timeOf(a.start)}`;

// ---------------------------------------------------------------- Réglages (espace admin)
export const notifyApi = {
  status: () => call("notify/status", {}),
  secrets: (b) => call("notify/secrets", b),
  test: (to, kind) => call("notify/test", { to, kind }),
  preview: (kind, config) => call("notify/preview", { kind, config }),
  smsTest: (to, kind, config) => call("notify/test", { channel: "sms", to, kind, config }),
  smsPreview: (kind, config) => call("notify/preview", { channel: "sms", kind, config }),
  smsCredits: () => call("notify/smscredits", {}),
};
