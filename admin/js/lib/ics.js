// iCalendar (RFC 5545) : création d'événements et lecture (avec répétitions simples).
import { pad, toDate, iso, isoDT, addDays, utcToLocal, zonedToUtc } from "../dates.js";

const TZ = "Europe/Zurich";
const VTIMEZONE = [
  "BEGIN:VTIMEZONE", "TZID:Europe/Zurich",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

export const escText = (s) => String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const unescText = (s) => String(s || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = "", len = 0;
  for (const ch of line) {
    const l = new TextEncoder().encode(ch).length;
    if (len + l > (out.length ? 74 : 75)) { out.push(cur); cur = ""; len = 0; }
    cur += ch; len += l;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const wall = (s) => s.replace(/[-:]/g, "").slice(0, 13) + "00"; // "2026-12-16T14:30" → "20261216T143000"
const utcStamp = (ms = Date.now()) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// ev : { uid, start, end, allDay, summary, location, description, status, rrule, alarm (min), seq }
export function buildICS(ev) {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//HOMEOMED//Espace admin//FR", "CALSCALE:GREGORIAN", ...VTIMEZONE, "BEGIN:VEVENT",
    `UID:${ev.uid}`, `DTSTAMP:${utcStamp()}`];
  if (ev.allDay) {
    L.push(`DTSTART;VALUE=DATE:${ev.start.slice(0, 10).replace(/-/g, "")}`);
    L.push(`DTEND;VALUE=DATE:${addDays((ev.end || ev.start).slice(0, 10), ev.end && ev.end.slice(0, 10) > ev.start.slice(0, 10) ? 0 : 1).replace(/-/g, "")}`);
  } else {
    L.push(`DTSTART;TZID=${TZ}:${wall(ev.start)}`);
    L.push(`DTEND;TZID=${TZ}:${wall(ev.end)}`);
  }
  if (ev.rrule) L.push(`RRULE:${ev.rrule}`);
  if (ev.rrule && ev.exdates && ev.exdates.length) {
    L.push(ev.allDay ? `EXDATE;VALUE=DATE:${ev.exdates.map((d) => d.slice(0, 10).replace(/-/g, "")).join(",")}` : `EXDATE;TZID=${TZ}:${ev.exdates.map(wall).join(",")}`);
  }
  L.push(`SUMMARY:${escText(ev.summary)}`);
  if (ev.location) L.push(`LOCATION:${escText(ev.location)}`);
  if (ev.description) L.push(`DESCRIPTION:${escText(ev.description)}`);
  L.push(`STATUS:${ev.status || "CONFIRMED"}`);
  if (ev.transp) L.push(`TRANSP:${ev.transp}`);
  L.push(`SEQUENCE:${ev.seq || 0}`);
  L.push(`LAST-MODIFIED:${utcStamp()}`);
  if (ev.alarm) L.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escText(ev.summary)}`, `TRIGGER:-PT${Number(ev.alarm)}M`, "END:VALARM");
  L.push("END:VEVENT", "END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- Lecture
function parseProps(text) {
  const lines = String(text || "").replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const comps = [];
  const stack = [];
  for (const line of lines) {
    if (!line) continue;
    const i = line.indexOf(":");
    if (i < 0) continue;
    const left = line.slice(0, i), value = line.slice(i + 1);
    const [name, ...ps] = left.split(";");
    const params = {};
    for (const p of ps) { const j = p.indexOf("="); if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, ""); }
    const N = name.toUpperCase();
    if (N === "BEGIN") { const c = { type: value.toUpperCase(), props: [] }; stack.push(c); continue; }
    if (N === "END") { const c = stack.pop(); if (c && c.type === "VEVENT") comps.push(c); continue; }
    if (stack.length) stack[stack.length - 1].props.push({ name: N, params, value });
  }
  return comps;
}

// Valeur de date iCalendar → heure murale suisse ("AAAA-MM-JJTHH:MM") ou date ("AAAA-MM-JJ").
export function parseDateValue(value, params = {}) {
  const v = String(value).trim();
  if (params.VALUE === "DATE" || /^\d{8}$/.test(v)) return { date: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, allDay: true };
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/.exec(v);
  if (!m) return null;
  const local = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
  if (m[7] === "Z") return { date: utcToLocal(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))), allDay: false };
  const tz = params.TZID;
  if (!tz || /zurich|bern|berlin|paris|rome|vienna|amsterdam|brussels|madrid|central europe|w\. europe|romance/i.test(tz)) return { date: local, allDay: false };
  try { return { date: utcToLocal(zonedToUtc(local, tz)), allDay: false }; } catch { return { date: local, allDay: false }; }
}

function durationMin(s) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(s || ""));
  if (!m) return null;
  return ((+m[2] || 0) * 7 * 1440 + (+m[3] || 0) * 1440 + (+m[4] || 0) * 60 + (+m[5] || 0)) * (m[1] === "-" ? -1 : 1);
}

export function parseICS(text) {
  const out = [];
  for (const c of parseProps(text)) {
    const get = (n) => c.props.find((p) => p.name === n);
    const all = (n) => c.props.filter((p) => p.name === n);
    const ds = get("DTSTART");
    if (!ds) continue;
    const s = parseDateValue(ds.value, ds.params);
    if (!s) continue;
    let e = null;
    const de = get("DTEND");
    if (de) e = parseDateValue(de.value, de.params);
    let end;
    if (e) end = e.date;
    else {
      const d = get("DURATION");
      const mins = d ? durationMin(d.value) : null;
      end = s.allDay ? addDays(s.date, mins ? Math.max(1, Math.round(mins / 1440)) : 1) : isoDT(new Date(toDate(s.date).getTime() + (mins == null ? 60 : mins) * 60000));
    }
    const exd = [];
    for (const p of all("EXDATE")) for (const v of p.value.split(",")) { const x = parseDateValue(v, p.params); if (x) exd.push(x.date); }
    const rid = get("RECURRENCE-ID");
    out.push({
      uid: (get("UID") || {}).value || "",
      summary: unescText((get("SUMMARY") || {}).value || ""),
      location: unescText((get("LOCATION") || {}).value || ""),
      description: unescText((get("DESCRIPTION") || {}).value || ""),
      status: ((get("STATUS") || {}).value || "").toUpperCase(),
      transp: ((get("TRANSP") || {}).value || "").toUpperCase(),
      start: s.date, end, allDay: s.allDay,
      rrule: (get("RRULE") || {}).value || "",
      exdates: exd,
      recurrenceId: rid ? (parseDateValue(rid.value, rid.params) || {}).date : "",
    });
  }
  return out;
}

// ---------------------------------------------------------------- Répétitions
const BYDAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function rruleObj(s) { const o = {}; for (const p of String(s).split(";")) { const [k, v] = p.split("="); if (k) o[k.toUpperCase()] = v; } return o; }

// Occurrences d'un événement dans [from, to) (dates murales "AAAA-MM-JJ").
export function occurrences(ev, from, to, max = 500) {
  const dur = toDate(ev.end).getTime() - toDate(ev.start).getTime();
  const mk = (startD) => {
    const st = ev.allDay ? iso(startD) : isoDT(startD);
    const en = ev.allDay ? iso(new Date(startD.getTime() + dur)) : isoDT(new Date(startD.getTime() + dur));
    return { ...ev, start: st, end: en, occ: true };
  };
  const inRange = (o) => o.start.slice(0, 10) < to && (o.end > from || o.end.slice(0, 10) >= from);
  if (!ev.rrule) return inRange(ev) ? [ev] : [];
  const r = rruleObj(ev.rrule);
  const freq = r.FREQ, interval = Math.max(1, +r.INTERVAL || 1), count = r.COUNT ? +r.COUNT : Infinity;
  const until = r.UNTIL ? (parseDateValue(r.UNTIL, {}) || {}).date : null;
  const byday = r.BYDAY ? r.BYDAY.split(",").map((d) => ({ n: parseInt(d, 10) || 0, wd: BYDAY[d.slice(-2)] })) : null;
  const ex = new Set(ev.exdates || []);
  const out = [];
  const start = toDate(ev.start);
  let n = 0;
  const push = (d) => {
    const o = mk(d);
    n++;
    if (until && o.start > until && o.start.slice(0, 10) > until.slice(0, 10)) return false;
    if (n > count) return false;
    if (!ex.has(o.start) && !ex.has(o.start.slice(0, 10)) && inRange(o)) out.push(o);
    return o.start.slice(0, 10) < to && out.length < max;
  };
  const time = (d) => { const x = new Date(d); x.setUTCHours(start.getUTCHours(), start.getUTCMinutes(), 0, 0); return x; };
  if (freq === "DAILY") {
    for (let d = new Date(start); ; d = new Date(d.getTime() + interval * 86400000)) if (!push(d)) break;
  } else if (freq === "WEEKLY") {
    const days = byday ? byday.map((b) => b.wd).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) : [start.getUTCDay()];
    const wk0 = new Date(start); wk0.setUTCDate(wk0.getUTCDate() - ((wk0.getUTCDay() + 6) % 7));
    outer: for (let w = 0; w < 2000; w += interval) {
      for (const wd of days) {
        const d = time(new Date(wk0.getTime() + (w * 7 + ((wd + 6) % 7)) * 86400000));
        if (d < start) continue;
        if (!push(d)) break outer;
      }
    }
  } else if (freq === "MONTHLY") {
    outer: for (let k = 0; k < 1200; k += interval) {
      const y = start.getUTCFullYear(), m = start.getUTCMonth() + k;
      const cands = [];
      if (byday) {
        for (const b of byday) {
          const daysIn = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
          const list = [];
          for (let dd = 1; dd <= daysIn; dd++) { const d = new Date(Date.UTC(y, m, dd)); if (d.getUTCDay() === b.wd) list.push(d); }
          const pick = b.n > 0 ? [list[b.n - 1]] : b.n < 0 ? [list[list.length + b.n]] : list;
          for (const d of pick) if (d) cands.push(time(d));
        }
      } else {
        const md = r.BYMONTHDAY ? +r.BYMONTHDAY : start.getUTCDate();
        const d = new Date(Date.UTC(y, m, md));
        if (d.getUTCMonth() === ((m % 12) + 12) % 12) cands.push(time(d));
      }
      cands.sort((a, b) => a - b);
      for (const d of cands) { if (d < start) continue; if (!push(d)) break outer; }
    }
  } else if (freq === "YEARLY") {
    for (let k = 0; k < 200; k += interval) {
      const d = new Date(start); d.setUTCFullYear(start.getUTCFullYear() + k);
      if (!push(d)) break;
    }
  } else if (inRange(ev)) out.push(ev);
  return out;
}

// Toutes les occurrences visibles, exceptions (RECURRENCE-ID) appliquées.
export function expandAll(events, from, to) {
  const overrides = new Map();
  for (const e of events) if (e.recurrenceId) overrides.set(e.uid + "|" + e.recurrenceId, e);
  const out = [];
  for (const e of events) {
    if (e.recurrenceId) { if (e.start.slice(0, 10) < to && e.end.slice(0, 10) >= from && e.status !== "CANCELLED") out.push(e); continue; }
    for (const o of occurrences(e, from, to)) {
      if (overrides.has(e.uid + "|" + o.start)) continue;
      if (o.status !== "CANCELLED") out.push(o);
    }
  }
  return out;
}

export function weeklyRule(until) {
  return until ? `FREQ=WEEKLY;UNTIL=${until.replace(/-/g, "")}T235959Z` : "FREQ=WEEKLY";
}
export { pad };
