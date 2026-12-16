// Dates « murales » (heure de Suisse) : "AAAA-MM-JJ" et "AAAA-MM-JJTHH:MM".

export const pad = (n) => String(n).padStart(2, "0");
export const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
export const DAYS_SHORT = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
export const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const MONTHS_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

// Heure actuelle en Suisse, quel que soit le fuseau de l'appareil.
const zfmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
export function zurichParts(d = new Date()) {
  const p = Object.fromEntries(zfmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
export function nowLocal() { const p = zurichParts(); return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`; }
export const today = () => nowLocal().slice(0, 10);

export function toDate(s) { // "AAAA-MM-JJ[THH:MM]" → Date (calculs de calendrier uniquement, en UTC)
  const [d, t = "00:00"] = String(s).split("T");
  const [y, m, dd] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, dd, h || 0, mi || 0));
}
export const iso = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
export const isoDT = (date) => `${iso(date)}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const addMinutes = (s, n) => { const d = toDate(s); d.setUTCMinutes(d.getUTCMinutes() + n); return isoDT(d); };
export const addMonths = (s, n) => { const d = toDate(s); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return iso(d); };
export const dow = (s) => toDate(s).getUTCDay();
export const weekStart = (s) => addDays(s.slice(0, 10), -((dow(s) + 6) % 7));
export const monthStart = (s) => s.slice(0, 8) + "01";
export const daysBetween = (a, b) => Math.round((toDate(b.slice(0, 10)) - toDate(a.slice(0, 10))) / 86400000);
export const minutesBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 60000);
export const timeOf = (s) => (s && s.length > 10 ? s.slice(11, 16) : "");
export const minOfDay = (s) => { const t = timeOf(s) || "00:00"; return +t.slice(0, 2) * 60 + +t.slice(3, 5); };
export const hm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

export function fmtDate(s, opts = {}) {
  if (!s) return "";
  const d = toDate(s);
  const day = d.getUTCDate(), m = d.getUTCMonth(), y = d.getUTCFullYear();
  if (opts.short) return `${pad(day)}.${pad(m + 1)}.${y}`;
  if (opts.noYear) return `${opts.dow ? DAYS[d.getUTCDay()] + " " : ""}${day}${day === 1 ? "er" : ""} ${MONTHS[m]}`;
  return `${opts.dow ? DAYS[d.getUTCDay()] + " " : ""}${day}${day === 1 ? "er" : ""} ${opts.abbr ? MONTHS_SHORT[m] : MONTHS[m]} ${y}`;
}
export const fmtDT = (s) => (s ? `${fmtDate(s, { short: true })} ${timeOf(s)}` : "");
export function fmtDuration(min) {
  min = Math.round(min || 0);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), r = min % 60;
  return r ? `${h} h ${pad(r)}` : `${h} h`;
}
export function relDay(s) {
  const n = daysBetween(today(), s.slice(0, 10));
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  if (n === -1) return "hier";
  if (n > 1 && n < 7) return DAYS[dow(s)];
  return fmtDate(s, { short: true });
}
export function age(birth, at = today()) {
  if (!birth) return null;
  const [y, m, d] = birth.split("-").map(Number);
  const [Y, M, D] = at.split("-").map(Number);
  let a = Y - y;
  if (M < m || (M === m && D < d)) a--;
  return a;
}
export function ageText(birth) {
  const a = age(birth);
  if (a == null) return "";
  if (a >= 2) return `${a} ans`;
  const months = (toDate(today()).getUTCFullYear() - +birth.slice(0, 4)) * 12 + (toDate(today()).getUTCMonth() - (+birth.slice(5, 7) - 1));
  return `${Math.max(0, months)} mois`;
}
export const monthLabel = (s) => `${MONTHS[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
export const isWeekend = (s) => [0, 6].includes(dow(s));
export function weekNumber(s) {
  const d = toDate(s);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
}

// Décalage horaire (minutes) d'un fuseau à un instant donné.
export function tzOffset(timeZone, utcMs) {
  try {
    const f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs) / 60000;
  } catch { return null; }
}
// Instant UTC (ms) → heure murale suisse "AAAA-MM-JJTHH:MM".
export function utcToLocal(ms) {
  const p = zurichParts(new Date(ms));
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}
// Heure murale d'un fuseau → instant UTC (ms).
export function zonedToUtc(local, timeZone = "Europe/Zurich") {
  const guess = toDate(local).getTime();
  let off = tzOffset(timeZone, guess);
  if (off == null) return guess;
  let t = guess - off * 60000;
  const off2 = tzOffset(timeZone, t);
  if (off2 != null && off2 !== off) t = guess - off2 * 60000;
  return t;
}
