// Client CalDAV (iCloud ou autre serveur) passant par le relais sécurisé du serveur admin.
import { api } from "../api.js";

const DAV = "DAV:", CAL = "urn:ietf:params:xml:ns:caldav", APPLE = "http://apple.com/ns/ical/", CS = "http://calendarserver.org/ns/";

export class CalError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

const b64utf8 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
const first = (el, ns, name) => (el ? el.getElementsByTagNameNS(ns, name)[0] || null : null);
const text = (el) => (el ? el.textContent.trim() : "");

const PROPFIND_PRINCIPAL = `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>`;
const PROPFIND_HOME = `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/><d:displayname/></d:prop></d:propfind>`;
const PROPFIND_CALS = `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/" xmlns:cs="http://calendarserver.org/ns/"><d:prop><d:resourcetype/><d:displayname/><a:calendar-color/><c:supported-calendar-component-set/><d:current-user-privilege-set/><cs:getctag/></d:prop></d:propfind>`;

export class CalDAV {
  constructor({ server, user, pass }) {
    this.server = String(server || "https://caldav.icloud.com").replace(/\/+$/, "");
    this.auth = "Basic " + b64utf8(`${user || ""}:${pass || ""}`);
  }

  async req(method, url, { depth, body, headers = {}, type } = {}) {
    let target = url;
    for (let hop = 0; hop < 5; hop++) {
      const h = { Authorization: this.auth, ...headers };
      if (depth != null) h.Depth = String(depth);
      if (body) h["Content-Type"] = type || "application/xml; charset=utf-8";
      const r = await api.relay({ url: target, method, headers: h, body });
      if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) { target = new URL(r.headers.location, target).toString(); continue; }
      if (r.status === 401) throw new CalError("auth", 401);
      return { ...r, url: target };
    }
    throw new CalError("redirects");
  }

  async discover() {
    let r = await this.req("PROPFIND", this.server + "/", { depth: 0, body: PROPFIND_PRINCIPAL });
    if (r.status === 404 || r.status === 405) r = await this.req("PROPFIND", this.server + "/.well-known/caldav", { depth: 0, body: PROPFIND_PRINCIPAL });
    if (r.status !== 207) throw new CalError("discovery", r.status);
    const pHref = text(first(first(xml(r.body), DAV, "current-user-principal"), DAV, "href"));
    if (!pHref) throw new CalError("discovery");
    const principal = new URL(pHref, r.url).toString();
    r = await this.req("PROPFIND", principal, { depth: 0, body: PROPFIND_HOME });
    if (r.status !== 207) throw new CalError("discovery", r.status);
    const hHref = text(first(first(xml(r.body), CAL, "calendar-home-set"), DAV, "href"));
    if (!hHref) throw new CalError("discovery");
    const home = new URL(hHref, r.url).toString();
    const calendars = await this.listCalendars(home);
    return { principal, home, calendars };
  }

  async listCalendars(home) {
    const r = await this.req("PROPFIND", home, { depth: 1, body: PROPFIND_CALS });
    if (r.status !== 207) throw new CalError("calendars", r.status);
    const out = [];
    for (const resp of xml(r.body).getElementsByTagNameNS(DAV, "response")) {
      const href = text(first(resp, DAV, "href"));
      const rt = first(resp, DAV, "resourcetype");
      if (!rt || !first(rt, CAL, "calendar")) continue;
      const comps = [...resp.getElementsByTagNameNS(CAL, "comp")].map((c) => c.getAttribute("name"));
      if (comps.length && !comps.includes("VEVENT")) continue;
      const privs = [...resp.getElementsByTagNameNS(DAV, "privilege")].map((p) => (p.firstElementChild ? p.firstElementChild.localName : ""));
      const readOnly = privs.length ? !privs.some((p) => ["write", "write-content", "all", "bind"].includes(p)) : false;
      let color = text(first(resp, APPLE, "calendar-color"));
      if (/^#[0-9a-f]{8}$/i.test(color)) color = color.slice(0, 7);
      out.push({ url: new URL(href, r.url).toString(), name: text(first(resp, DAV, "displayname")) || href.split("/").filter(Boolean).pop(), color: color || "#8a9096", readOnly });
    }
    return out;
  }

  async put(url, ics, etag) {
    const headers = etag ? { "If-Match": etag } : { "If-None-Match": "*" };
    return this.req("PUT", url, { body: ics, type: "text/calendar; charset=utf-8", headers });
  }
  async putForce(url, ics) { return this.req("PUT", url, { body: ics, type: "text/calendar; charset=utf-8" }); }
  async del(url, etag) { return this.req("DELETE", url, { headers: etag ? { "If-Match": etag } : {} }); }
  async get(url) { return this.req("GET", url); }

  // Événements d'un calendrier entre deux instants UTC (ms).
  async events(calUrl, fromMs, toMs) {
    const f = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const body = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${f(fromMs)}" end="${f(toMs)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
    const r = await this.req("REPORT", calUrl, { depth: 1, body });
    if (r.status !== 207) throw new CalError("report", r.status);
    const out = [];
    for (const resp of xml(r.body).getElementsByTagNameNS(DAV, "response")) {
      const data = text(first(resp, CAL, "calendar-data"));
      if (!data) continue;
      out.push({ href: new URL(text(first(resp, DAV, "href")), r.url).toString(), etag: text(first(resp, DAV, "getetag")), data });
    }
    return out;
  }
}

export function calErrorText(e) {
  if (e instanceof CalError) {
    if (e.code === "auth") return "Identifiants refusés. Vérifiez l'identifiant Apple et utilisez un mot de passe pour app (pas votre mot de passe Apple habituel).";
    if (e.code === "discovery") return `Calendrier introuvable sur ce serveur${e.status ? " (code " + e.status + ")" : ""}.`;
    return `Le serveur de calendrier a répondu une erreur${e.status ? " (code " + e.status + ")" : ""}.`;
  }
  return (e && e.message) || "Erreur de calendrier.";
}
