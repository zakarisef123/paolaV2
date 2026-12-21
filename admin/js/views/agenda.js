// Agenda : semaine, jour, mois, liste ; plages bloquées ; déplacement à la souris ;
// envoi instantané au calendrier du Mac et affichage de ses autres calendriers.
import { html, icon, toast, formModal, modal, confirmBox, sel, chk, emptyState } from "../ui.js";
import { app } from "../state.js";
import {
  getSettings, UNIVERS, uni, STATUTS, BLOCS, isCancelled, serviceOf, lieuOf, lieuNom, lieuAdresse, fullName, parseHours,
  contactPhone, invoicedApptIds, fmtPhone, phoneIntl, apptsOf,
} from "../model.js";
import {
  today, addDays, addMinutes, addMonths, weekStart, monthStart, dow, fmtDate, timeOf, minOfDay, hm, DAYS, DAYS_SHORT,
  weekNumber, nowLocal, daysBetween, minutesBetween, fmtDuration, monthLabel,
} from "../dates.js";
import { patientPicker, bindPatientPicker, requirePicked, statutPill, uniChip } from "../components.js";
import { calState, externalEvents, getConn, forgetAppt } from "../calsync.js";
import { openPatientForm } from "./patients.js";
import { mailSettings, mailRecipient, smsSettings, smsRecipient, markSeen } from "../notify.js";

const mobile = () => matchMedia("(max-width: 899px)").matches;
const A = { view: null, date: today(), ext: true, scrollKey: "" };
const extRes = new Map();
let shownExt = [];
let suppressUntil = 0;
const tmin = (t) => (t && /^\d\d:\d\d/.test(t) ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null);
const S = (x) => (x.length === 10 ? x + "T00:00" : x);
const overlapsDay = (e, d) => S(e.start) < addDays(d, 1) + "T00:00" && S(e.end) > d + "T00:00";

// ---------------------------------------------------------------- Données
// Rendez-vous et plages du cabinet entre deux dates ([from, to[), répétitions développées.
export function ownEvents(from, to) {
  const out = [];
  for (const a of app.vault.all("appt")) {
    if (a.repeat && a.kind === "bloc") {
      const d0 = a.start.slice(0, 10);
      const span = Math.max(0, daysBetween(a.start, a.end));
      const until = a.repeatUntil || "9999-12-31";
      let k = Math.max(0, Math.ceil(daysBetween(d0, addDays(from, -span)) / 7));
      for (let i = 0; i < 600; i++, k++) {
        const d = addDays(d0, 7 * k);
        if (d >= to || d > until) break;
        if ((a.skip || []).includes(d)) continue;
        out.push({ ...a, start: d + a.start.slice(10), end: addDays(a.end.slice(0, 10), 7 * k) + a.end.slice(10), occ: d });
      }
    } else if (S(a.start) < to + "T00:00" && S(a.end) > from + "T00:00") out.push(a);
  }
  return out.sort((x, y) => (x.start < y.start ? -1 : 1));
}

function range() {
  const d = A.date;
  if (A.view === "day") return { from: d, to: addDays(d, 1) };
  if (A.view === "month") { const f = weekStart(monthStart(d)); return { from: f, to: addDays(f, 42) }; }
  if (A.view === "list") return { from: d, to: addDays(d, 60) };
  const f = weekStart(d);
  return { from: f, to: addDays(f, 7) };
}
function extFor(r) {
  const res = extRes.get(r.from + "|" + r.to);
  return A.ext && res ? res : { events: [], errors: [] };
}

// Mise en colonnes des rendez-vous qui se chevauchent.
function layout(items) {
  items.sort((a, b) => a.s - b.s || b.f - a.f);
  let cluster = [], end = -1;
  const flush = () => {
    const cols = [];
    for (const it of cluster) {
      let c = cols.findIndex((f) => f <= it.s);
      if (c < 0) { c = cols.length; cols.push(0); }
      cols[c] = it.f; it.col = c;
    }
    for (const it of cluster) it.n = cols.length;
    cluster = [];
  };
  for (const it of items) { if (cluster.length && it.s >= end) flush(); cluster.push(it); end = Math.max(end, it.f); }
  if (cluster.length) flush();
  return items;
}

function evLabel(e, st) {
  if (e.ext) return { title: e.summary || "Occupé", sub: e.calName || "", style: "", cls: "ext" };
  if (e.kind === "bloc") return { title: e.titre || (BLOCS[e.bloc] || {}).nom || "Indisponible", sub: (BLOCS[e.bloc] || {}).nom && e.titre ? BLOCS[e.bloc].nom : "", style: "", cls: "block" };
  const p = app.vault.get(e.patientId);
  const svc = serviceOf(st, e.service);
  const u = uni(e.univers);
  const l = lieuOf(st, e.lieu);
  return {
    title: (e.statut === "termine" ? "✓ " : "") + (p ? fullName(p) : e.titre || "Rendez-vous"),
    sub: [svc ? svc.nom : u.nom, l ? l.nom.replace(/^Cabinet de /, "") : ""].filter(Boolean).join(" · "),
    style: `--c:${u.c};--bg-c:${u.bg}`,
    cls: [isCancelled(e) && "cancel", e.statut === "absent" && "absent"].filter(Boolean).join(" "),
  };
}

// ---------------------------------------------------------------- Rendu
export default {
  title: "Agenda",
  deps: ["appt", "patient", "settings", "calconn", "calpriv"],
  render() {
    if (!A.view) A.view = mobile() ? "day" : "week";
    const st = getSettings(app.vault);
    const r = range();
    const ext = extFor(r);
    const conn = getConn();
    const own = ownEvents(r.from, r.to);
    shownExt = ext.events;
    const evs = [...own, ...ext.events.map((e, i) => ({ ...e, ext: true, xi: i }))];
    const views = [["day", "Jour"], ["week", "Semaine"], ["month", "Mois"], ["list", "Liste"]];
    let body;
    if (A.view === "month") body = monthGrid(r.from, evs, st);
    else if (A.view === "list") body = listView(r, evs, st);
    else {
      let days = A.view === "day" ? [A.date] : Array.from({ length: 7 }, (_, i) => addDays(r.from, i));
      if (A.view === "week") {
        const wkendBusy = days.slice(5).some((d) => evs.some((e) => overlapsDay(e, d) && !e.ext)) || parseHours(st.agenda.horaires[6]).length || parseHours(st.agenda.horaires[0]).length;
        if (!wkendBusy && !A.wkend) days = days.slice(0, 5);
      }
      body = weekGrid(days, evs, st);
    }
    return html`
      <div class="cal-head">
        <div class="row" style="flex-wrap:nowrap">
          <button class="btn sm" data-act="prev" aria-label="Précédent">${icon("left")}</button>
          <button class="btn sm" data-act="today">Aujourd'hui</button>
          <button class="btn sm" data-act="next" aria-label="Suivant">${icon("right")}</button>
        </div>
        <h2>${headTitle(r)}</h2>
        <input type="date" class="jump" value="${A.date}" data-change="jump" aria-label="Aller à la date">
        <span class="grow"></span>
        <div class="seg">${views.map(([k, t]) => html`<button type="button" class="${A.view === k ? "on" : ""}" data-act="view" data-v="${k}">${t}</button>`)}</div>
        <button class="btn sm primary" data-act="new">${icon("plus")}<span class="hide-m">Rendez-vous</span></button>
      </div>
      ${ext.errors && ext.errors.length ? html`<div class="note warn" style="margin-bottom:10px">${icon("alert")}<span>Calendrier du Mac : ${ext.errors[0]} <a href="#/parametres/calendrier">Vérifier</a></span></div>` : ""}
      ${body}
      <div class="legend">
        ${Object.entries(UNIVERS).filter(([k]) => k !== "autre").map(([k, u]) => html`<span><i style="--c:${u.c}"></i>${u.court}</span>`)}
        <span><i class="li-block"></i>Plage bloquée</span>
        ${conn ? html`<span><i class="li-ext"></i>Autres calendriers</span>
          <label class="check" style="margin:0"><input type="checkbox" data-change="ext"${chk(A.ext)}> Afficher les calendriers du Mac</label>` : html`<a href="#/parametres/calendrier">${icon("link")} Relier le calendrier du Mac</a>`}
        ${A.view === "week" ? html`<label class="check" style="margin:0"><input type="checkbox" data-change="wkend"${chk(A.wkend)}> Week-end</label>` : ""}
      </div>`;
  },
  mount(root) {
    const r = range();
    const key = r.from + "|" + r.to;
    if (A.ext && getConn() && A.view !== "list") {
      externalEvents(r.from, r.to).then((res) => {
        const prev = extRes.get(key);
        extRes.set(key, res);
        if (extRes.size > 20) extRes.delete(extRes.keys().next().value);
        if ((!prev || prev.at !== res.at) && location.hash.startsWith("#/agenda")) app.refresh();
      }).catch(() => {});
    }
    const sc = root.querySelector(".cal-scroll");
    const sk = A.view + A.date;
    if (sc && A.scrollKey !== sk) {
      A.scrollKey = sk;
      const g = root.querySelector(".wk");
      const s0 = +g.dataset.s0, hh = +g.dataset.hh;
      const first = [...root.querySelectorAll(".wk-col .ev")].map((e) => parseFloat(e.style.top)).filter((x) => x >= 0).sort((a, b) => a - b)[0];
      const target = Math.min(first != null ? first - 20 : Infinity, ((8 * 60 - s0) / 60) * hh);
      sc.scrollTop = Math.max(0, target);
    }
    bindDrag(root);
    root.querySelectorAll(".ev[tabindex]").forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.click(); } }));
  },
  actions: {
    prev: () => step(-1),
    next: () => step(1),
    today: () => { A.date = today(); app.refresh(); },
    view: (el) => { A.view = el.dataset.v; app.refresh(); },
    jump: (el) => { if (el.value) { A.date = el.value; app.refresh(); } },
    ext: (el) => { A.ext = el.checked; app.refresh(); },
    wkend: (el) => { A.wkend = el.checked; app.refresh(); },
    new: () => openApptForm({ date: A.date >= today() ? A.date : today() }),
    slot: (el, e) => {
      if (Date.now() < suppressUntil) return;
      const g = el.closest(".wk");
      const s0 = +g.dataset.s0, hh = +g.dataset.hh, pas = +g.dataset.pas;
      const y = e.clientY - el.getBoundingClientRect().top;
      const m = Math.max(0, Math.min(1440 - pas, Math.floor((s0 + (y / hh) * 60) / pas) * pas));
      openApptForm({ start: el.dataset.day + "T" + hm(m) });
    },
    "ev-open": (el) => {
      if (Date.now() < suppressUntil) return;
      const a = app.vault.get(el.dataset.id);
      if (a) apptDetails(a, el.dataset.occ || "");
    },
    "ext-open": (el) => extDetails(shownExt[+el.dataset.xi]),
    "mo-day": (el) => { A.date = el.dataset.day; A.view = "day"; app.refresh(); },
  },
};

function step(n) {
  const d = A.date;
  A.date = A.view === "day" ? addDays(d, n) : A.view === "month" ? addMonths(monthStart(d), n) : A.view === "list" ? addDays(d, 30 * n) : addDays(d, 7 * n);
  app.refresh();
}

function headTitle(r) {
  const d = A.date;
  if (A.view === "day") return fmtDate(d, { dow: true });
  if (A.view === "month") { const m = monthLabel(d); return m[0].toUpperCase() + m.slice(1); }
  if (A.view === "list") return `Dès le ${fmtDate(d, { short: true })}`;
  const a = r.from, b = addDays(r.from, 6);
  const same = a.slice(5, 7) === b.slice(5, 7);
  return `Semaine ${weekNumber(a)} · ${same ? +a.slice(8) : fmtDate(a, { noYear: true })} – ${fmtDate(b)}`;
}

function weekGrid(days, evs, st) {
  const hh = mobile() ? 50 : 52;
  const pas = Number(st.agenda.pas) || 15;
  let s0 = tmin(st.agenda.debut) ?? 420, s1 = tmin(st.agenda.fin) ?? 1200;
  const cols = days.map((d) => ({ d, timed: [], allDay: [] }));
  for (const e of evs) {
    for (const c of cols) {
      if (!overlapsDay(e, c.d)) continue;
      if (e.allDay) { c.allDay.push(e); continue; }
      const s = e.start.slice(0, 10) < c.d ? 0 : minOfDay(e.start);
      const f = e.end.slice(0, 10) > c.d ? 1440 : minOfDay(e.end);
      c.timed.push({ e, s, f: Math.max(f, s + 15) });
      s0 = Math.min(s0, s); s1 = Math.max(s1, f);
    }
  }
  s0 = Math.floor(s0 / 60) * 60; s1 = Math.min(1440, Math.ceil(s1 / 60) * 60);
  const Hpx = ((s1 - s0) / 60) * hh;
  const now = nowLocal(), td = today(), nowMin = minOfDay(now);
  const hasAllDay = cols.some((c) => c.allDay.length);
  const hours = [];
  for (let m = s0; m < s1; m += 60) hours.push(m);
  const colw = days.length === 1 ? "calc(100vw - 80px)" : "92px";
  return html`<div class="cal"><div class="cal-scroll">
    <div class="wk" style="--days:${days.length};--hh:${hh}px;--colw:${colw}" data-s0="${s0}" data-hh="${hh}" data-pas="${pas}">
      <div class="wk-corner"></div>
      ${cols.map((c) => {
        const n = c.timed.filter((x) => !x.e.ext && x.e.kind !== "bloc" && !isCancelled(x.e)).length;
        return html`<div class="wk-h ${c.d === td ? "today" : ""}">${DAYS_SHORT[dow(c.d)]}<b>${+c.d.slice(8)}</b><small>${n ? `${n} RDV` : ""}</small></div>`;
      })}
      ${hasAllDay ? html`<div class="wk-adl">Jour</div>${cols.map((c) => html`<div class="wk-ad">${c.allDay.map((e) => {
        const L = evLabel(e, st);
        return html`<div class="ad ${L.cls}" role="button" tabindex="0" ${e.ext ? html`data-act="ext-open" data-xi="${e.xi}"` : html`data-act="ev-open" data-id="${e.id}" data-occ="${e.occ || ""}"`}>${L.title}</div>`;
      })}</div>`)}` : ""}
      <div class="wk-hours" style="height:${Hpx}px">${hours.map((m) => html`<div class="wk-hour">${m === s0 ? "" : hm(m)}</div>`)}</div>
      ${cols.map((c) => {
        const open = parseHours(st.agenda.horaires[dow(c.d)]);
        layout(c.timed);
        return html`<div class="wk-col ${open.length ? "" : "off"}" style="height:${Hpx}px" data-act="slot" data-day="${c.d}">
          ${open.map(([a, b]) => html`<div class="open" style="top:${((Math.max(a, s0) - s0) / 60) * hh}px;height:${((Math.min(b, s1) - Math.max(a, s0)) / 60) * hh}px"></div>`)}
          ${c.timed.map((x) => {
            const e = x.e, L = evLabel(e, st);
            const top = ((x.s - s0) / 60) * hh;
            const h = Math.max(18, ((x.f - x.s) / 60) * hh - 2);
            const w = 100 / x.n;
            const pos = `top:${top.toFixed(1)}px;height:${h.toFixed(1)}px;left:calc(${(x.col * w).toFixed(3)}% + 2px);width:calc(${w.toFixed(3)}% - 4px);right:auto`;
            const cs = e.ext || e.kind === "bloc" && !getConn() ? "ok" : calState(e);
            const time = timeOf(e.start.slice(0, 10) < c.d ? c.d + "T00:00" : e.start);
            const short = h < 34;
            if (e.ext) return html`<div class="ev ext" style="${pos}" role="button" tabindex="0" data-act="ext-open" data-xi="${e.xi}" title="${e.summary || ""}"><b>${time} ${L.title}</b>${short ? "" : html`<span>${L.sub}</span>`}</div>`;
            const drag = !e.repeat;
            return html`<div class="ev ${L.cls}" style="${L.style};${pos}" role="button" tabindex="0" data-act="ev-open" data-id="${e.id}" data-occ="${e.occ || ""}"${drag ? html` data-drag="1"` : ""} title="${time} ${L.title}${L.sub ? " – " + L.sub : ""}">
              <b>${time} ${L.title}</b>${short ? "" : html`<span>${L.sub}</span>`}
              ${cs === "pending" || cs === "error" ? html`<i class="cal-state ${cs}" title="${cs === "error" ? "Erreur d'envoi au calendrier du Mac" : "Envoi au calendrier du Mac en attente"}"></i>` : ""}
            </div>`;
          })}
          ${c.d === td && nowMin >= s0 && nowMin <= s1 ? html`<div class="now-line" style="top:${((nowMin - s0) / 60) * hh}px"></div>` : ""}
        </div>`;
      })}
    </div>
  </div></div>`;
}

function monthGrid(from, evs, st) {
  const cur = A.date.slice(0, 7), td = today();
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(from, i);
    const list = evs.filter((e) => overlapsDay(e, d) && !(e.kind === "bloc" && !e.allDay && false)).sort((a, b) => (S(a.start) < S(b.start) ? -1 : 1));
    const shown = list.slice(0, 3);
    cells.push(html`<div class="mo-d ${d.slice(0, 7) !== cur ? "out" : ""} ${d === td ? "today" : ""}" data-act="mo-day" data-day="${d}" role="button" tabindex="0" aria-label="${fmtDate(d, { dow: true })} : ${list.length} élément(s)">
      <span class="d">${+d.slice(8)}</span>
      ${shown.map((e) => { const L = evLabel(e, st); return html`<span class="mo-e ${L.cls}" style="${L.style}">${e.allDay ? "" : timeOf(S(e.start).slice(0, 10) < d ? d + "T00:00" : e.start) + " "}${L.title}</span>`; })}
      ${list.length > 3 ? html`<span class="mo-more">+${list.length - 3}</span>` : ""}
    </div>`);
  }
  return html`<div class="cal"><div class="mo">${[1, 2, 3, 4, 5, 6, 0].map((n) => html`<div class="mo-h">${DAYS_SHORT[n]}</div>`)}${cells}</div></div>`;
}

function listView(r, evs, st) {
  const own = evs.filter((e) => !e.ext || true);
  const byDay = new Map();
  for (const e of own) {
    if (e.kind === "bloc" && e.allDay) continue;
    const d = S(e.start).slice(0, 10);
    if (d < r.from) continue;
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(e);
  }
  const days = [...byDay.keys()].sort();
  if (!days.length) return html`<div class="card">${emptyState("Rien de prévu sur les 60 prochains jours.")}</div>`;
  return html`<div class="card flush agenda-list">${days.map((d) => html`
    <div class="day">${fmtDate(d, { dow: true })}</div>
    <ul class="list">${byDay.get(d).map((e) => {
      const L = evLabel(e, st);
      const c = e.ext ? "#a1a1aa" : e.kind === "bloc" ? "#9aa1a8" : uni(e.univers).c;
      return html`<li class="li click ${L.cls}" style="cursor:pointer" ${e.ext ? html`data-act="ext-open" data-xi="${e.xi}"` : html`data-act="ev-open" data-id="${e.id}" data-occ="${e.occ || ""}"`}>
        <span class="bar" style="--c:${c}"></span>
        <div class="time">${e.allDay ? "Jour" : timeOf(e.start)}<small>${e.allDay ? "" : timeOf(e.end)}</small></div>
        <div class="grow"><div class="t">${L.title}</div><div class="s">${L.sub}</div></div>
        ${!e.ext && e.kind !== "bloc" ? statutPill(e.statut) : ""}
      </li>`;
    })}</ul>`)}</div>`;
}

// ---------------------------------------------------------------- Déplacement à la souris
function bindDrag(root) {
  const grid = root.querySelector(".wk");
  if (!grid) return;
  grid.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".ev[data-drag]");
    if (!el || e.pointerType !== "mouse" || e.button !== 0) return;
    const a = app.vault.get(el.dataset.id);
    if (!a) return;
    const hh = +grid.dataset.hh, s0 = +grid.dataset.s0, pas = +grid.dataset.pas;
    const dur = minutesBetween(a.start, a.end);
    const grabY = e.clientY - el.getBoundingClientRect().top;
    const x0 = e.clientX, y0 = e.clientY;
    let dragging = false, day = null, m = null;
    const move = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!dragging) { dragging = true; el.classList.add("dragging"); }
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const col = hit && hit.closest(".wk-col");
      if (!col || !grid.contains(col)) return;
      const cr = col.getBoundingClientRect();
      m = Math.round((s0 + ((ev.clientY - cr.top - grabY) / hh) * 60) / pas) * pas;
      m = Math.max(0, Math.min(1440 - dur, m));
      day = col.dataset.day;
      if (el.parentElement !== col) col.appendChild(el);
      Object.assign(el.style, { top: ((m - s0) / 60) * hh + "px", left: "2px", width: "calc(100% - 4px)" });
      const b = el.querySelector("b");
      if (b) b.textContent = `${hm(m)} → ${hm(m + dur)}`;
    };
    const up = async () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      if (!dragging) return;
      suppressUntil = Date.now() + 400;
      if (day == null) return app.refresh();
      const start = day + "T" + hm(m);
      if (start === a.start) return app.refresh();
      await app.vault.put({ ...a, start, end: addMinutes(start, dur) });
      toast(`Déplacé : ${fmtDate(day, { dow: true, noYear: true })} à ${hm(m)}`);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  });
}

// ---------------------------------------------------------------- Conflits
function overlap(e, s, f) { return S(e.start) < f && S(e.end) > s; }
export function conflictsFor(start, end, exceptId) {
  const d = start.slice(0, 10);
  const r = { from: weekStart(d), to: addDays(weekStart(d), 7) };
  const ext = (extRes.get(r.from + "|" + r.to) || extRes.get(d + "|" + addDays(d, 1)) || { events: [] }).events;
  return [
    ...ownEvents(d, addDays(d, 1)).filter((e) => e.id !== exceptId && !isCancelled(e) && e.statut !== "absent" && overlap(e, start, end)),
    ...ext.filter((e) => overlap(e, start, end)).map((e) => ({ ...e, ext: true })),
  ];
}
function outsideHours(st, start, end) {
  if (start.slice(0, 10) !== end.slice(0, 10)) return false;
  const open = parseHours(st.agenda.horaires[dow(start)]);
  const s = minOfDay(start), f = minOfDay(end);
  return !open.some(([a, b]) => s >= a && f <= b);
}

// ---------------------------------------------------------------- Formulaire
function defaultService(st, p) {
  if (!p) return st.prestations[0];
  const past = apptsOf(app.vault, p.id).filter((a) => a.service && a.kind !== "bloc");
  if (past.length) {
    const last = serviceOf(st, past[past.length - 1].service);
    if (last) {
      // Après une première consultation, on propose la séance de suivi du même accompagnement.
      const follow = { "h-premiere": "h-suivi-adulte", "c-premiere": "c-seance", "c-decouverte": "c-premiere", "t-decouverte": "t-seance" }[last.id];
      return serviceOf(st, follow) || last;
    }
  }
  const u = (p.univers || [])[0];
  return st.prestations.find((s) => s.univers === u) || st.prestations[0];
}

export function openApptForm(opts = {}) {
  const v = app.vault, st = getSettings(v);
  const a = opts.id ? v.get(opts.id) : null;
  const kind = a ? a.kind || "rdv" : opts.kind || "rdv";
  const pas = Number(st.agenda.pas) || 15;
  const p0 = v.get(opts.patientId || (a && a.patientId));
  let svc = (a && serviceOf(st, a.service)) || serviceOf(st, opts.service) || defaultService(st, p0);
  const start = (a && a.start) || opts.start || `${opts.date || today()}T${hm(Math.min(1080, Math.ceil((minOfDay(nowLocal()) + 1) / 60) * 60))}`;
  const date = start.slice(0, 10);
  const dur = a ? minutesBetween(a.start, a.end) : (svc ? svc.duree : 60);
  const sameDay = ownEvents(date, addDays(date, 1)).find((e) => e.lieu && e.kind !== "bloc");
  const lieu = (a && a.lieu) || opts.lieu || (p0 && p0.lieu) || (sameDay && sameDay.lieu) || st.lieux[0].id;
  const durs = [...new Set([15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, dur])].sort((x, y) => x - y);
  // Plage bloquée
  const blk = a && a.kind === "bloc" ? a : { bloc: "admin", allDay: false };
  const bAllDay = !!blk.allDay;
  const bFrom = (a && kind === "bloc" ? a.start : start).slice(0, 10);
  const bTo = a && kind === "bloc" && bAllDay ? addDays(a.end.slice(0, 10), -1) : bFrom;
  const bStart = a && kind === "bloc" && !bAllDay ? timeOf(a.start) : timeOf(start) || "12:00";
  const bEnd = a && kind === "bloc" && !bAllDay ? timeOf(a.end) : hm(Math.min(1439, (tmin(bStart) || 720) + 60));
  const groups = Object.entries(UNIVERS).map(([k, u]) => [u, st.prestations.filter((s) => (s.univers || "autre") === k)]).filter(([, l]) => l.length);
  const mailOn = mailSettings(st).on;
  const smsOn = smsSettings(st).on;

  return formModal({
    title: a ? (kind === "bloc" ? "Modifier la plage" : "Modifier le rendez-vous") : kind === "bloc" ? "Bloquer une plage" : "Nouveau rendez-vous",
    wide: false,
    body: html`
      ${a ? "" : html`<div class="seg kind-seg" role="tablist" style="margin-bottom:14px">
        <button type="button" data-kind="rdv" class="${kind === "rdv" ? "on" : ""}">${icon("user")} Rendez-vous</button>
        <button type="button" data-kind="bloc" class="${kind === "bloc" ? "on" : ""}">${icon("clock")} Plage bloquée</button>
      </div>`}
      <fieldset class="plain" data-k="rdv"${kind !== "rdv" ? html` hidden disabled` : ""}>
        ${patientPicker(p0 && p0.id)}
        <label class="f">Prestation<select name="service" required>
          ${groups.map(([u, list]) => html`<optgroup label="${u.nom}">${list.map((s) => html`<option value="${s.id}"${sel(svc && svc.id, s.id)}>${s.nom} – ${s.duree} min${s.prix ? " – CHF " + s.prix : ""}</option>`)}</optgroup>`)}
        </select></label>
        <div class="fgrid c3 keep2">
          <label class="f">Date<input type="date" name="date" required value="${date}"></label>
          <label class="f">Heure<input type="time" name="heure" required step="${pas * 60}" value="${timeOf(start)}"></label>
          <label class="f">Durée<select name="duree" data-type="number">${durs.map((m) => html`<option value="${m}"${sel(dur, m)}>${fmtDuration(m)}</option>`)}</select></label>
        </div>
        <div class="fgrid keep2">
          <label class="f">Lieu<select name="lieu">${st.lieux.map((l) => html`<option value="${l.id}"${sel(lieu, l.id)}>${l.nom}</option>`)}</select></label>
          <label class="f">Statut<select name="statut">${Object.entries(STATUTS).map(([k, s]) => html`<option value="${k}"${sel((a && a.statut) || "prevu", k)}>${s.nom}</option>`)}</select></label>
        </div>
        <label class="f">Remarque<textarea name="notes" rows="2" placeholder="Visible seulement ici">${(a && a.notes) || ""}</textarea></label>
        ${mailOn ? html`<label class="check"><input type="checkbox" name="mail"${chk(!a || a.mail !== false)}> <span>E-mails automatiques au patient <span class="small muted" data-mailhint>${mailHint(p0)}</span></span></label>` : ""}
        ${smsOn ? html`<label class="check"><input type="checkbox" name="sms"${chk(!a || a.sms !== false)}> <span>SMS au patient <span class="small muted" data-smshint>${smsHint(p0)}</span></span></label>` : ""}
        ${a ? "" : html`<details class="series"><summary>Créer une série de rendez-vous</summary>
          <div class="fgrid keep2" style="margin-top:8px">
            <label class="f">Fréquence<select name="freq" data-type="number"><option value="1">Chaque semaine</option><option value="2">Toutes les 2 semaines</option><option value="3">Toutes les 3 semaines</option><option value="4">Toutes les 4 semaines</option></select></label>
            <label class="f">Nombre de rendez-vous<input type="number" name="count" min="1" max="20" value="1" data-type="number" inputmode="numeric"></label>
          </div></details>`}
      </fieldset>
      <fieldset class="plain" data-k="bloc"${kind !== "bloc" ? html` hidden disabled` : ""}>
        <div class="fgrid keep2">
          <label class="f">Type<select name="bloc">${Object.entries(BLOCS).map(([k, b]) => html`<option value="${k}"${sel(blk.bloc, k)}>${b.nom}</option>`)}</select></label>
          <label class="f">Intitulé (facultatif)<input name="titre" value="${blk.titre || ""}" autocomplete="off"></label>
        </div>
        <label class="check"><input type="checkbox" name="allDay"${chk(bAllDay)}> Journée(s) entière(s)</label>
        <div class="fgrid keep2">
          <label class="f">${bAllDay ? "Du" : "Date"}<input type="date" name="bFrom" required value="${bFrom}"></label>
          <label class="f" data-allday${bAllDay ? "" : html` hidden`}>Au (inclus)<input type="date" name="bTo" value="${bTo}"></label>
        </div>
        <div class="fgrid keep2" data-timed${bAllDay ? html` hidden` : ""}>
          <label class="f">De<input type="time" name="bStart" step="${pas * 60}" value="${bStart}"></label>
          <label class="f">À<input type="time" name="bEnd" step="${pas * 60}" value="${bEnd}"></label>
        </div>
        <label class="check"><input type="checkbox" name="repeat"${chk(blk.repeat)}> Répéter chaque semaine</label>
        <label class="f" data-until${blk.repeat ? "" : html` hidden`}>Jusqu'au (facultatif)<input type="date" name="repeatUntil" value="${blk.repeatUntil || ""}"></label>
        <label class="f">Remarque<textarea name="bNotes" rows="2">${blk.notes || ""}</textarea></label>
      </fieldset>
      <div class="note warn" data-warn hidden>${icon("alert")}<span></span></div>`,
    extra: a ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onOpen: (d) => {
      let k = kind;
      const q = (s) => d.querySelector(s);
      let touchedDur = !!a, touchedLieu = !!a;
      q("[name=duree]").addEventListener("change", () => { touchedDur = true; });
      q("[name=lieu]").addEventListener("change", () => { touchedLieu = true; });
      const setKind = (nk) => {
        k = nk;
        d.querySelectorAll(".kind-seg button").forEach((b) => b.classList.toggle("on", b.dataset.kind === nk));
        for (const fs of d.querySelectorAll("fieldset[data-k]")) { const on = fs.dataset.k === nk; fs.hidden = !on; fs.disabled = !on; }
        d.querySelector(".m-head h2").textContent = nk === "bloc" ? "Bloquer une plage" : "Nouveau rendez-vous";
        check();
      };
      d.querySelectorAll(".kind-seg button").forEach((b) => b.addEventListener("click", () => setKind(b.dataset.kind)));
      const svcSel = q("[name=service]");
      svcSel.addEventListener("change", () => {
        const s = serviceOf(st, svcSel.value);
        if (s && !touchedDur) { const ds = q("[name=duree]"); if (![...ds.options].some((o) => +o.value === s.duree)) ds.insertAdjacentHTML("beforeend", `<option value="${s.duree}">${fmtDuration(s.duree)}</option>`); ds.value = s.duree; }
        check();
      });
      bindPatientPicker(d, {
        onPick: (p) => {
          if (!p) return;
          if (!a) { const s = defaultService(st, p); if (s) { svcSel.value = s.id; svcSel.dispatchEvent(new Event("change")); } }
          if (!touchedLieu && p.lieu) q("[name=lieu]").value = p.lieu;
          const h = q("[data-mailhint]");
          if (h) h.textContent = mailHint(p);
          const hs = q("[data-smshint]");
          if (hs) hs.textContent = smsHint(p);
        },
        onCreate: (pre) => openPatientForm(null, pre),
      });
      q("[name=allDay]").addEventListener("change", (e) => {
        q("[data-allday]").hidden = !e.target.checked;
        q("[data-timed]").hidden = e.target.checked;
      });
      q("[name=repeat]").addEventListener("change", (e) => { q("[data-until]").hidden = !e.target.checked; });
      const warn = q("[data-warn]");
      const check = () => {
        let s, f;
        if (k === "rdv") { const dd = q("[name=date]").value, t = q("[name=heure]").value; if (!dd || !t) { warn.hidden = true; return; } s = dd + "T" + t; f = addMinutes(s, +q("[name=duree]").value || 60); }
        else { if (q("[name=allDay]").checked || !q("[name=bFrom]").value) { warn.hidden = true; return; } s = q("[name=bFrom]").value + "T" + q("[name=bStart]").value; f = q("[name=bFrom]").value + "T" + q("[name=bEnd]").value; }
        const c = conflictsFor(s, f, a && a.id);
        const msgs = [];
        if (c.length) msgs.push(`Chevauche : ${c.slice(0, 3).map((e) => `${timeOf(e.start)} ${e.ext ? e.summary || "occupé" : evLabel(e, st).title}`).join(", ")}${c.length > 3 ? "…" : ""}.`);
        if (k === "rdv" && outsideHours(st, s, f)) msgs.push("En dehors des horaires habituels.");
        warn.hidden = !msgs.length;
        warn.querySelector("span").textContent = msgs.join(" ");
      };
      d.addEventListener("change", check);
      d.addEventListener("input", check);
      check();
    },
    onSubmit: async (data, form, close, val) => {
      if (val === "del") return deleteAppt(a, opts.occ);
      const isBloc = !form.querySelector('fieldset[data-k="bloc"]').disabled;
      if (!isBloc) {
        if (!requirePicked(form)) return false;
        const s = serviceOf(st, data.service);
        const st0 = data.date + "T" + data.heure;
        const base = {
          ...(a || { t: "appt", kind: "rdv", statut: "prevu" }),
          kind: "rdv", patientId: data.patientId, service: data.service, univers: s ? s.univers || "autre" : "autre",
          lieu: data.lieu, statut: data.statut, notes: data.notes, start: st0, end: addMinutes(st0, data.duree || 60),
          ...(mailOn ? { mail: !!data.mail } : {}),
          ...(smsOn ? { sms: !!data.sms } : {}),
        };
        if (a && a.selfResched && (st0 !== a.start)) base.selfResched = { ...a.selfResched, seen: true };
        const n = a ? 1 : Math.max(1, Math.min(20, Number(data.count) || 1));
        const recs = [base];
        for (let i = 1; i < n; i++) { const si = addDays(data.date, 7 * (data.freq || 1) * i) + "T" + data.heure; recs.push({ ...base, start: si, end: addMinutes(si, data.duree || 60) }); }
        await v.putMany(recs);
        toast(a ? "Rendez-vous modifié" : n > 1 ? `${n} rendez-vous créés` : "Rendez-vous ajouté");
        return true;
      }
      let s, f;
      if (data.allDay) { const to = data.bTo && data.bTo >= data.bFrom ? data.bTo : data.bFrom; s = data.bFrom + "T00:00"; f = addDays(to, 1) + "T00:00"; }
      else {
        if (!data.bStart || !data.bEnd || data.bEnd <= data.bStart) { toast("L'heure de fin doit être après l'heure de début.", "err"); return false; }
        s = data.bFrom + "T" + data.bStart; f = data.bFrom + "T" + data.bEnd;
      }
      await v.put({
        ...(a || { t: "appt", kind: "bloc" }), kind: "bloc", bloc: data.bloc, titre: data.titre, allDay: !!data.allDay,
        start: s, end: f, repeat: !!data.repeat, repeatUntil: data.repeat ? data.repeatUntil : "", notes: data.bNotes,
        skip: data.repeat && a && a.start.slice(0, 10) === s.slice(0, 10) ? a.skip || [] : [],
      });
      toast(a ? "Plage modifiée" : "Plage bloquée ajoutée");
      return true;
    },
  });
}

async function deleteAppt(a, occ) {
  const v = app.vault;
  if (a.repeat && occ) {
    const which = await modal({
      title: "Supprimer une plage répétée",
      body: html`<p>Supprimer seulement le ${fmtDate(occ, { dow: true })} ou toute la série ?</p>`,
      actions: html`<span class="grow"></span><button type="button" class="btn ghost" data-close>Annuler</button><button class="btn" value="one">Cette date</button><button class="btn danger" value="all">Toute la série</button>`,
    });
    if (which === "one") { await v.put({ ...a, skip: [...new Set([...(a.skip || []), occ])] }); toast("Date retirée de la série"); return true; }
    if (which !== "all") return false;
  } else {
    const billed = a.kind !== "bloc" && invoicedApptIds(v).has(a.id);
    const msg = billed ? "Ce rendez-vous figure sur une facture. Le supprimer quand même ? (Pour un rendez-vous annulé, préférez le statut « Annulé ».)" : a.kind === "bloc" ? "Supprimer cette plage bloquée ?" : "Supprimer définitivement ce rendez-vous ? (Pour garder une trace, utilisez plutôt le statut « Annulé ».)";
    if (!(await confirmBox(msg, { danger: true, ok: "Supprimer" }))) return false;
  }
  await forgetAppt(a);
  await v.remove(a.id);
  toast("Supprimé");
  return true;
}

// ---------------------------------------------------------------- Détails
function mailHint(p) {
  if (!p) return "(confirmation, rappel 24 h avant)";
  const r = mailRecipient(p);
  return r ? `(confirmation, rappel 24 h avant – ${r.email})` : "– pas d'adresse e-mail dans la fiche";
}
function smsHint(p) {
  if (!p) return "(confirmation, rappel 24 h avant)";
  const r = smsRecipient(p);
  return r ? `(confirmation, rappel 24 h avant – ${fmtPhone(r.tel)})` : "– pas de numéro de portable dans la fiche";
}

export function apptDetails(a, occ = "") {
  if (!a) return;
  const v = app.vault, st = getSettings(v);
  const isBloc = a.kind === "bloc";
  const ev = occ && a.repeat ? { ...a, start: occ + a.start.slice(10), end: addDays(a.end.slice(0, 10), daysBetween(a.start, occ)) + a.end.slice(10) } : a;
  const p = v.get(a.patientId);
  const svc = serviceOf(st, a.service);
  const l = lieuOf(st, a.lieu);
  const cs = calState(a);
  const conn = getConn();
  const billed = invoicedApptIds(v).has(a.id);
  const phone = contactPhone(p);
  const when = ev.allDay
    ? `${fmtDate(ev.start.slice(0, 10), { dow: true })}${daysBetween(ev.start, ev.end) > 1 ? " → " + fmtDate(addDays(ev.end.slice(0, 10), -1), { dow: true }) : ""}`
    : `${fmtDate(ev.start.slice(0, 10), { dow: true })} · ${timeOf(ev.start)} – ${timeOf(ev.end)} (${fmtDuration(minutesBetween(ev.start, ev.end))})`;
  const calLine = !conn ? "" : cs === "ok" ? html`<span class="ok-t">${icon("check")} Dans le calendrier du Mac</span>` : cs === "error" ? html`<span class="t-err">${icon("alert")} Envoi au calendrier impossible${a.cal && a.cal.err ? ` (${a.cal.err})` : ""} – nouvel essai automatique</span>` : html`<span class="muted">${icon("sync")} Envoi au calendrier du Mac en cours…</span>`;
  const STAT = [["confirme", "Confirmé"], ["termine", "Effectué"], ["absent", "Absent"], ["annule", "Annulé"], ["tardif", "Annulé < 24 h"]];
  return modal({
    title: isBloc ? a.titre || (BLOCS[a.bloc] || {}).nom || "Plage bloquée" : p ? fullName(p) : a.titre || "Rendez-vous",
    body: html`
      <dl class="kv">
        <dt>Quand</dt><dd>${when}${a.repeat ? html`<br><span class="small muted">Chaque semaine${a.repeatUntil ? " jusqu'au " + fmtDate(a.repeatUntil, { short: true }) : ""}</span>` : ""}</dd>
        ${isBloc ? html`<dt>Type</dt><dd>${(BLOCS[a.bloc] || {}).nom || ""}</dd>` : html`
          <dt>Prestation</dt><dd>${svc ? svc.nom : uni(a.univers).nom} ${uniChip(a.univers)}</dd>
          <dt>Statut</dt><dd>${statutPill(a.statut)}${billed ? html` <span class="pill" style="--c:#2e7d32">Facturé</span>` : ""}</dd>`}
        ${l ? html`<dt>Lieu</dt><dd>${l.nom}${lieuAdresse(l) ? html`<br><span class="small muted">${lieuAdresse(l)}</span>` : ""}</dd>` : ""}
        ${p && phone ? html`<dt>Téléphone</dt><dd><a href="tel:${phoneIntl(phone)}">${fmtPhone(phone)}</a></dd>` : ""}
        ${a.notes ? html`<dt>Remarque</dt><dd class="pre">${a.notes}</dd>` : ""}
        ${a.rappel ? html`<dt>Rappel</dt><dd class="small">Envoyé le ${fmtDate(a.rappel.date.slice(0, 10), { short: true })}${a.rappel.canal ? " (" + a.rappel.canal + ")" : ""}</dd>` : ""}
        ${a.selfCancel ? html`<dt>Annulation</dt><dd class="small">Annulé en ligne par le patient</dd>` : a.macCancel ? html`<dt>Calendrier</dt><dd class="small">Annulé depuis le calendrier du Mac</dd>` : a.macEdit ? html`<dt>Calendrier</dt><dd class="small">Horaire modifié depuis le Mac</dd>` : ""}
        ${a.selfResched ? html`<dt>Changement</dt><dd class="small">Déplacé en ligne par le patient le ${fmtDate(new Date(a.selfResched.at).toISOString().slice(0, 10), { short: true })} (ancien horaire : ${fmtDate(a.selfResched.from.slice(0, 10), { short: true })} à ${timeOf(a.selfResched.from)})</dd>` : ""}
        ${!isBloc && mailSettings(st).on ? html`<dt>E-mails</dt><dd class="small">${a.mail === false ? "Désactivés pour ce rendez-vous" : mailRecipient(p) ? html`Confirmation et rappel 24 h avant à ${mailRecipient(p).email}` : "Pas d'adresse e-mail dans la fiche"}</dd>` : ""}
        ${!isBloc && smsSettings(st).on ? html`<dt>SMS</dt><dd class="small">${a.sms === false ? "Désactivés pour ce rendez-vous" : smsRecipient(p) ? html`Confirmation et rappel 24 h avant au ${fmtPhone(smsRecipient(p).tel)}` : "Pas de numéro de portable dans la fiche"}</dd>` : ""}
      </dl>
      ${calLine ? html`<p class="small" style="margin-top:10px">${calLine}</p>` : ""}
      ${isBloc ? "" : html`<p class="small muted" style="margin:14px 0 6px">Changer le statut</p>
        <div class="row stat-row">${STAT.map(([k, t]) => html`<button type="button" class="btn xs ${a.statut === k ? "soft" : ""}" data-x="stat" data-s="${k}">${t}</button>`)}</div>`}`,
    actions: html`
      <button type="button" class="btn sm" data-x="edit">${icon("edit")} Modifier</button>
      ${isBloc ? "" : html`
        ${p ? html`<a class="btn sm" href="#/patient/${p.id}" data-close>${icon("user")} Fiche</a>` : ""}
        ${p ? html`<button type="button" class="btn sm" data-x="msg">${icon("msg")} Message</button>` : ""}
        ${p && !billed && !isCancelled(a) || a.statut === "tardif" && !billed ? html`<button type="button" class="btn sm" data-x="bill">${icon("invoice")} Facturer</button>` : ""}
        ${p && app.canMed() ? html`<button type="button" class="btn sm" data-x="cons">${icon("file")} Consultation</button>` : ""}
        <button type="button" class="btn sm" data-x="copy">${icon("copy")} Reprogrammer</button>`}
      <span class="grow"></span>
      <button type="button" class="btn sm ghost t-err" data-x="del">${icon("trash")}</button>`,
    onOpen: (d, close) => {
      if (a.selfResched && !a.selfResched.seen) markSeen(a.id).catch(() => {});
      d.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-x]");
        if (!b) return;
        const x = b.dataset.x;
        try {
          if (x === "stat") {
            const cur = v.get(a.id);
            const s = b.dataset.s;
            await v.put({ ...cur, statut: s });
            toast(`Statut : ${STATUTS[s].nom}`);
            close();
            if (s === "tardif" && !billed && p && Number(st.facturation.tardifPct) > 0) {
              if (await confirmBox(`Facturer l'annulation tardive (${st.facturation.tardifPct} % du tarif) ?`, { ok: "Préparer la facture" })) {
                const { newInvoice } = await import("./invoices.js");
                newInvoice({ patientId: p.id, apptIds: [a.id], tardif: true });
              }
            }
            return;
          }
          if (x === "edit") { close(); openApptForm({ id: a.id, occ }); return; }
          if (x === "msg") { close(); const { openComposer } = await import("./messages.js"); openComposer({ patient: p, appt: a, template: a.start.slice(0, 10) > today() ? "rappel" : "nouvelles" }); return; }
          if (x === "bill") { close(); const { newInvoice } = await import("./invoices.js"); newInvoice({ patientId: p.id, apptIds: [a.id], tardif: a.statut === "tardif" }); return; }
          if (x === "cons") { close(); const { openConsultForm } = await import("./medical.js"); openConsultForm(null, { patientId: p.id, apptId: a.id, date: a.start, univers: a.univers }); return; }
          if (x === "copy") {
            close();
            const nd = addDays(a.start.slice(0, 10), 7);
            openApptForm({ patientId: a.patientId, service: a.service, lieu: a.lieu, start: nd + a.start.slice(10) });
            return;
          }
          if (x === "del") { if (await deleteAppt(a, occ)) close(); }
        } catch (err) { toast(err.message || String(err), "err"); }
      });
    },
  });
}

function extDetails(e) {
  if (!e) return;
  const when = e.allDay ? fmtDate(e.start.slice(0, 10), { dow: true }) : `${fmtDate(e.start.slice(0, 10), { dow: true })} · ${timeOf(e.start)} – ${timeOf(e.end)}`;
  modal({
    title: e.summary || "Occupé",
    body: html`<dl class="kv">
      <dt>Quand</dt><dd>${when}</dd>
      <dt>Calendrier</dt><dd>${e.calName || ""}</dd>
      ${e.location ? html`<dt>Lieu</dt><dd>${e.location}</dd>` : ""}
      ${e.description ? html`<dt>Notes</dt><dd class="pre small">${e.description.slice(0, 600)}</dd>` : ""}
    </dl><p class="small muted" style="margin-top:12px">Événement d'un autre calendrier du Mac : il se modifie dans l'app Calendrier.</p>`,
  });
}

export { A as agendaState };
