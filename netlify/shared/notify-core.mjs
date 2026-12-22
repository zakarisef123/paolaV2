// E-mails automatiques aux patients (confirmation, rappel 24 h avant, modification,
// annulation), SMS de confirmation et de rappel 24 h avant, et changement d'horaire en
// ligne par le patient.
//
// Exception voulue au chiffrement de bout en bout : pour écrire aux patients même quand
// l'espace admin est fermé, le serveur garde, pour chaque rendez-vous À VENIR, le prénom,
// le nom, l'e-mail, le numéro de portable, l'horaire, le lieu et la prestation. Jamais le
// dossier médical, les notes ou les factures. Ces fiches sont effacées 2 jours après le
// rendez-vous.
// Même chose pour un appel découverte réservé sur le site avec une adresse e-mail, quand les
// e-mails automatiques sont activés : le nom tel qu'il a été tapé, l'e-mail, l'horaire et le
// type d'appel (jamais le téléphone ni les réponses au questionnaire), pour la confirmation
// et le rappel. Effacé 2 jours après l'appel.
//
// Clés (magasin « homeomed-admin ») :
//   n/config        réglages : textes des e-mails, horaires, lieux, options
//   n/secrets       serveur d'envoi (SMTP), compte SMS et accès au calendrier (praticienne seule)
//   n/busy          plages occupées envoyées par l'espace admin (sans noms)
//   n/job/<id>      rendez-vous à venir (données ci-dessus + jeton du lien patient), ou appel
//                   réservé sur le site (id call-…, sans jeton ni lien patient)
//   n/at/<…>~<id>~… index : horaire, empreinte et état de chaque fiche, dans le nom de la clé
//   n/tok/<jeton>   lien patient → rendez-vous
//   n/chg/<id>      changement fait par un patient, à reporter dans l'agenda
//   n/slot/<date>   verrou anti double réservation
//   n/book/<début>-<fin>~<id>~<k|0>  appel découverte réservé sur le site : le créneau seul,
//                   sans nom (k = inscrit dans le calendrier). Effacé 2 jours après. Les
//                   e-mails de l'appel passent par sa fiche n/job/call-… (voir plus haut).
//   n/bookn/<jour>  nombre de réservations du jour (plafond contre les robots)
//   n/calcache      heures occupées lues dans le calendrier (sans titres), gardées 1 minute
//                   pour l'affichage des créneaux : iCloud n'est pas interrogé à chaque visite
//   n/log/<ms>      erreurs d'envoi (sans contenu des messages)
//   n/rl/<ip>       limite de requêtes de la page publique
//   n/state         dernier passage de la tâche planifiée
//   n/smsn/<mois>   nombre de SMS envoyés dans le mois (pour suivre le coût)

import { createHash, randomBytes } from "node:crypto";
import { parseICS, expandAll, buildICS } from "../../admin/js/lib/ics.js";
import { LOGO_PNG, LOGO_W, LOGO_H } from "./mail-logo.mjs";
import { utcToLocal, zonedToUtc, addDays, addMinutes, fmtDate, dow, hm, daysBetween, minutesBetween, timeOf } from "../../admin/js/dates.js";
import { gsm, smsLength, smsSender, mobileE164, DEFAULT_SMS } from "../../admin/js/lib/sms.js";

const DT_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/;
const D_RE = /^\d{4}-\d\d-\d\d$/;
const ID_RE = /^appt-[A-Za-z0-9_-]{4,80}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const EMAIL_RE = /^[^\s@<>()[\]",;:\\]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const CANCELLED = new Set(["annule", "tardif"]);
const STATUTS = new Set(["prevu", "confirme", "termine", "absent", "annule", "tardif"]);
const KINDS = ["confirm", "remind", "change", "cancel", "resched", "notify"];
const SMS_KINDS = ["confirm", "remind"];
// Appels découverte réservés sur le site (TDAH, coaching en sommeil) : lundi, mardi et jeudi, appels de
// 15 minutes entre 12 h et 13 h, jamais avant la reprise du lundi 11 janvier 2027.
// Indépendants des horaires de consultation.
// extra : créneaux ponctuels ouverts à la main pour un seul type d'appel, même hors des jours
// habituels ou avant la reprise (heure prise parmi « times » : la grille du site n'affiche que
// celles-là). Réservables jusqu'à extraCutoff minutes avant. Une journée entière bloquée dans
// le calendrier (vacances) ne les cache pas ; un rendez-vous à la même heure, si. Un créneau
// passé n'a plus d'effet.
export const CALLS = {
  days: [1, 2, 4], times: ["12:00", "12:15", "12:30", "12:45"], dur: 15, open: "2027-01-11", count: 6, horizon: 70, perDay: 25,
  extra: [
    // Créneaux de test (mercredi 23 décembre 2026, 12 h – 13 h, tous les types d'appel)
    { start: "2026-12-23T12:00" }, { start: "2026-12-23T12:15" }, { start: "2026-12-23T12:30" }, { start: "2026-12-23T12:45" },
  ], extraCutoff: 60,
  // Une seule fois : les appels réservés sur le site avant cette date (tous des tests) sont
  // retirés sans e-mail (réservation, fiche et événement du calendrier) : leurs créneaux se libèrent.
  resetBefore: "2026-12-21T16:00:00Z",
};
// Salles de visioconférence des appels découverte (gratuit, sans compte pour la personne).
const VISIO_BASE = "https://meet.jit.si/";
const CALL_KINDS = { tdah: "Appel découverte TDAH", tcci: "Appel découverte coaching en sommeil" };
// Nom tapé dans le formulaire, repris dans « Bonjour … » : des lettres, sans chiffres, liens ni
// adresses (sinon pas d'e-mail : le formulaire ne doit pas servir à écrire à quelqu'un d'autre).
const NAME_RE = /^(?![\s\S]*\p{L}\.\p{L}{2})[\p{L}\p{M}][\p{L}\p{M} '’.,&()-]{1,99}$/u;
const BOOK_RE = /^n\/book\/(\d{8}T\d{4})-(\d{8}T\d{4})~(call-[A-Za-z0-9_-]{8,40})~([k0])$/;
const PRIVACY = ["full", "short", "service"];
const sha = (s) => createHash("sha256").update(String(s)).digest("hex");
const str = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, n);
const line = (v, n) => str(v, n).replace(/[\r\n]+/g, " ").trim();
const email = (v) => { const e = line(v, 254); return EMAIL_RE.test(e) ? e : ""; };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export class NotifyError extends Error {
  constructor(status, code, detail) { super(code); this.status = status; this.code = code; this.detail = detail; }
}

// ---------------------------------------------------------------- Textes par défaut
export const DEFAULT_TEMPLATES = {
  confirm: {
    sujet: "Confirmation de votre rendez-vous du {date}",
    texte: "Bonjour {prenom},\n\nVotre rendez-vous est confirmé :\n\n{details}\n\n{changer}\n\nAu plaisir de vous voir,\n{signature}",
  },
  remind: {
    sujet: "Rappel : votre rendez-vous {jour} à {heure}",
    texte: "Bonjour {prenom},\n\nJe vous rappelle votre rendez-vous {jour} à {heure} :\n\n{details}\n\nEn cas d'empêchement, merci de me prévenir au plus vite au {telephone}.\n\n{signature}",
  },
  change: {
    sujet: "Nouvel horaire pour votre rendez-vous",
    texte: "Bonjour {prenom},\n\nVotre rendez-vous a été déplacé. Voici le nouvel horaire :\n\n{details}\n\n{changer}\n\n{signature}",
  },
  cancel: {
    sujet: "Annulation de votre rendez-vous du {date}",
    texte: "Bonjour {prenom},\n\nVotre rendez-vous du {date} à {heure} est annulé.\nPour convenir d'un nouveau rendez-vous, vous pouvez me joindre au {telephone}.\n\n{signature}",
  },
  resched: {
    sujet: "Changement confirmé : {date} à {heure}",
    texte: "Bonjour {prenom},\n\nLe changement d'horaire est bien enregistré. Votre rendez-vous :\n\n{details}\n\n{changer}\n\n{signature}",
  },
  // Avis au cabinet quand la personne annule elle-même en ligne (pas de réglage : toujours envoyé).
  notifycancel: {
    sujet: "{prenom} {nom} a annulé son rendez-vous",
    texte: "{prenom} {nom} a annulé son rendez-vous en ligne.\n\nHoraire libéré : {date} à {heure}\nLieu : {lieu}\nPrestation : {prestation}\n\n{calendrier}",
  },
  notify: {
    sujet: "{prenom} {nom} a déplacé son rendez-vous",
    texte: "{prenom} {nom} a déplacé son rendez-vous en ligne.\n\nAncien horaire : {ancien}\nNouvel horaire : {date} à {heure}\nLieu : {lieu}\nPrestation : {prestation}\n\n{calendrier}",
  },
};

function parseHours(s) {
  return String(s || "").split(",").map((x) => x.trim()).filter(Boolean).map((r) => {
    const m = /^(\d{1,2}):(\d\d)\s*-\s*(\d{1,2}):(\d\d)$/.exec(r);
    return m ? [+m[1] * 60 + +m[2], +m[3] * 60 + +m[4]] : null;
  }).filter((x) => x && x[1] > x[0]);
}

// Jours fériés (Vaud et Fribourg) : pas de changement d'horaire en ligne ces jours-là.
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
const HOLIDAYS = new Map();
export function holidays(y) {
  if (HOLIDAYS.has(y)) return HOLIDAYS.get(y);
  const e = easter(y);
  let sun = `${y}-09-01`;
  while (dow(sun) !== 0) sun = addDays(sun, 1);
  const set = new Set([
    `${y}-01-01`, `${y}-01-02`, addDays(e, -2), addDays(e, 1), addDays(e, 39), addDays(e, 50), addDays(e, 60),
    `${y}-08-01`, `${y}-08-15`, addDays(sun, 15), `${y}-11-01`, `${y}-12-08`, `${y}-12-25`, `${y}-12-26`,
  ]);
  HOLIDAYS.set(y, set);
  return set;
}

// Réglages envoyés par l'espace admin : tout est filtré et borné.
export function cleanConfig(c = {}) {
  const out = { enabled: {}, templates: {}, horaires: {}, lieuxJour: {}, lieuxMois: {}, lieuxHeures: {}, lieux: [], cabinet: {} };
  for (const k of KINDS) out.enabled[k] = !!(c.enabled && c.enabled[k]);
  out.reschedOn = !!c.reschedOn;
  for (const k of KINDS) {
    const t = c.templates && c.templates[k];
    if (t && (t.sujet || t.texte)) out.templates[k] = { sujet: line(t.sujet, 200), texte: str(t.texte, 4000) };
  }
  for (let d = 0; d < 7; d++) {
    const h = c.horaires && c.horaires[d];
    out.horaires[d] = typeof h === "string" && /^[\d:,\s-]*$/.test(h) ? h.slice(0, 100) : "";
    const lj = c.lieuxJour && c.lieuxJour[d];
    out.lieuxJour[d] = Array.isArray(lj) ? lj.map((x) => line(x, 40)).filter(Boolean).slice(0, 10) : [];
  }
  // Lieu tenu certaines semaines du mois seulement (ex. Fribourg : 2 = jours 8 à 14, donc le
  // 2e jeudi) et ses horaires propres (sinon ceux du jour).
  for (const [id, v] of Object.entries(c.lieuxMois && typeof c.lieuxMois === "object" ? c.lieuxMois : {}).slice(0, 12)) {
    const k = line(id, 40), w = Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 5))] : [];
    if (k && w.length && w.length < 5) out.lieuxMois[k] = w;
  }
  for (const [id, h] of Object.entries(c.lieuxHeures && typeof c.lieuxHeures === "object" ? c.lieuxHeures : {}).slice(0, 12)) {
    const k = line(id, 40);
    if (k && typeof h === "string" && /^[\d:,\s-]*$/.test(h) && parseHours(h).length) out.lieuxHeures[k] = h.slice(0, 100);
  }
  for (const l of (Array.isArray(c.lieux) ? c.lieux : []).slice(0, 12)) {
    const id = line(l && l.id, 40);
    if (id) out.lieux.push({ id, nom: line(l.nom, 120), adresse: line(l.adresse, 200), physique: l.physique !== false });
  }
  const cab = c.cabinet || {};
  out.cabinet = { nom: line(cab.nom, 80), praticienne: line(cab.praticienne, 80), titre: line(cab.titre, 120), tel: line(cab.tel, 40), email: email(cab.email), site: line(cab.site, 120), adresse: line(cab.adresse, 200) };
  out.pas = [15, 20, 30, 45, 60].includes(+c.pas) ? +c.pas : 30;
  out.fenetre = Math.max(7, Math.min(90, Math.round(+c.fenetre || 28)));
  out.delaiH = Math.max(2, Math.min(96, Math.round(+c.delaiH || 24)));
  out.maxChanges = Math.max(1, Math.min(5, Math.round(+c.maxChanges || 2)));
  out.notifyEmail = email(c.notifyEmail);
  out.replyTo = email(c.replyTo);
  out.fromName = line(c.fromName, 80);
  out.sms = {};
  for (const k of SMS_KINDS) out.sms[k] = !!(c.sms && c.sms[k]);
  out.smsFrom = smsSender(c.smsFrom, smsSender(out.cabinet.nom));
  out.smsTemplates = {};
  for (const k of SMS_KINDS) { const t = c.smsTemplates && c.smsTemplates[k]; if (t && typeof t === "string") out.smsTemplates[k] = str(t, 640); }
  try { const u = new URL(String(c.siteUrl || "")); out.siteUrl = u.protocol === "https:" || u.hostname === "127.0.0.1" || u.hostname === "localhost" ? u.origin : ""; } catch { out.siteUrl = ""; }
  return out;
}

function cleanJob(j) {
  if (!j || !ID_RE.test(String(j.id || ""))) return null;
  if (!DT_RE.test(String(j.start || "")) || !DT_RE.test(String(j.end || "")) || j.end <= j.start) return null;
  let calHref = "";
  try { const u = new URL(String(j.calHref || "")); if (u.protocol === "https:" || u.hostname === "127.0.0.1") calHref = u.toString().slice(0, 600); } catch { /* aucun */ }
  return {
    id: j.id, email: email(j.email), prenom: line(j.prenom, 80), nom: line(j.nom, 80),
    start: j.start, end: j.end, service: line(j.service, 140), lieu: line(j.lieu, 40), lieuNom: line(j.lieuNom, 120), lieuAdresse: line(j.lieuAdresse, 200),
    statut: STATUTS.has(j.statut) ? j.statut : "prevu", calHref, mail: j.mail !== false, confirm: !!j.confirm, resched: j.resched !== false,
    tel: mobileE164(j.tel), sms: j.sms === true, confirmSms: !!j.confirmSms,
  };
}

function checkHttps(raw, allowLocal) {
  const u = new URL(String(raw));
  if (u.username || u.password) throw new Error("bad_url");
  if (allowLocal && u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u;
  if (u.protocol !== "https:") throw new Error("https_only");
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(h)) throw new Error("host_refused");
  return u;
}

const decodeXml = (s) => String(s || "").trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
  .replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "amp") return "&"; if (k === "quot") return '"'; if (k === "apos") return "'";
    return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
  });

// ---------------------------------------------------------------- Module
export function createNotify({ store, now, doFetch, sendMail, sms: smsApi, allowLocal = false, timeout = 8000 }) {
  const T = () => now();
  const W = () => utcToLocal(T());
  const getJSON = async (key) => { try { return await store.get(key, { type: "json", consistency: "strong" }); } catch { return null; } };
  const loadConfig = async () => cleanConfig((await getJSON("n/config")) || {});
  const loadSecrets = async () => (await getJSON("n/secrets")) || {};
  // once : une seule ligne par tranche de 10 minutes pour ce type d'erreur (calendrier
  // illisible lu à chaque visite de la page publique, par exemple).
  const log = async (kind, id, err, once = false) => {
    const t = T();
    const key = once ? `n/log/${String(t - (t % 600_000)).padStart(13, "0")}-${kind}` : `n/log/${String(t).padStart(13, "0")}-${randomBytes(3).toString("hex")}`;
    try { await store.setJSON(key, { t, kind, id, err: String(err && err.message || err).slice(0, 300) }); } catch { /* ignore */ }
  };

  // ---------- Index des fiches ----------
  // Une petite clé vide par rendez-vous : « n/at/<début>-<fin>~<id>~<empreinte>~<drapeaux> ».
  // Lister ces clés (un seul appel) suffit pour savoir quelles fiches relire, sans fichier
  // d'index partagé que deux appareils pourraient écraser en même temps.
  //   drapeaux : q = e-mail ou SMS en attente d'un nouvel essai, r = rappel(s) envoyé(s),
  //              c = annulé ou absent (ne bloque pas l'agenda), x = pas de rappel à prévoir
  const mailCh = (job) => job.mail !== false && !!job.email;
  const smsCh = (job) => job.sms === true && !!job.tel;
  const flagsOf = (job) => {
    let f = "";
    const sent = job.sent || {};
    if ((job.q || []).length) f += "q";
    if ((mailCh(job) || smsCh(job)) && (!mailCh(job) || sent.remind) && (!smsCh(job) || sent["sms:remind"])) f += "r";
    if (CANCELLED.has(job.statut) || job.statut === "absent") f += "c";
    if (CANCELLED.has(job.statut) || job.statut === "termine" || job.statut === "absent" || (!mailCh(job) && !smsCh(job))) f += "x";
    if (job.calHref) f += "k";
    return f || "0";
  };
  const compact = (dt) => dt.replace(/[-:]/g, "");
  const expand = (c) => `${c.slice(0, 4)}-${c.slice(4, 6)}-${c.slice(6, 8)}T${c.slice(9, 11)}:${c.slice(11, 13)}`;
  const atKey = (job) => `n/at/${compact(job.start)}-${compact(job.end)}~${job.id}~${job.h || "0"}~${flagsOf(job)}`;
  const AT_RE = /^n\/at\/(\d{8}T\d{4})-(\d{8}T\d{4})~((?:appt|call)-[A-Za-z0-9_-]{4,80})~([a-z0-9]+)~([a-z0-9]+)$/;
  async function atIndex() {
    const out = new Map();
    const { blobs } = await store.list({ prefix: "n/at/" });
    for (const b of blobs) {
      const m = AT_RE.exec(b.key);
      if (!m) { await store.delete(b.key).catch(() => {}); continue; }
      const prev = out.get(m[3]);
      if (prev) { prev.keys.push(b.key); prev.dup = true; continue; }
      out.set(m[3], { keys: [b.key], start: expand(m[1]), end: expand(m[2]), h: m[4], f: m[5] });
    }
    return out;
  }
  // Enregistre une fiche et met sa clé d'index à jour (idx : index déjà lu, sinon relu).
  async function saveJob(job, idx) {
    await store.setJSON("n/job/" + job.id, job);
    const key = atKey(job);
    const old = idx && idx.has(job.id) ? idx.get(job.id).keys : idx ? [] : (await store.list({ prefix: "n/at/" })).blobs.map((b) => b.key).filter((k) => k.includes(`~${job.id}~`));
    if (!old.includes(key)) await store.set(key, "1");
    for (const k of old) if (k !== key) await store.delete(k).catch(() => {});
    if (idx) idx.set(job.id, { keys: [key], start: job.start, end: job.end, h: job.h || "0", f: flagsOf(job) });
  }
  async function dropJob(id, token, keys = []) {
    await store.delete("n/job/" + id).catch(() => {});
    if (token) await store.delete("n/tok/" + token).catch(() => {});
    for (const k of keys) await store.delete(k).catch(() => {});
  }
  const hashJob = (j) => sha(JSON.stringify(j)).slice(0, 12);

  // ---------- Calendrier (iCloud) côté serveur ----------
  async function dav(cd, method, url, { depth, body, headers = {} } = {}) {
    let target = url;
    for (let hop = 0; hop < 4; hop++) {
      const u = checkHttps(target, allowLocal);
      const h = { authorization: "Basic " + Buffer.from(`${cd.user}:${cd.pass}`).toString("base64"), "user-agent": "HOMEOMED-admin/1.0", ...headers };
      if (depth != null) h.depth = String(depth);
      if (body && !h["content-type"]) h["content-type"] = "application/xml; charset=utf-8";
      const r = await doFetch(u.toString(), { method, headers: h, body, redirect: "manual", signal: AbortSignal.timeout(timeout) });
      const loc = r.headers.get("location");
      if ([301, 302, 303, 307, 308].includes(r.status) && loc) { target = new URL(loc, target).toString(); continue; }
      return { status: r.status, etag: r.headers.get("etag") || "", text: await r.text(), url: target };
    }
    throw new Error("redirects");
  }
  // Calendrier abonné (.ics, webcal://), lu sans identifiants : par ex. le lien d'export de
  // l'agenda OneDoc.
  async function getFeed(raw) {
    let target = String(raw).replace(/^webcal:/i, "https:");
    for (let hop = 0; hop < 4; hop++) {
      const u = checkHttps(target, allowLocal);
      const r = await doFetch(u.toString(), { method: "GET", headers: { accept: "text/calendar, */*;q=0.5", "user-agent": "HOMEOMED-admin/1.0" }, redirect: "manual", signal: AbortSignal.timeout(timeout) });
      const loc = r.headers.get("location");
      if ([301, 302, 303, 307, 308].includes(r.status) && loc) { target = new URL(loc, target).toString().replace(/^webcal:/i, "https:"); continue; }
      if (r.status !== 200) throw new Error("abonnement " + r.status);
      if (+(r.headers.get("content-length") || 0) > 5_000_000) throw new Error("abonnement trop gros");
      const text = await r.text();
      if (text.length > 5_000_000) throw new Error("abonnement trop gros");
      return text;
    }
    throw new Error("redirects");
  }
  // Plages occupées des calendriers iCloud choisis et des calendriers abonnés. Une source
  // illisible n'empêche pas de lire les autres : ok = toutes lues, targetOk = le calendrier
  // des rendez-vous (où s'inscrivent les appels réservés sur le site) a bien été lu.
  async function calBusy(cd, from, to) {
    const f = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const body = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${f(zonedToUtc(from + "T00:00"))}" end="${f(zonedToUtc(to + "T00:00"))}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
    const items = [];
    const add = (text) => {
      for (const e of expandAll(parseICS(text), from, to)) {
        if (e.transp === "TRANSPARENT") continue;
        const own = e.uid.endsWith("@homeomed-admin") ? e.uid.slice(0, -"@homeomed-admin".length) : "";
        if (e.allDay) items.push([e.start.slice(0, 10) + "T00:00", (e.end || addDays(e.start, 1)).slice(0, 10) + "T00:00", own]);
        else items.push([e.start, e.end, own]);
      }
    };
    const cals = cd.user && cd.pass ? [...new Set([...(cd.calendars || []), cd.target].filter(Boolean))].slice(0, 10) : [];
    const res = await Promise.allSettled([
      ...cals.map(async (cal) => {
        const r = await dav(cd, "REPORT", cal, { depth: 1, body });
        if (r.status !== 207) throw new Error("calendrier " + r.status);
        for (const part of r.text.split(/<(?:[A-Za-z0-9_-]+:)?response[\s>]/i).slice(1)) {
          const m = /<(?:[A-Za-z0-9_-]+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?calendar-data>/i.exec(part);
          if (m) add(decodeXml(m[1]));
        }
        return cal;
      }),
      ...(cd.feeds || []).slice(0, 10).map(async (url) => { add(await getFeed(url)); return url; }),
    ]);
    let ok = true, targetOk = false;
    for (const r of res) {
      if (r.status === "fulfilled") { if (r.value === cd.target) targetOk = true; }
      else { ok = false; await log("calendar", "", r.reason, true); }
    }
    return { items, ok, targetOk };
  }
  const wall = (s) => s.replace(/[-:]/g, "") + "00";
  async function moveCalEvent(cd, href, start, end) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const g = await dav(cd, "GET", href);
      if (g.status !== 200) return { ok: false, status: g.status };
      const text = g.text.replace(/\r?\n[ \t]/g, "");
      const a = text.indexOf("BEGIN:VEVENT"), b = text.indexOf("END:VEVENT");
      if (a < 0 || b < a) return { ok: false, status: 0 };
      const stamp = new Date(T()).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
      const ev = text.slice(a, b)
        .replace(/^DTSTART[^:\r\n]*:.*$/m, `DTSTART;TZID=Europe/Zurich:${wall(start)}`)
        .replace(/^DTEND[^:\r\n]*:.*$/m, `DTEND;TZID=Europe/Zurich:${wall(end)}`)
        .replace(/^DURATION:.*\r?\n?/m, "")
        .replace(/^SEQUENCE:(\d+)/m, (m0, n) => "SEQUENCE:" + (+n + 1))
        .replace(/^DTSTAMP:.*$/m, "DTSTAMP:" + stamp)
        .replace(/^LAST-MODIFIED:.*$/m, "LAST-MODIFIED:" + stamp);
      let ics = text.slice(0, a) + ev + text.slice(b);
      if (!/DTEND/.test(ev)) ics = ics.replace("END:VEVENT", `DTEND;TZID=Europe/Zurich:${wall(end)}\r\nEND:VEVENT`);
      if (!/BEGIN:VTIMEZONE[\s\S]*TZID:Europe\/Zurich/.test(ics)) {
        // Fuseau absent (événement modifié ailleurs) : on écrit l'heure en UTC.
        const u = (s) => new Date(zonedToUtc(s)).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
        ics = ics.replace(`DTSTART;TZID=Europe/Zurich:${wall(start)}`, `DTSTART:${u(start)}`).replace(`DTEND;TZID=Europe/Zurich:${wall(end)}`, `DTEND:${u(end)}`);
      }
      const p = await dav(cd, "PUT", href, { body: ics.replace(/\r?\n/g, "\r\n"), headers: { "content-type": "text/calendar; charset=utf-8", ...(g.etag ? { "if-match": g.etag } : {}) } });
      if (p.status === 412) continue;
      return { ok: p.status >= 200 && p.status < 300, status: p.status, etag: p.etag };
    }
    return { ok: false, status: 412 };
  }

  // ---------- E-mails ----------
  function relDay(s, nowW) {
    const n = daysBetween(nowW.slice(0, 10), s.slice(0, 10));
    if (n === 0) return "aujourd'hui";
    if (n === 1) return "demain";
    return "le " + fmtDate(s, { dow: true, noYear: true });
  }
  function vars(job, cfg, extra = {}) {
    const c = cfg.cabinet || {};
    const link = cfg.siteUrl && job.token ? `${cfg.siteUrl}/mon-rendez-vous/#${job.token}` : "";
    const deadline = addMinutes(job.start, -(cfg.delaiH || 24) * 60);
    // Délai déjà passé (rendez-vous pris moins de 24 h avant) : pas de lien, on prévient par téléphone.
    const canResched = cfg.reschedOn && link && job.resched !== false && deadline > W();
    // Plus de changement possible en ligne (nombre maximum atteint) : l'annulation reste possible.
    const onlyCancel = canResched && (job.changes || []).length >= (cfg.maxChanges || 2);
    const date = fmtDate(job.start, { dow: true });
    const lieu = job.visio ? `${job.lieuNom || "Visioconférence"} : ${job.visio}` : [job.lieuNom, job.lieuAdresse].filter(Boolean).join(", ");
    const signature = [c.praticienne, c.nom].filter(Boolean).join(" – ") + (c.tel ? `\n${c.tel}` : "");
    return {
      prenom: job.prenom || "", nom: job.nom || "", date, jour: relDay(job.start, W()), heure: timeOf(job.start), fin: timeOf(job.end),
      lieu: job.lieuNom || "", adresse: job.lieuAdresse || "", prestation: job.service || "", telephone: c.tel || "", email: c.email || "",
      site: c.site || "", cabinet: c.nom || "", praticienne: c.praticienne || "", signature, lien: canResched ? link : "",
      details: [`${date[0].toUpperCase() + date.slice(1)}, ${timeOf(job.start)} – ${timeOf(job.end)}`, job.service, lieu].filter(Boolean).join("\n"),
      changer: canResched
        ? `Un empêchement ? Vous pouvez ${onlyCancel ? "annuler" : "choisir un autre horaire ou annuler"} en ligne jusqu'au ${fmtDate(deadline, { dow: true, noYear: true })} à ${timeOf(deadline)} :\n${link}`
        : `En cas d'empêchement, merci de me prévenir au moins ${cfg.delaiH || 24} h à l'avance${c.tel ? " au " + c.tel : ""}.`,
      onlyCancel, visio: job.visio || "",
      ...extra,
    };
  }
  const fill = (t, v) => String(t || "").replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m));
  function htmlMail(tpl, v, cfg) {
    const c = cfg.cabinet || {};
    const box = `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;background:#F2F7FC;border:1px solid #DCE8F4;border-radius:8px;margin:0 0 18px"><tr><td style="padding:14px 16px;font-size:15px;line-height:1.6;color:#24292e">${esc(v.details).split("\n").map((l, i) => (i === 0 ? `<b style="color:#114774">${l}</b>` : l)).join("<br>")}</td></tr></table>`;
    const button = v.lien ? `<a href="${esc(v.lien)}" style="display:inline-block;background:#1C75BB;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:7px;font-weight:bold;font-size:15px">${v.onlyCancel ? "Annuler mon rendez-vous" : "Changer ou annuler mon rendez-vous"}</a>` : "";
    const changer = v.lien
      ? `<p style="margin:0 0 10px">${esc(v.changer.split("\n")[0])}</p><p style="margin:0 0 18px">${button}</p>`
      : `<p style="margin:0 0 14px">${esc(v.changer)}</p>`;
    // Appel en visioconférence : bouton pour rejoindre la salle, sous l'encadré.
    const visio = /^https:\/\/meet\.jit\.si\/HOMEOMED-[0-9a-f]{20}$/.test(v.visio || "")
      ? `<p style="margin:0 0 18px"><a href="${esc(v.visio)}" style="display:inline-block;background:#69C3CB;color:#0B3A5E;text-decoration:none;padding:11px 18px;border-radius:7px;font-weight:bold;font-size:15px">Rejoindre la visioconférence</a></p>`
      : "";
    const special = { details: box + visio, changer };
    const body = String(tpl).split(/\n{2,}/).map((p) => {
      const k = /^\s*\{(details|changer)\}\s*$/.exec(p);
      if (k) return special[k[1]];
      // Signature : nom de la praticienne en gras, coordonnées en dessous.
      const sig = () => { const [first, ...rest] = String(v.signature || "").split("\n"); return `<span style="display:inline-block;margin-top:6px;padding-left:12px;border-left:3px solid #69C3CB"><b style="color:#114774;font-size:15px">${esc(first)}</b>${rest.map((l) => "<br>" + esc(l)).join("")}</span>`; };
      const h = esc(p).replace(/\{(\w+)\}/g, (m, key) => (key === "lien" && v.lien ? `<a href="${esc(v.lien)}" style="color:#1C75BB">${esc(v.lien)}</a>` : key === "signature" ? "\u0000SIG\u0000" : v[key] != null ? esc(v[key]) : m)).replace(/\n/g, "<br>").replace("\u0000SIG\u0000", sig());
      // Formule d'accueil (« Bonjour … ») mise en avant.
      if (/^\s*(Bonjour|Hello|Dear)\b/.test(p)) return `<p style="margin:0 0 16px;font-size:17px;font-weight:bold;color:#114774">${h}</p>`;
      return `<p style="margin:0 0 14px">${h}</p>`;
    }).join("");
    const foot = [c.nom, c.adresse, c.tel, c.site].filter(Boolean).map(esc).join(" · ");
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#F5F3EF"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F3EF"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #E3E6EA;border-radius:12px;overflow:hidden">
<tr><td style="height:5px;line-height:5px;font-size:0;background:#1C75BB">&nbsp;</td></tr>
<tr><td align="center" style="padding:24px 26px 18px;border-bottom:1px solid #EEF0F2"><img src="cid:logo@homeomed" width="${LOGO_W}" height="${LOGO_H}" alt="${esc(c.nom || "HOMEOMED")}" style="display:block;border:0;width:${LOGO_W}px;height:auto;max-width:100%"></td></tr>
<tr><td style="padding:24px 26px 10px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#24292e">${body}</td></tr>
<tr><td style="padding:14px 26px 22px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#8a9096;border-top:1px solid #EEF0F2">${foot}<br>Message envoyé automatiquement.</td></tr></table>
</td></tr></table></body></html>`;
  }
  function compose(kind, job, cfg, extra = {}) {
    const t = { ...DEFAULT_TEMPLATES[kind], ...((cfg.templates || {})[kind] || {}) };
    const v = vars(job, cfg, extra);
    return { subject: fill(t.sujet, v).replace(/\s+/g, " ").trim().slice(0, 200), text: fill(t.texte, v).replace(/\n{3,}/g, "\n\n"), html: htmlMail(t.texte, v, cfg) };
  }
  async function deliver(kind, job, cfg, sec, extra = {}) {
    if (!sendMail) throw new Error("envoi non disponible");
    const smtp = sec.smtp;
    if (!smtp || !smtp.host || !smtp.user || !smtp.pass) throw new Error("serveur d'envoi non configuré");
    const toCabinet = kind === "notify" || kind === "notifycancel";
    const to = toCabinet ? cfg.notifyEmail || (cfg.cabinet || {}).email : job.email;
    if (!to) throw new Error("destinataire manquant");
    const m = compose(kind, job, cfg, extra);
    const from = smtp.from || smtp.user;
    const msg = {
      from: { name: cfg.fromName || (cfg.cabinet || {}).nom || "HOMEOMED", address: from }, to, subject: m.subject, text: m.text, html: m.html,
      replyTo: toCabinet ? undefined : cfg.replyTo || (cfg.cabinet || {}).email || undefined,
      headers: { "Auto-Submitted": "auto-generated" },
    };
    msg.attachments = [{ filename: "homeomed.png", contentType: "image/png", content: Buffer.from(LOGO_PNG, "base64"), cid: "logo@homeomed", contentDisposition: "inline" }];
    if (["confirm", "change", "resched"].includes(kind)) {
      msg.attachments.push({
        filename: "rendez-vous.ics", contentType: "text/calendar; charset=utf-8",
        content: buildICS({ uid: job.id + "-patient@homeomed", start: job.start, end: job.end, summary: `Rendez-vous – ${(cfg.cabinet || {}).nom || "HOMEOMED"}${job.service ? " (" + job.service + ")" : ""}`, location: job.visio || [job.lieuNom, job.lieuAdresse].filter(Boolean).join(", "), description: [job.visio ? "Visioconférence : " + job.visio : "", [cfg.cabinet && cfg.cabinet.praticienne, cfg.cabinet && cfg.cabinet.tel].filter(Boolean).join(" – ")].filter(Boolean).join("\n"), seq: (job.rev || 0) }),
      });
    }
    await sendMail(smtp, msg);
  }

  // ---------- SMS ----------
  // Textes courts, alphabet GSM (1 SMS = 160 caractères), heure à la suisse (9h30).
  const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  const smsHour = (s) => { const [h, m] = timeOf(s).split(":"); return `${+h}h${m === "00" ? "" : m}`; };
  const smsDay = (d) => `${JOURS[dow(d)]} ${d.slice(8, 10)}.${d.slice(5, 7)}`;
  function smsVars(job, cfg) {
    const d = job.start.slice(0, 10);
    const n = daysBetween(W().slice(0, 10), d);
    return {
      ...vars(job, cfg), date: smsDay(d), heure: smsHour(job.start), fin: smsHour(job.end),
      jour: n === 0 ? "aujourd'hui" : n === 1 ? "demain" : "le " + smsDay(d), lieu: job.lieuNom || "",
    };
  }
  function composeSms(kind, job, cfg) {
    const t = (cfg.smsTemplates || {})[kind] || DEFAULT_SMS[kind];
    const text = gsm(fill(t, smsVars(job, cfg)).replace(/\(\s*\)/g, "").replace(/ +([.,])/g, "$1"));
    return { text, ...smsLength(text) };
  }
  async function countSms(n) {
    const key = "n/smsn/" + W().slice(0, 7);
    const c = (await getJSON(key)) || { n: 0 };
    await store.setJSON(key, { n: (c.n || 0) + n }).catch(() => {});
  }
  async function deliverSms(kind, job, cfg, sec) {
    if (!smsApi) throw new Error("envoi de SMS non disponible");
    const cred = sec.sms;
    if (!cred || !cred.user || !cred.pass) throw new Error("compte SMS non configuré");
    if (!job.tel) throw new Error("pas de numéro de portable");
    const m = composeSms(kind, job, cfg);
    if (!m.text) throw new Error("SMS vide");
    await smsApi.send(cred, { to: job.tel, text: m.text, from: cfg.smsFrom || "HOMEOMED" }, { timeout: Math.max(timeout, 8000) });
    await countSms(m.parts);
  }

  // Traite les e-mails et SMS en attente d'une fiche (avec un budget de temps).
  // File : "confirm", "remind"… pour les e-mails ; "sms:confirm", "sms:remind" pour les SMS.
  async function flush(job, cfg, sec, deadline) {
    const q = job.q || [];
    const keep = [];
    const nowW = W();
    for (const kind of q) {
      if (T() > deadline) { keep.push(kind); continue; }
      const isSms = kind.startsWith("sms:");
      const k = isSms ? kind.slice(4) : kind;
      if (isSms ? !(cfg.sms || {})[k] || !smsCh(job) : !cfg.enabled[kind] || !mailCh(job)) continue;
      if (k !== "cancel" && job.start <= nowW) continue;
      if (k !== "cancel" && CANCELLED.has(job.statut)) continue;
      try {
        if (isSms) await deliverSms(k, job, cfg, sec);
        else await deliver(kind, job, cfg, sec);
        job.sent = { ...(job.sent || {}), [kind]: T() };
        delete job.err;
      }
      catch (e) {
        job.tries = (job.tries || 0) + 1;
        job.err = String(e && e.message || e).slice(0, 200);
        await log(kind, job.id, e);
        if (job.tries < 6) keep.push(kind);
      }
    }
    job.q = keep;
    if (!keep.length) delete job.tries;
    return job;
  }
  function remindDue(job, cfg) {
    if (!cfg.enabled.remind || !mailCh(job) || (job.sent || {}).remind || (job.q || []).includes("remind")) return false;
    if (CANCELLED.has(job.statut) || job.statut === "termine" || job.statut === "absent") return false;
    const startMs = zonedToUtc(job.start);
    const t = T();
    if (t < startMs - 24 * 3600_000 || t > startMs - 30 * 60_000) return false;
    const conf = (job.sent || {}).confirm || (job.sent || {}).change || (job.sent || {}).resched || 0;
    return !(conf && conf > startMs - 25 * 3600_000);
  }
  // SMS de rappel : même fenêtre ; pas de rappel si le SMS de confirmation vient de partir.
  function smsRemindDue(job, cfg) {
    const sent = job.sent || {};
    if (!(cfg.sms || {}).remind || !smsCh(job) || sent["sms:remind"] || (job.q || []).includes("sms:remind")) return false;
    if (CANCELLED.has(job.statut) || job.statut === "termine" || job.statut === "absent") return false;
    const startMs = zonedToUtc(job.start);
    const t = T();
    if (t < startMs - 24 * 3600_000 || t > startMs - 30 * 60_000) return false;
    const conf = sent["sms:confirm"] || 0;
    return !(conf && conf > startMs - 25 * 3600_000);
  }

  // ---------- Plages occupées et créneaux libres ----------
  // Appels découverte réservés sur le site (index : une clé vide par appel, sans nom).
  async function bookIndex() {
    const out = [];
    const { blobs } = await store.list({ prefix: "n/book/" });
    for (const b of blobs) {
      const m = BOOK_RE.exec(b.key);
      if (m) out.push({ key: b.key, start: expand(m[1]), end: expand(m[2]), id: m[3], k: m[4] === "k" });
      else await store.delete(b.key).catch(() => {});
    }
    return out;
  }
  // Plages occupées : celles envoyées par l'espace admin, les rendez-vous connus du serveur,
  // les calendriers lus en direct et les appels réservés sur le site (leurs fiches d'e-mails
  // call-… ne comptent pas ici : c'est la réservation, plus bas, qui bloque le créneau).
  async function busyFor(from, to, cfg, sec, { live = true, cacheMs = 0 } = {}) {
    const items = [];
    const b = await getJSON("n/busy");
    for (const it of (b && b.items) || []) if (Array.isArray(it) && it[0] < to + "T00:00" && it[1] > from + "T00:00") items.push(it);
    for (const [id, e] of await atIndex()) if (!id.startsWith("call-") && !e.f.includes("c") && e.start < to + "T00:00" && e.end > from + "T00:00") items.push([e.start, e.end, id]);
    let calOk = null, targetOk = false;
    const cd = sec.caldav;
    if (live && cd && ((cd.user && cd.pass && ((cd.calendars || []).length || cd.target)) || (cd.feeds || []).length)) {
      let r = null;
      if (cacheMs) {
        const c = await getJSON("n/calcache");
        if (c && c.from === from && c.to === to && c.at <= T() && T() - c.at < cacheMs && Array.isArray(c.items)) r = c;
      }
      if (!r) {
        r = await calBusy(cd, from, to);
        if (cacheMs) await store.setJSON("n/calcache", { at: T(), from, to, items: r.items.map((x) => [x[0], x[1], ""]), ok: r.ok, targetOk: r.targetOk }).catch(() => {});
      }
      items.push(...r.items);
      calOk = r.ok;
      targetOk = r.targetOk;
    }
    // Un appel déjà inscrit dans le calendrier y est lu (s'il en a été retiré, le créneau
    // se libère) ; sinon, ou si le calendrier n'a pas pu être lu, la réservation compte.
    for (const bk of await bookIndex()) if ((!bk.k || !targetOk) && bk.start < to + "T00:00" && bk.end > from + "T00:00") items.push([bk.start, bk.end, ""]);
    return { items, calOk };
  }
  // Prochains jours d'appel découverte avec au moins un créneau libre.
  const callStart = () => { const a = addDays(W().slice(0, 10), 1); return a < CALLS.open ? CALLS.open : a; };
  // Créneaux ponctuels encore réservables (kind vide : tous les types d'appel).
  const extraSlots = (kind) => {
    const min = addMinutes(W(), CALLS.extraCutoff);
    return (CALLS.extra || []).filter((x) => (!kind || !x.kind || x.kind === kind) && DT_RE.test(x.start) && CALLS.times.includes(x.start.slice(11)) && x.start > min);
  };
  // Période de calendrier à lire : la même pour tous les types d'appel (les heures occupées
  // gardées une minute servent à tous), créneaux ponctuels compris.
  function callRange() {
    const a = callStart();
    let from = a, to = addDays(a, CALLS.horizon + 1);
    for (const x of extraSlots("")) {
      const d = x.start.slice(0, 10);
      if (d < from) from = d;
      if (d >= to) to = addDays(d, 1);
    }
    return [from, to];
  }
  const allDay = ([bs, bf]) => bs.endsWith("T00:00") && bf.endsWith("T00:00") && bf.slice(0, 10) > bs.slice(0, 10);
  function callSlots(items, kind) {
    const free = (s, ponctuel) => {
      const f = addMinutes(s, CALLS.dur);
      return !items.some((it) => it[0] < f && it[1] > s && !(ponctuel && allDay(it)));
    };
    const days = new Map();
    let d = callStart();
    for (let i = 0; i < CALLS.horizon && days.size < CALLS.count; i++, d = addDays(d, 1)) {
      if (!CALLS.days.includes(dow(d)) || holidays(+d.slice(0, 4)).has(d)) continue;
      const t = CALLS.times.filter((x) => free(d + "T" + x, false));
      if (t.length) days.set(d, t);
    }
    for (const x of extraSlots(kind)) {
      if (!free(x.start, true)) continue;
      const day = x.start.slice(0, 10);
      days.set(day, CALLS.times.filter((t) => t === x.start.slice(11) || (days.get(day) || []).includes(t)));
    }
    return [...days.keys()].sort().slice(0, CALLS.count).map((day) => ({ d: day, t: days.get(day) }));
  }
  // Événement inscrit dans le calendrier pour un appel réservé sur le site (même présentation
  // que les rendez-vous envoyés par l'espace admin : « Nom – Prestation »).
  function callEvent(id, kind, start, end, v, privacy) {
    const what = CALL_KINDS[kind] + (v.visio ? " (visioconférence)" : "");
    const p = PRIVACY.includes(privacy) ? privacy : "full";
    const words = v.nom.split(/\s+/).filter(Boolean);
    let who = v.nom;
    if (p === "short") who = [words[0], ...words.slice(1).map((w) => w[0] + ".")].join(" ");
    const desc = p === "full"
      ? [what, v.visio ? "Lien de la visioconférence : " + v.visio : "", v.tel ? "Tél. " + v.tel : "", v.mail ? "E-mail " + v.mail : "", v.en ? "Demande faite en anglais" : "", "Réservé sur le site HOMEOMED"]
      : [what, v.visio ? "Lien de la visioconférence : " + v.visio : "", "Réservé sur le site HOMEOMED"];
    return {
      uid: id + "@homeomed-site", start, end, allDay: false,
      summary: p === "service" ? what : `${who} – ${what}`, location: v.visio || "Appel téléphonique", description: desc.filter(Boolean).join("\n"), alarm: 0,
    };
  }
  // Avant le rappel d'un appel réservé sur le site, son événement est relu dans le calendrier :
  // supprimé ou annulé par Paola → pas de rappel ("gone") ; déplacé → nouvelle heure ;
  // calendrier injoignable → le rappel part comme prévu (null).
  async function callCheck(job, sec) {
    const cd = sec.caldav;
    if (!cd || !cd.user || !cd.pass || job.calPending) return null;
    try {
      const g = await dav(cd, "GET", job.calHref);
      if (g.status === 404 || g.status === 410) return "gone";
      if (g.status !== 200) return null;
      const evs = parseICS(g.text);
      const ev = evs.find((e) => e.uid === job.id + "@homeomed-site") || evs[0];
      if (!ev) return null;
      if (ev.status === "CANCELLED") return "gone";
      if (!ev.allDay && DT_RE.test(ev.start) && DT_RE.test(ev.end) && ev.end > ev.start && (ev.start !== job.start || ev.end !== job.end)) return { start: ev.start, end: ev.end };
      return null;
    } catch (e) { await log("calendar", job.id, e); return null; }
  }
  // Rendez-vous annulés ou déplacés par Paola directement dans son calendrier (Mac, iPhone) :
  // relus à chaque passage de la tâche planifiée (toutes les 10 minutes), même quand l'espace
  // admin est fermé. La personne reçoit l'e-mail « nouvel horaire » ou « annulation », le site
  // libère ou bloque les bons créneaux et l'espace admin reprend le changement à son ouverture.
  // Seul un changement fait DANS le calendrier compte : l'heure vue la dernière fois y est
  // gardée (calSeen), pour ne pas confondre avec un déplacement fait dans l'espace admin et
  // pas encore envoyé au calendrier.
  async function calWatch(cfg, sec, idx, deadline) {
    const cd = sec.caldav;
    if (!cd || !cd.user || !cd.pass || !cd.target) return 0;
    const nowW = W();
    // Appels dont le lien avec l'événement avait été perdu (ancienne version : déplacement par la
    // personne non reporté dans le calendrier) : l'événement est retrouvé à son adresse d'origine.
    const ids = [...idx].filter(([id, e]) => !e.dup && (e.f.includes("k") || id.startsWith("call-")) && !e.f.includes("c") && e.start > nowW).map(([id]) => id);
    const jobs = (await Promise.all(ids.map((id) => getJSON("n/job/" + id))))
      .filter((j) => j && !CANCELLED.has(j.statut) && j.statut !== "termine" && j.statut !== "absent" && j.start > nowW)
      .filter((j) => {
        if (j.calHref) return true;
        if (!j.call || !j.calSeen) return false;
        j.calHref = cd.target.replace(/\/?$/, "/") + j.id + ".ics";
        j.calPending = true;
        return true;
      });
    if (!jobs.length) return 0;
    const to = addDays(jobs.reduce((m, j) => (j.end > m ? j.end : m), nowW).slice(0, 10), 2);
    const f = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const body = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${f(zonedToUtc(nowW.slice(0, 10) + "T00:00"))}" end="${f(zonedToUtc(to + "T00:00"))}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
    let r;
    try { r = await dav(cd, "REPORT", cd.target, { depth: 1, body }); } catch (e) { await log("calendar", "", e, true); return 0; }
    if (r.status !== 207) { await log("calendar", "", new Error("lecture du calendrier " + r.status), true); return 0; }
    const byUid = new Map();
    for (const part of r.text.split(/<(?:[A-Za-z0-9_-]+:)?response[\s>]/i).slice(1)) {
      const m = /<(?:[A-Za-z0-9_-]+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?calendar-data>/i.exec(part);
      if (!m) continue;
      for (const ev of parseICS(decodeXml(m[1]))) if (!ev.recurrenceId && ev.uid) byUid.set(ev.uid, ev);
    }
    const uidOf = (j) => j.id + (j.call ? "@homeomed-site" : "@homeomed-admin");
    const busy = await getJSON("n/busy");
    let gets = 0, changed = 0, busyDirty = false;
    for (const job of jobs) {
      if (T() > deadline) break;
      let ev = byUid.get(uidOf(job));
      if (!ev) {
        // Absent de la période lue : supprimé, ou déplacé plus loin. On vérifie l'événement lui-même.
        if (gets >= 20) continue;
        gets++;
        try {
          const g = await dav(cd, "GET", job.calHref);
          if (g.status === 404 || g.status === 410) ev = { gone: true };
          else if (g.status === 200) ev = parseICS(g.text).find((e) => e.uid === uidOf(job) && !e.recurrenceId) || null;
        } catch (e) { await log("calendar", job.id, e, true); }
        if (!ev) continue;
      }
      const seen = job.calSeen || (job.call ? { start: job.start, end: job.end } : null);
      const gone = ev.gone || ev.status === "CANCELLED";
      if (!gone && (ev.allDay || !DT_RE.test(ev.start) || !DT_RE.test(ev.end) || ev.end <= ev.start)) continue;
      if (!gone && ev.start === job.start && ev.end === job.end) {
        if (!job.calSeen || job.calSeen.start !== ev.start || job.calSeen.end !== ev.end || job.calPending) { job.calSeen = { start: ev.start, end: ev.end }; delete job.calPending; await saveJob(job, idx); }
        continue;
      }
      // Déplacement fait par la personne pas encore reporté : l'événement est toujours à l'ancienne
      // heure (celle vue la dernière fois). On le reporte maintenant.
      if (job.calPending && !gone && seen && ev.start === seen.start && ev.end === seen.end) {
        let mv = { ok: false, status: 0 };
        try { mv = await moveCalEvent(cd, job.calHref, job.start, job.end); } catch (e) { await log("calendar", job.id, e, true); }
        if (mv.ok) { job.calSeen = { start: job.start, end: job.end }; delete job.calPending; }
        else await log("calendar", job.id, new Error("déplacement non reporté (" + mv.status + ")"), true);
        await saveJob(job, idx);
        if (job.call && mv.ok) for (const bk of await bookIndex()) if (bk.id === job.id && !bk.k) { await store.delete(bk.key).catch(() => {}); await store.set(`n/book/${compact(job.start)}-${compact(job.end)}~${job.id}~k`, "1"); }
        continue;
      }
      // Pas encore vu à l'heure du rendez-vous, ou calendrier inchangé depuis : rien à faire.
      if (!seen || (!gone && ev.start === seen.start && ev.end === seen.end)) continue;
      delete job.calPending;
      const from = { start: job.start, end: job.end };
      const sent = job.sent || {};
      const told = !!(sent.confirm || sent.change || sent.resched);
      if (gone) {
        Object.assign(job, { statut: "annule", updated: T(), byCal: T() });
        job.q = told || sent.remind ? ["cancel"] : [];
        if (!job.call) await store.setJSON("n/chg/" + job.id, { id: job.id, from, to: from, cancel: true, mac: true, at: T() });
        for (const bk of job.call ? await bookIndex() : []) if (bk.id === job.id) await store.delete(bk.key).catch(() => {});
        if (busy && Array.isArray(busy.items)) { busy.items = busy.items.filter((x) => x[2] !== job.id); busyDirty = true; }
      } else {
        Object.assign(job, { start: ev.start, end: ev.end, rev: (job.rev || 0) + 1, updated: T(), byCal: T(), calSeen: { start: ev.start, end: ev.end } });
        delete sent.remind;
        delete sent["sms:remind"];
        if (told) job.q = [...new Set([...(job.q || []).filter((k) => k !== "confirm"), "change"])];
        if (!job.call) await store.setJSON("n/chg/" + job.id, { id: job.id, from, to: { start: ev.start, end: ev.end }, mac: true, at: T() });
        if (job.call) {
          for (const bk of await bookIndex()) if (bk.id === job.id) await store.delete(bk.key).catch(() => {});
          await store.set(`n/book/${compact(ev.start)}-${compact(ev.end)}~${job.id}~k`, "1");
        }
        if (busy && Array.isArray(busy.items)) { busy.items = busy.items.filter((x) => x[2] !== job.id); busy.items.push([ev.start, ev.end, job.id]); busyDirty = true; }
      }
      job.sent = sent;
      if ((job.q || []).length) await flush(job, cfg, sec, deadline);
      await saveJob(job, idx);
      changed++;
    }
    if (busyDirty) await store.setJSON("n/busy", busy).catch(() => {});
    if (changed) await store.delete("n/calcache").catch(() => {});
    return changed;
  }
  // Lieux où Paola travaille ce jour-là. Un lieu tenu certaines semaines du mois seulement
  // (Fribourg le 2e jeudi) prend la journée ces semaines-là et n'est pas proposé les autres.
  const nthOf = (d) => Math.floor((+d.slice(8, 10) - 1) / 7) + 1;
  function dayLieux(cfg, d) {
    const lj = cfg.lieuxJour[dow(d)] || [];
    const part = lj.filter((id) => (cfg.lieuxMois[id] || []).length);
    if (!part.length) return lj;
    const on = part.filter((id) => cfg.lieuxMois[id].includes(nthOf(d)));
    return on.length ? on : lj.filter((id) => !part.includes(id));
  }
  function slots(job, cfg, items) {
    const nowW = W();
    const dur = Math.max(5, minutesBetween(job.start, job.end));
    const pas = cfg.pas || 30;
    const earliest = addMinutes(nowW, (cfg.delaiH || 24) * 60);
    const lieu = (cfg.lieux || []).find((l) => l.id === job.lieu);
    const physical = !lieu || lieu.physique !== false;
    const out = [];
    for (let i = 0; i <= cfg.fenetre; i++) {
      const d = addDays(nowW.slice(0, 10), i);
      if (holidays(+d.slice(0, 4)).has(d)) continue;
      const wd = dow(d);
      const lj = dayLieux(cfg, d);
      if (physical && job.lieu && lj.length && !lj.includes(job.lieu)) continue;
      const mois = physical && job.lieu ? cfg.lieuxMois[job.lieu] || [] : [];
      if (mois.length && !mois.includes(nthOf(d))) continue;
      // Horaires propres au lieu, seulement un jour ouvert dans l'agenda.
      const hours = cfg.horaires[wd] && physical && job.lieu && cfg.lieuxHeures[job.lieu] ? cfg.lieuxHeures[job.lieu] : cfg.horaires[wd];
      const times = [];
      for (const [a, b] of parseHours(hours)) {
        for (let m = Math.ceil(a / pas) * pas; m + dur <= b; m += pas) {
          const s = d + "T" + hm(m), f = addMinutes(s, dur);
          if (s < earliest || s === job.start) continue;
          if (items.some(([bs, bf, id]) => id !== job.id && bs < f && bf > s)) continue;
          times.push(hm(m));
        }
      }
      if (times.length) out.push({ d, t: times });
    }
    return out;
  }
  function changeState(job, cfg) {
    if (!cfg.reschedOn || job.resched === false) return "disabled";
    if (CANCELLED.has(job.statut)) return "cancelled";
    if (job.statut === "termine" || job.statut === "absent") return "past";
    const nowW = W();
    if (job.start <= nowW) return "past";
    if (addMinutes(job.start, -(cfg.delaiH || 24) * 60) <= nowW) return "deadline";
    if ((job.changes || []).length >= cfg.maxChanges) return "limit";
    return "";
  }

  // Annulation en ligne : mêmes règles que le changement d'horaire, sauf le nombre de changements.
  function cancelState(job, cfg) {
    const s = changeState(job, cfg);
    return s === "limit" ? "" : s;
  }
  // Annulation par la personne (lien « Mon rendez-vous ») : l'événement est retiré du calendrier,
  // le créneau se libère, la personne reçoit l'e-mail d'annulation et le cabinet est prévenu.
  async function cancelByClient(job, cfg) {
    const st = cancelState(job, cfg);
    if (st) throw new NotifyError(409, st);
    const sec = await loadSecrets();
    let calOk = false;
    const cd = sec.caldav;
    if (cd && cd.user && cd.pass && job.calHref) {
      try { const r = await dav(cd, "DELETE", job.calHref); calOk = [200, 204, 404, 410].includes(r.status); if (!calOk) await log("calendar", job.id, new Error("suppression " + r.status)); }
      catch (e) { await log("calendar", job.id, e); }
    }
    const from = { start: job.start, end: job.end };
    Object.assign(job, { statut: "annule", updated: T(), byClient: T() });
    job.q = [];
    job.sent = { ...(job.sent || {}) };
    if (!job.call) await store.setJSON("n/chg/" + job.id, { id: job.id, from, to: from, cancel: true, client: true, at: T() });
    else for (const bk of await bookIndex()) if (bk.id === job.id) await store.delete(bk.key).catch(() => {});
    const bb = await getJSON("n/busy");
    if (bb && Array.isArray(bb.items) && bb.items.some((x) => x[2] === job.id)) { bb.items = bb.items.filter((x) => x[2] !== job.id); await store.setJSON("n/busy", bb); }
    await store.delete("n/calcache").catch(() => {});
    const out = { patient: false, praticienne: false };
    if (job.email && job.mail !== false && cfg.enabled.cancel) {
      try { await deliver("cancel", job, cfg, sec); job.sent.cancel = T(); out.patient = true; } catch (e) { await log("cancel", job.id, e); job.q.push("cancel"); }
    }
    try {
      await deliver("notifycancel", job, cfg, sec, { calendrier: calOk ? "Le rendez-vous a déjà été retiré de votre calendrier." : "Pensez à retirer le rendez-vous de votre calendrier." });
      out.praticienne = true;
    } catch (e) { await log("notify", job.id, e); }
    await saveJob(job, null);
    return { ok: true, appt: pubAppt(job), mail: out };
  }

  // ---------- Limite de requêtes publiques ----------
  async function rateLimit(ip, kind, max) {
    const key = `n/rl/${sha("hm:" + (ip || "?")).slice(0, 20)}`;
    const t = T();
    const r = (await getJSON(key)) || { first: t, g: 0, p: 0 };
    if (t - r.first > 10 * 60_000) { r.first = t; r.g = 0; r.p = 0; }
    r[kind] = (r[kind] || 0) + 1;
    await store.setJSON(key, r).catch(() => {});
    if (r[kind] > max) throw new NotifyError(429, "too_many");
  }

  const pubAppt = (job) => ({ prenom: job.prenom, start: job.start, end: job.end, service: job.service, lieuNom: job.lieuNom, lieuAdresse: job.lieuAdresse, visio: job.visio || "", statut: job.statut });
  const pubCabinet = (cfg) => { const c = cfg.cabinet || {}; return { nom: c.nom, praticienne: c.praticienne, tel: c.tel, email: c.email, site: c.site }; };
  async function jobByToken(t) {
    if (!TOKEN_RE.test(String(t || ""))) throw new NotifyError(404, "not_found");
    const map = await getJSON("n/tok/" + t);
    const job = map && (await getJSON("n/job/" + map.id));
    if (!job || job.token !== t) throw new NotifyError(404, "not_found");
    return job;
  }

  // « Mon rendez-vous » pour un appel découverte réservé sur le site : mêmes règles que les
  // rendez-vous du cabinet (délai, nombre de changements), mais les créneaux proposés sont
  // ceux des appels découverte. L'événement du calendrier et la réservation suivent.
  async function callRdv(job, cfg, state, action, body) {
    const sec = await loadSecrets();
    const [a, z] = callRange();
    if (action === "view") {
      let free = [], calOk = null;
      if (!state) {
        const b = await busyFor(a, z, null, sec, { cacheMs: 60_000 });
        free = callSlots(b.items, job.call);
        calOk = b.calOk;
      }
      return { ok: true, appt: pubAppt(job), state, slots: free, cabinet: pubCabinet(cfg), deadline: addMinutes(job.start, -(cfg.delaiH || 24) * 60), delaiH: cfg.delaiH, calOk };
    }
    if (state) throw new NotifyError(409, state);
    const start = String(body.start || "");
    if (!DT_RE.test(start)) throw new NotifyError(400, "bad_start");
    const b = await busyFor(a, z, null, sec);
    if (!callSlots(b.items, job.call).some((x) => x.d === start.slice(0, 10) && x.t.includes(start.slice(11)))) throw new NotifyError(409, "taken");
    const lockKey = "n/slot/" + start.replace(/[^0-9T]/g, "");
    const lock = await store.setJSON(lockKey, { id: job.id, at: T() }, { onlyIfNew: true });
    if (lock && lock.modified === false) {
      const cur = await getJSON(lockKey);
      if (cur && cur.id !== job.id && T() - cur.at < 10 * 60_000) throw new NotifyError(409, "taken");
      await store.setJSON(lockKey, { id: job.id, at: T() });
    }
    const end = addMinutes(start, CALLS.dur);
    const from = { start: job.start, end: job.end };
    let cal = { ok: false, status: 0 };
    if (sec.caldav && sec.caldav.user && job.calHref) {
      try { cal = await moveCalEvent(sec.caldav, job.calHref, start, end); } catch (e) { await log("calendar", job.id, e); }
    }
    // La réservation (qui bloque le créneau sur le site) passe au nouvel horaire.
    // Déplacement pas encore reporté dans le calendrier : le lien avec l'événement est gardé,
    // la tâche planifiée réessaie (calPending) et continue à surveiller les changements de Paola.
    if (job.calHref && !cal.ok) { job.calPending = true; await log("calendar", job.id, new Error("déplacement non reporté (" + cal.status + "), nouvel essai à la prochaine vérification")); }
    for (const bk of await bookIndex()) if (bk.id === job.id) await store.delete(bk.key).catch(() => {});
    await store.set(`n/book/${compact(start)}-${compact(end)}~${job.id}~${job.calHref ? "k" : "0"}`, "1");
    await store.delete("n/calcache").catch(() => {});
    Object.assign(job, { start, end, rev: (job.rev || 0) + 1, updated: T(), changes: [...(job.changes || []), { from: from.start, to: start, at: T() }] });
    if (cal.ok) { job.calSeen = { start, end }; delete job.calPending; }
    job.sent = { ...(job.sent || {}) };
    delete job.sent.remind;
    const ancien = `${fmtDate(from.start, { dow: true })} à ${timeOf(from.start)}`;
    job.q = [];
    const out = { patient: false, praticienne: false };
    if (job.email && job.mail !== false && cfg.enabled.resched) {
      try { await deliver("resched", job, cfg, sec); job.sent.resched = T(); out.patient = true; } catch (e) { await log("resched", job.id, e); job.q.push("resched"); }
    }
    try {
      await deliver("notify", job, cfg, sec, { ancien, calendrier: cal.ok ? "Le changement est déjà reporté dans votre calendrier." : "Pensez à déplacer l'appel dans votre calendrier." });
      out.praticienne = true;
    } catch (e) { await log("notify", job.id, e); }
    await saveJob(job, null);
    return { ok: true, appt: pubAppt(job), mail: out };
  }

  return {
    // ---------------- Espace admin (utilisateur connecté) ----------------
    async admin(path, body, user) {
      const t0 = T();
      if (path === "notify/sync") {
        const cfg = body.config ? cleanConfig(body.config) : await loadConfig();
        if (body.config) await store.setJSON("n/config", cfg);
        if (body.busy && Array.isArray(body.busy.items)) {
          const items = body.busy.items.filter((x) => Array.isArray(x) && DT_RE.test(x[0]) && DT_RE.test(x[1]) && x[1] > x[0]).slice(0, 4000)
            .map((x) => [x[0], x[1], typeof x[2] === "string" && ID_RE.test(x[2]) ? x[2] : ""]);
          await store.setJSON("n/busy", { at: t0, by: user.id, items });
        }
        const sec = await loadSecrets();
        const idx = await atIndex();
        const incoming = (Array.isArray(body.jobs) ? body.jobs : []).slice(0, 1500).map(cleanJob).filter(Boolean);
        for (const j of incoming) j.h = hashJob(j);
        const seen = new Set(incoming.map((j) => j.id));
        // Seules les fiches qui ont changé depuis le dernier envoi sont relues.
        const todo = incoming.filter((j) => { const e = idx.get(j.id); return !e || e.dup || e.h !== j.h; });
        const deadline = t0 + 6500;
        const report = { saved: 0, sent: 0, removed: 0, errors: [], partial: false };
        const one = async (j) => {
          const prev = await getJSON("n/job/" + j.id);
          const chg = prev ? await getJSON("n/chg/" + j.id) : null;
          const job = prev ? { ...prev } : { id: j.id, token: randomBytes(24).toString("base64url"), sent: {}, created: t0, q: [] };
          const keepTime = chg && j.start === chg.from.start && j.end === chg.from.end;
          // Annulé dans le calendrier, pas encore repris par l'espace admin : reste annulé.
          if (chg && chg.cancel && prev && CANCELLED.has(prev.statut) && !CANCELLED.has(j.statut)) j.statut = prev.statut;
          const timeChanged = prev && !keepTime && (prev.start !== j.start || prev.end !== j.end || prev.lieu !== j.lieu);
          const nowCancelled = CANCELLED.has(j.statut) && (!prev || !CANCELLED.has(prev.statut));
          const same = prev && !timeChanged && !nowCancelled && ["email", "prenom", "nom", "service", "lieuNom", "lieuAdresse", "statut", "calHref", "mail", "resched", "tel", "sms"].every((k) => prev[k] === j[k]);
          job.h = j.h;
          if (same && !(prev.q || []).length) { await saveJob(job, idx); return; }
          Object.assign(job, { email: j.email, prenom: j.prenom, nom: j.nom, service: j.service, lieuNom: j.lieuNom, lieuAdresse: j.lieuAdresse, statut: j.statut, calHref: j.calHref, mail: j.mail, resched: j.resched, tel: j.tel, sms: j.sms, updated: t0 });
          if (!keepTime) Object.assign(job, { start: j.start, end: j.end, lieu: j.lieu });
          const sent = job.sent || {};
          if (!prev && j.confirm && !CANCELLED.has(j.statut)) job.q = [...new Set([...(job.q || []), "confirm"])];
          if (!prev && j.confirmSms && !CANCELLED.has(j.statut)) job.q = [...new Set([...(job.q || []), "sms:confirm"])];
          if (timeChanged) {
            job.rev = (job.rev || 0) + 1;
            delete sent.remind;
            delete sent["sms:remind"];
            if (sent.confirm || sent.change || sent.resched) job.q = [...new Set([...(job.q || []).filter((k) => k !== "confirm"), "change"])];
          }
          if (nowCancelled && (sent.confirm || sent.change || sent.resched || sent.remind)) job.q = [...new Set([...(job.q || []).filter((k) => k !== "confirm" && k !== "change" && !k.startsWith("sms:")), "cancel"])];
          else if (nowCancelled) job.q = (job.q || []).filter((k) => !k.startsWith("sms:"));
          if (nowCancelled && !(sent.confirm || sent.change || sent.resched || sent.remind)) job.q = [];
          job.sent = sent;
          if (!prev) await store.setJSON("n/tok/" + job.token, { id: job.id });
          if ((job.q || []).length && T() < deadline) {
            const before = Object.keys(job.sent).length;
            await flush(job, cfg, sec, deadline);
            report.sent += Math.max(0, Object.keys(job.sent).length - before);
            if (job.err) report.errors.push(job.err);
          }
          await saveJob(job, idx);
          report.saved++;
        };
        for (let i = 0; i < todo.length; i += 6) {
          if (T() > t0 + 7000) { report.partial = true; break; }
          await Promise.all(todo.slice(i, i + 6).map(one));
        }
        // Rendez-vous supprimés : la liste envoyée est complète à partir de la date indiquée
        // (les appels réservés sur le site n'y sont jamais : on n'y touche pas).
        if (body.full && !report.partial && D_RE.test(String(body.from || ""))) {
          for (const [id, e] of [...idx]) {
            if (seen.has(id) || id.startsWith("call-") || e.start < body.from + "T00:00") continue;
            const job = await getJSON("n/job/" + id);
            if (job && (job.updated || job.created || 0) > t0 - 120_000) continue;
            await dropJob(id, job && job.token, e.keys);
            idx.delete(id);
            report.removed++;
          }
        }
        return { ok: true, ...report };
      }
      if (path === "notify/status") {
        const cfg = await loadConfig();
        const sec = await loadSecrets();
        const idx = await atIndex();
        const { blobs: logs } = await store.list({ prefix: "n/log/" });
        const recent = (await Promise.all(logs.slice(-8).map((x) => getJSON(x.key)))).filter(Boolean).reverse();
        const st = await getJSON("n/state");
        const busy = await getJSON("n/busy");
        return {
          smtp: sec.smtp ? { host: sec.smtp.host, port: sec.smtp.port, user: sec.smtp.user, from: sec.smtp.from || sec.smtp.user } : null,
          sms: sec.sms ? { user: sec.sms.user.slice(0, 4) + "…" } : null, smsMonth: ((await getJSON("n/smsn/" + W().slice(0, 7))) || {}).n || 0,
          caldav: sec.caldav ? { user: sec.caldav.user, calendars: (sec.caldav.calendars || []).length, feeds: (sec.caldav.feeds || []).length, target: !!sec.caldav.target } : null,
          calls: (await bookIndex()).filter((b) => b.start > W()).length,
          jobs: idx.size, upcoming: [...idx.values()].filter((e) => e.start > W() && !e.f.includes("x")).length, lastCron: (st && st.at) || 0, busyAt: (busy && busy.at) || 0, errors: recent, configured: !!(cfg.cabinet && cfg.cabinet.nom),
        };
      }
      if (path === "notify/secrets") {
        if (user.role !== "owner") throw new NotifyError(403, "forbidden");
        const sec = await loadSecrets();
        if (body.smtp === null) delete sec.smtp;
        else if (body.smtp) {
          const s = body.smtp;
          const host = line(s.host, 200).toLowerCase();
          if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) && !(allowLocal && host === "127.0.0.1")) throw new NotifyError(400, "bad_host");
          const port = [25, 465, 587, 2525].includes(+s.port) ? +s.port : 587;
          const prev = sec.smtp || {};
          sec.smtp = { host, port, user: line(s.user, 200), pass: s.pass ? str(s.pass, 300) : prev.pass || "", from: email(s.from) || email(s.user) };
          if (!sec.smtp.user || !sec.smtp.pass) throw new NotifyError(400, "missing");
        }
        if (body.sms === null) delete sec.sms;
        else if (body.sms) {
          const prev = sec.sms || {};
          // Champ laissé vide = inchangé (le formulaire ne réaffiche jamais les identifiants).
          const cred = { user: line(body.sms.user, 100) || prev.user || "", pass: body.sms.pass ? str(body.sms.pass, 200) : prev.pass || "" };
          if (!cred.user || !cred.pass) throw new NotifyError(400, "missing");
          // Vérifié auprès du service avant d'être gardé.
          if (smsApi) {
            try { await smsApi.credits(cred, { timeout: Math.max(timeout, 8000) }); }
            catch (e) { throw new NotifyError(400, "sms_refused", String(e && e.message || e).slice(0, 200)); }
          }
          sec.sms = cred;
        }
        if (body.caldav !== undefined) await store.delete("n/calcache").catch(() => {});
        if (body.caldav === null) delete sec.caldav;
        else if (body.caldav) {
          const c = body.caldav;
          const urls = (Array.isArray(c.calendars) ? c.calendars : []).map((u) => { try { return checkHttps(u, allowLocal).toString(); } catch { return null; } }).filter(Boolean).slice(0, 10);
          let target = ""; try { target = checkHttps(c.target, allowLocal).toString(); } catch { /* aucun */ }
          const feeds = (Array.isArray(c.feeds) ? c.feeds : []).map((u) => { try { return checkHttps(String(u).replace(/^webcal:/i, "https:"), allowLocal).toString(); } catch { return null; } }).filter(Boolean).slice(0, 10);
          sec.caldav = { user: line(c.user, 200), pass: str(c.pass, 300), calendars: urls, target, feeds, privacy: PRIVACY.includes(c.privacy) ? c.privacy : "full" };
          if (!sec.caldav.user || !sec.caldav.pass) throw new NotifyError(400, "missing");
        }
        await store.setJSON("n/secrets", sec);
        return { ok: true };
      }
      if (path === "notify/test" && body.channel === "sms") {
        if (user.role !== "owner") throw new NotifyError(403, "forbidden");
        const cfg = body.config ? cleanConfig(body.config) : await loadConfig();
        const sec = await loadSecrets();
        const tel = mobileE164(body.to);
        if (!tel) throw new NotifyError(400, "bad_phone");
        const start = addDays(W().slice(0, 10), 1) + "T14:00";
        const demo = { id: "appt-demo", token: "", tel, sms: true, prenom: "Exemple", nom: "", start, end: addMinutes(start, 60), service: "", lieuNom: (cfg.lieux[0] || {}).nom || "", lieuAdresse: (cfg.lieux[0] || {}).adresse || "" };
        try { await deliverSms(body.kind === "remind" ? "remind" : "confirm", demo, cfg, sec); }
        catch (e) { throw new NotifyError(502, "send_failed", String(e && e.message || e).slice(0, 300)); }
        return { ok: true };
      }
      if (path === "notify/smscredits") {
        const sec = await loadSecrets();
        if (!sec.sms || !smsApi) return { credits: null };
        try { return await smsApi.credits(sec.sms, { timeout: Math.max(timeout, 8000) }); }
        catch (e) { return { credits: null, error: String(e && e.message || e).slice(0, 200) }; }
      }
      if (path === "notify/test") {
        if (user.role !== "owner") throw new NotifyError(403, "forbidden");
        const cfg = await loadConfig();
        const sec = await loadSecrets();
        const to = email(body.to);
        if (!to) throw new NotifyError(400, "bad_email");
        const start = addDays(W().slice(0, 10), 3) + "T14:00";
        const demo = { id: "appt-demo", token: "", email: to, prenom: "Exemple", nom: "", start, end: addMinutes(start, 60), service: "Consultation", lieuNom: (cfg.lieux[0] || {}).nom || "", lieuAdresse: (cfg.lieux[0] || {}).adresse || "" };
        try { await deliver(body.kind && KINDS.includes(body.kind) && body.kind !== "notify" ? body.kind : "confirm", { ...demo }, { ...cfg, enabled: { ...cfg.enabled } }, sec); }
        catch (e) { throw new NotifyError(502, "send_failed", String(e && e.message || e).slice(0, 300)); }
        return { ok: true };
      }
      if (path === "notify/changes") {
        const { blobs } = await store.list({ prefix: "n/chg/" });
        return { changes: (await Promise.all(blobs.map((b) => getJSON(b.key)))).filter(Boolean) };
      }
      if (path === "notify/ack") {
        for (const id of (Array.isArray(body.ids) ? body.ids : []).slice(0, 200)) if (ID_RE.test(String(id))) await store.delete("n/chg/" + id).catch(() => {});
        return { ok: true };
      }
      if (path === "notify/preview" && body.channel === "sms") {
        const cfg = body.config ? cleanConfig(body.config) : await loadConfig();
        const kind = SMS_KINDS.includes(body.kind) ? body.kind : "confirm";
        const start = addDays(W().slice(0, 10), kind === "remind" ? 1 : 3) + "T14:30";
        const job = { id: "appt-demo", token: "EXEMPLE", prenom: "Marie", nom: "Exemple", start, end: addMinutes(start, 60), service: "", lieuNom: (cfg.lieux[0] || {}).nom || "Cabinet", lieuAdresse: (cfg.lieux[0] || {}).adresse || "" };
        return { ...composeSms(kind, job, cfg), raw: DEFAULT_SMS[kind], from: cfg.smsFrom };
      }
      if (path === "notify/preview") {
        const cfg = body.config ? cleanConfig(body.config) : await loadConfig();
        const start = addDays(W().slice(0, 10), 3) + "T14:00";
        const kind = KINDS.includes(body.kind) ? body.kind : "confirm";
        const job = { id: "appt-demo", token: "EXEMPLE", prenom: "Marie", nom: "Exemple", start, end: addMinutes(start, 60), service: "Homéopathie – consultation de suivi", lieuNom: (cfg.lieux[0] || {}).nom || "Cabinet", lieuAdresse: (cfg.lieux[0] || {}).adresse || "" };
        const raw = { ...DEFAULT_TEMPLATES[kind], ...((cfg.templates || {})[kind] || {}) };
        return { ...compose(kind, job, cfg, { ancien: fmtDate(addDays(start, -1), { dow: true }) + " à 10:00", calendrier: "Le rendez-vous a déjà été déplacé dans votre calendrier." }), raw };
      }
      throw new NotifyError(404, "not_found");
    },

    // ---------------- Page publique « Mon rendez-vous » ----------------
    async publicRdv(body, ip) {
      const action = body.action === "change" || body.action === "cancel" ? body.action : "view";
      await rateLimit(ip, action === "view" ? "g" : "p", action === "view" ? 80 : 12);
      const job = await jobByToken(body.t);
      const cfg = await loadConfig();
      if (action === "cancel") return cancelByClient(job, cfg);
      const state = changeState(job, cfg);
      const canCancel = !cancelState(job, cfg);
      if (job.call) return { ...(await callRdv(job, cfg, state, action, body)), ...(action === "view" ? { canCancel } : {}) };
      if (action === "view") {
        let free = [], calOk = null;
        if (!state) {
          const nowD = W().slice(0, 10);
          const b = await busyFor(nowD, addDays(nowD, cfg.fenetre + 1), cfg, await loadSecrets());
          free = slots(job, cfg, b.items);
          calOk = b.calOk;
        }
        return { ok: true, appt: pubAppt(job), state, canCancel, slots: free, cabinet: pubCabinet(cfg), deadline: addMinutes(job.start, -(cfg.delaiH || 24) * 60), delaiH: cfg.delaiH, calOk };
      }
      // Changement d'horaire
      if (state) throw new NotifyError(409, state);
      const start = String(body.start || "");
      if (!DT_RE.test(start)) throw new NotifyError(400, "bad_start");
      const dur = minutesBetween(job.start, job.end);
      const end = addMinutes(start, dur);
      const sec = await loadSecrets();
      const nowD = W().slice(0, 10);
      const b = await busyFor(nowD, addDays(nowD, cfg.fenetre + 1), cfg, sec);
      const free = slots(job, cfg, b.items);
      if (!free.some((x) => x.d === start.slice(0, 10) && x.t.includes(start.slice(11)))) throw new NotifyError(409, "taken");
      // Verrou : deux patients ne peuvent pas prendre le même créneau en même temps.
      const lockKey = "n/slot/" + start.replace(/[^0-9T]/g, "");
      const lock = await store.setJSON(lockKey, { id: job.id, at: T() }, { onlyIfNew: true });
      if (lock && lock.modified === false) {
        const cur = await getJSON(lockKey);
        if (cur && cur.id !== job.id && T() - cur.at < 10 * 60_000) throw new NotifyError(409, "taken");
        await store.setJSON(lockKey, { id: job.id, at: T() });
      }
      const from = { start: job.start, end: job.end };
      let cal = { ok: false, status: 0 };
      if (sec.caldav && sec.caldav.user && job.calHref) {
        try { cal = await moveCalEvent(sec.caldav, job.calHref, start, end); } catch (e) { await log("calendar", job.id, e); }
      }
      Object.assign(job, { start, end, rev: (job.rev || 0) + 1, updated: T(), changes: [...(job.changes || []), { from: from.start, to: start, at: T() }] });
      job.sent = { ...(job.sent || {}) };
      delete job.sent.remind;
      delete job.sent["sms:remind"];
      await store.setJSON("n/chg/" + job.id, { id: job.id, from, to: { start, end }, at: T(), cal: cal.ok ? { etag: cal.etag || "" } : null });
      // Mise à jour de la liste des plages occupées.
      const bb = await getJSON("n/busy");
      if (bb && Array.isArray(bb.items)) { bb.items = bb.items.filter((x) => x[2] !== job.id); bb.items.push([start, end, job.id]); await store.setJSON("n/busy", bb); }
      const ancien = `${fmtDate(from.start, { dow: true })} à ${timeOf(from.start)}`;
      job.q = [];
      const out = { patient: false, praticienne: false };
      if (job.email && job.mail !== false && cfg.enabled.resched) {
        try { await deliver("resched", job, cfg, sec); job.sent.resched = T(); out.patient = true; } catch (e) { await log("resched", job.id, e); job.q.push("resched"); }
      }
      try {
        await deliver("notify", job, cfg, sec, { ancien, calendrier: cal.ok ? "Le changement est déjà reporté dans votre calendrier." : "Le changement sera reporté dans l'agenda à la prochaine ouverture de l'espace admin." });
        out.praticienne = true;
      } catch (e) { await log("notify", job.id, e); }
      await saveJob(job, null);
      return { ok: true, appt: pubAppt(job), mail: out };
    },

    // ---------------- Appels découverte réservés sur le site ----------------
    // « view » : prochains créneaux libres. « book » : réserve le créneau et l'inscrit aussitôt
    // dans le calendrier des rendez-vous (Mac, iPhone et tout agenda qui lit ce calendrier).
    // Avec une adresse e-mail et les e-mails automatiques activés (mêmes réglages que pour les
    // rendez-vous de l'espace admin) : confirmation tout de suite et rappel 24 h avant, grâce à
    // une fiche call-… (voir en haut). Sinon le serveur ne garde que l'horaire, sans nom ni
    // coordonnées. Jamais de SMS pour ces appels.
    async publicCalls(body, ip) {
      const t0 = T();
      const kind = Object.prototype.hasOwnProperty.call(CALL_KINDS, body.kind) ? body.kind : "";
      if (!kind) throw new NotifyError(400, "bad_kind");
      const sec = await loadSecrets();
      if (body.action !== "book") {
        await rateLimit(ip, "cv", 60);
        const [a, z] = callRange();
        const b = await busyFor(a, z, null, sec, { cacheMs: 60_000 });
        return { ok: true, days: callSlots(b.items, kind), dur: CALLS.dur, calOk: b.calOk };
      }
      await rateLimit(ip, "cb", 8);
      // Champ piège rempli : c'est un robot. Réponse normale, rien n'est réservé.
      if (body.hp) return { ok: true, start: "", end: "", cal: false };
      const start = String(body.start || "");
      if (!DT_RE.test(start)) throw new NotifyError(400, "bad_start");
      const tel = line(body.tel, 40);
      const v = { nom: line(body.nom, 100), tel: /^\+?[\d\s().\/-]{6,24}$/.test(tel) ? tel : "", mail: email(body.email), en: body.langue === "EN" };
      // Appel en visioconférence : une salle Jitsi Meet propre à ce rendez-vous (nom impossible à deviner).
      v.visio = body.mode === "visio" ? VISIO_BASE + "HOMEOMED-" + randomBytes(10).toString("hex") : "";
      if (v.nom.length < 2 || (!v.tel && !v.mail)) throw new NotifyError(400, "missing");
      // Plafond quotidien : un robot ne peut pas remplir tout l'agenda.
      const dayKey = "n/bookn/" + W().slice(0, 10);
      const cnt = (await getJSON(dayKey)) || { n: 0 };
      if ((cnt.n || 0) >= CALLS.perDay) throw new NotifyError(429, "too_many");
      const [a, z] = callRange();
      const b = await busyFor(a, z, null, sec);
      if (!callSlots(b.items, kind).some((x) => x.d === start.slice(0, 10) && x.t.includes(start.slice(11)))) throw new NotifyError(409, "taken");
      const id = "call-" + randomBytes(12).toString("base64url");
      // Verrou : deux personnes ne peuvent pas prendre le même créneau en même temps.
      const lockKey = "n/slot/" + start.replace(/[^0-9T]/g, "");
      const lock = await store.setJSON(lockKey, { id, at: T() }, { onlyIfNew: true });
      if (lock && lock.modified === false) {
        const cur = await getJSON(lockKey);
        if (cur && cur.id !== id && T() - cur.at < 10 * 60_000) throw new NotifyError(409, "taken");
        await store.setJSON(lockKey, { id, at: T() });
      }
      await store.setJSON(dayKey, { n: (cnt.n || 0) + 1, at: T() }).catch(() => {});
      const end = addMinutes(start, CALLS.dur);
      let cal = false, href = "";
      const cd = sec.caldav;
      if (cd && cd.user && cd.pass && cd.target) {
        href = cd.target.replace(/\/?$/, "/") + id + ".ics";
        try {
          const r = await dav(cd, "PUT", href, { body: buildICS(callEvent(id, kind, start, end, v, cd.privacy)), headers: { "content-type": "text/calendar; charset=utf-8", "if-none-match": "*" } });
          cal = r.status >= 200 && r.status < 300;
          if (!cal) await log("calendar", id, new Error("écriture " + r.status));
        } catch (e) { await log("calendar", id, e); }
      }
      await store.set(`n/book/${compact(start)}-${compact(end)}~${id}~${cal ? "k" : "0"}`, "1");
      await store.delete("n/calcache").catch(() => {});
      // E-mails automatiques. La fiche est enregistrée avant l'envoi : si l'envoi échoue ou
      // n'a pas le temps de partir, la tâche planifiée le refait dans les 10 minutes.
      let mail = false;
      const cfg = await loadConfig();
      if (v.mail && NAME_RE.test(v.nom) && (cfg.enabled.confirm || cfg.enabled.remind)) {
        const job = {
          id, token: randomBytes(24).toString("base64url"), call: kind, email: v.mail, prenom: v.nom, nom: "", service: CALL_KINDS[kind], lieu: "", lieuNom: v.visio ? "Visioconférence" : "Appel téléphonique", lieuAdresse: "", visio: v.visio,
          start, end, statut: "prevu", calHref: cal ? href : "", calSeen: cal ? { start, end } : null, mail: true, resched: true, tel: "", sms: false, sent: {}, created: T(), q: cfg.enabled.confirm ? ["confirm"] : [],
        };
        const idx = new Map();
        await saveJob(job, idx);
        // Lien « Mon rendez-vous » de l'e-mail : la personne peut choisir un autre créneau d'appel.
        await store.setJSON("n/tok/" + job.token, { id });
        if (job.q.length && T() < t0 + 5000) {
          await flush(job, cfg, sec, t0 + 6500);
          await saveJob(job, idx);
        }
        mail = !!job.sent.confirm;
      }
      return { ok: true, start, end, cal, mail, visio: v.visio };
    },

    // ---------------- Tâche planifiée (toutes les 10 minutes) ----------------
    async cron() {
      const t0 = T();
      const deadline = t0 + 20_000;
      const cfg = await loadConfig();
      const sec = await loadSecrets();
      const nowW = W();
      const idx = await atIndex();
      const { blobs: jobBlobs } = await store.list({ prefix: "n/job/" });
      const ids = new Set(jobBlobs.map((x) => x.key.slice(6)));
      const purgeBefore = addDays(nowW.slice(0, 10), -2) + "T00:00";
      const remindUntil = addMinutes(nowW, 25 * 60);
      // Clés d'index sans fiche : on les retire.
      for (const [id, e] of [...idx]) if (!ids.has(id)) { for (const k of e.keys) await store.delete(k).catch(() => {}); idx.delete(id); }
      // Une seule fois : les fiches déjà reliées au calendrier reçoivent la marque « k ».
      const st0 = await getJSON("n/state");
      let kf = !!(st0 && st0.kf);
      if (!kf) {
        for (const [id, e] of [...idx]) {
          if (T() > t0 + 8000) break;
          if (e.f.includes("k")) continue;
          const job = await getJSON("n/job/" + id);
          if (job && job.calHref) await saveJob(job, idx);
        }
        kf = T() <= t0 + 8000;
      }
      // Une seule fois : appels de test réservés avant CALLS.resetBefore retirés sans e-mail.
      let rb = (st0 && st0.rb) || "";
      if (CALLS.resetBefore && rb !== CALLS.resetBefore) {
        const lim = Date.parse(CALLS.resetBefore);
        const cd = sec.caldav;
        let done = true;
        for (const bk of await bookIndex()) {
          if (T() > t0 + 10_000) { done = false; break; }
          const job = await getJSON("n/job/" + bk.id);
          if (job && !(job.created < lim)) continue;
          const href = (job && job.calHref) || (bk.k && cd && cd.target ? cd.target.replace(/\/?$/, "/") + bk.id + ".ics" : "");
          if (href && cd && cd.user && cd.pass) {
            try { const r = await dav(cd, "DELETE", href); if (![200, 204, 404, 410].includes(r.status)) { await log("calendar", bk.id, new Error("suppression " + r.status)); done = false; continue; } }
            catch (e) { await log("calendar", bk.id, e); done = false; continue; }
          }
          if (job) { await dropJob(bk.id, job.token, (idx.get(bk.id) || {}).keys || []); idx.delete(bk.id); ids.delete(bk.id); }
          await store.delete(bk.key).catch(() => {});
        }
        for (const [id, e] of [...idx]) {
          if (!id.startsWith("call-") || !done) continue;
          const job = await getJSON("n/job/" + id);
          if (job && job.created < lim) { await dropJob(id, job.token, e.keys); idx.delete(id); ids.delete(id); }
        }
        await store.delete("n/calcache").catch(() => {});
        if (done) rb = CALLS.resetBefore;
      }
      // Changements faits directement dans le calendrier (déplacement, suppression).
      let moved = 0;
      try { moved = await calWatch(cfg, sec, idx, t0 + 12_000); } catch (e) { await log("calendar", "", e, true); }
      // Fiches à relire : sans index (écriture interrompue), à effacer, e-mail en attente, rappel à envoyer.
      const work = [...ids].filter((id) => {
        const e = idx.get(id);
        if (!e || e.dup || e.end < purgeBefore || e.f.includes("q")) return true;
        return !e.f.includes("r") && !e.f.includes("x") && e.start > nowW && e.start <= remindUntil;
      });
      let sent = 0, purged = 0;
      for (const id of work) {
        if (T() > deadline) break;
        const job = await getJSON("n/job/" + id);
        if (!job) continue;
        if (job.end < purgeBefore) {
          await dropJob(id, job.token, (idx.get(id) || {}).keys || []);
          idx.delete(id);
          purged++;
          continue;
        }
        // Appel réservé sur le site : relu dans le calendrier juste avant le rappel.
        if (job.call && job.calHref && remindDue(job, cfg)) {
          const c = await callCheck(job, sec);
          if (c === "gone") Object.assign(job, { statut: "annule", updated: T() });
          else if (c) Object.assign(job, { start: c.start, end: c.end, rev: (job.rev || 0) + 1, updated: T() });
        }
        if (remindDue(job, cfg)) job.q = [...new Set([...(job.q || []), "remind"])];
        if (smsRemindDue(job, cfg)) job.q = [...new Set([...(job.q || []), "sms:remind"])];
        if ((job.q || []).length) {
          const before = Object.keys(job.sent || {}).length;
          await flush(job, cfg, sec, deadline);
          sent += Math.max(0, Object.keys(job.sent || {}).length - before);
        }
        await saveJob(job, idx);
      }
      // Appels réservés sur le site : effacés 2 jours après.
      for (const bk of await bookIndex()) if (bk.end < purgeBefore) await store.delete(bk.key).catch(() => {});
      // Ménage : verrous, limites, journal.
      for (const [prefix, age] of [["n/slot/", 2 * 86400_000], ["n/rl/", 86400_000], ["n/log/", 30 * 86400_000], ["n/chg/", 45 * 86400_000], ["n/bookn/", 3 * 86400_000]]) {
        if (T() > deadline) break;
        const { blobs: list } = await store.list({ prefix });
        for (const x of list.slice(0, 200)) {
          if (prefix === "n/log/") { if (+x.key.slice(6, 19) < t0 - age) await store.delete(x.key).catch(() => {}); continue; }
          const v = await getJSON(x.key);
          const at = v && (v.at || v.first || 0);
          if (!at || at < t0 - age) await store.delete(x.key).catch(() => {});
        }
      }
      await store.setJSON("n/state", { at: t0, sent, purged, moved, kf, rb });
      return { sent, purged, moved };
    },
  };
}
