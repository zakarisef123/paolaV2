// Aujourd'hui : la journée en un coup d'œil (rendez-vous, changements faits par les patients,
// rendez-vous à clôturer, tâches, factures à faire et à suivre).
import { html, icon, toast, chf, emptyState } from "../ui.js";
import { app } from "../state.js";
import { getSettings, fullName, isCancelled, invStatus, invTotals, serviceOf, lieuNom, uni, BLOCS, STATUTS } from "../model.js";
import { today, addDays, fmtDate, timeOf, nowLocal, weekStart, DAYS } from "../dates.js";
import { ownEvents, apptDetails, openApptForm } from "./agenda.js";
import { apptLi } from "./patients.js";
import { unbilledAppts, newInvoice } from "./invoices.js";
import { openTaskForm, taskLi, toggleTask } from "./tasks.js";
import { selfReschedList, markSeen, reschedText, mailSettings, notifyState } from "../notify.js";
import { getConn, calState } from "../calsync.js";

function greeting() {
  const h = +nowLocal().slice(11, 13);
  return h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir";
}

function dayList(d) {
  const evs = ownEvents(d, addDays(d, 1)).filter((e) => e.kind === "bloc" || !isCancelled(e));
  if (!evs.length) return "";
  const st = getSettings(app.vault);
  return html`<ul class="list">${evs.map((e) => e.kind === "bloc"
    ? html`<li class="li click" data-act="appt-open" data-id="${e.id}" data-occ="${e.occ || ""}" style="cursor:pointer">
        <span class="bar" style="--c:#9aa1a8"></span>
        <div class="time">${e.allDay ? "Jour" : timeOf(e.start)}<small>${e.allDay ? "" : timeOf(e.end)}</small></div>
        <div class="grow"><div class="t">${e.titre || (BLOCS[e.bloc] || {}).nom || "Plage bloquée"}</div><div class="s">${lieuNom(st, e.lieu) || "Plage bloquée"}</div></div>
      </li>`
    : apptLi(e, true))}</ul>`;
}

// Rendez-vous passés encore « prévus » : à marquer effectués ou absents.
function toClose() {
  const now = nowLocal(), from = addDays(today(), -21) + "T00:00";
  return app.vault.all("appt").filter((a) => a.kind !== "bloc" && a.end <= now && a.start >= from && (a.statut === "prevu" || a.statut === "confirme"))
    .sort((a, b) => (a.start < b.start ? 1 : -1));
}

export default {
  title: "Aujourd'hui",
  deps: ["appt", "patient", "invoice", "task", "settings", "calconn", "calpriv"],
  render() {
    const v = app.vault, st = getSettings(v);
    const d = today(), tmr = addDays(d, 1);
    const todays = ownEvents(d, tmr).filter((e) => e.kind !== "bloc" && !isCancelled(e));
    const ws = weekStart(d);
    const week = ownEvents(ws, addDays(ws, 7)).filter((e) => e.kind !== "bloc" && !isCancelled(e));
    const unb = unbilledAppts();
    const unbAmount = unb.reduce((s, a) => { const x = serviceOf(st, a.service); return s + (x ? Number(x.prix) || 0 : 0); }, 0);
    const late = v.all("invoice").filter((i) => invStatus(i) === "retard");
    const open = v.all("invoice").filter((i) => ["emise", "partielle", "retard"].includes(invStatus(i)));
    const due = open.reduce((s, i) => s + invTotals(i).solde, 0);
    const tasks = v.all("task").filter((t) => !t.fait && (!t.echeance || t.echeance <= addDays(d, 2)))
      .sort((a, b) => (a.echeance || "9") < (b.echeance || "9") ? -1 : 1).slice(0, 8);
    const resched = selfReschedList();
    const close = toClose();
    const m = mailSettings(st);
    const ns = notifyState();
    const conn = getConn();
    const calErr = conn ? v.all("appt").filter((a) => a.start >= d && calState(a) === "error").length : 0;
    const alerts = [];
    if (m.on && ns.result && (ns.result.errors || []).length) alerts.push(html`<div class="note err">${icon("alert")}<span>Un e-mail automatique n'a pas pu partir : ${ns.result.errors[0]}. <a href="#/parametres/emails">Vérifier les réglages</a></span></div>`);
    if (m.on && ns.error) alerts.push(html`<div class="note warn">${icon("alert")}<span>E-mails automatiques : le serveur n'a pas répondu (${ns.error}). Nouvel essai automatique.</span></div>`);
    if (calErr) alerts.push(html`<div class="note warn">${icon("alert")}<span>${calErr} rendez-vous n'ont pas pu être envoyés au calendrier du Mac. <a href="#/parametres/calendrier">Voir le calendrier</a></span></div>`);
    const name = (app.user.name || "").split(" ")[0];

    return html`
      <div class="pagehead"><h2>${greeting()} ${name}</h2><span class="muted">${fmtDate(d, { dow: true })}</span>
        <span class="grow"></span>
        <button class="btn sm" data-act="new-task">${icon("tasks")} Tâche</button>
        <button class="btn sm primary" data-act="new-rdv">${icon("plus")} Rendez-vous</button>
      </div>
      ${alerts.length ? html`<div class="stack" style="margin-bottom:14px">${alerts}</div>` : ""}
      <div class="kpis">
        <a class="kpi" href="#/agenda"><span>Rendez-vous aujourd'hui</span><b>${todays.length}</b><small>${todays.length ? `Premier à ${timeOf(todays[0].start)}` : "Journée libre"}</small></a>
        <a class="kpi" href="#/agenda"><span>Cette semaine</span><b>${week.length}</b><small>${DAYS[1]} au ${DAYS[0]}</small></a>
        <a class="kpi" href="#/factures?f=afacturer"><span>À facturer</span><b>${unb.length}</b><small>${unb.length ? "env. " + chf(unbAmount) : "Tout est facturé"}</small></a>
        <a class="kpi ${late.length ? "alert" : ""}" href="#/factures?f=apayer"><span>À encaisser</span><b>${chf(due)}</b><small>${late.length ? `${late.length} facture${late.length > 1 ? "s" : ""} en retard` : `${open.length} facture${open.length > 1 ? "s" : ""} ouverte${open.length > 1 ? "s" : ""}`}</small></a>
      </div>
      <div class="grid g-main">
        <div class="stack">
          ${resched.length ? html`<div class="card hl">
            <header><h2>${icon("sync")} Changements faits par les patients</h2></header>
            <ul class="list">${resched.map((a) => { const p = v.get(a.patientId); return html`<li class="li">
              <div class="grow"><div class="t">${fullName(p)}</div><div class="s">${reschedText(a)}</div></div>
              <button class="btn xs" data-act="appt-open" data-id="${a.id}">Voir</button>
              <button class="btn xs soft" data-act="seen" data-id="${a.id}">${icon("check")} Vu</button></li>`; })}</ul>
          </div>` : ""}
          <div class="card">
            <header><h2>Aujourd'hui</h2><a class="btn sm ghost" href="#/agenda">${icon("cal")} Agenda</a></header>
            ${dayList(d) || emptyState("Aucun rendez-vous aujourd'hui.")}
          </div>
          <div class="card">
            <header><h2>Demain</h2><span class="small muted">${fmtDate(tmr, { dow: true, noYear: true })}</span></header>
            ${dayList(tmr) || emptyState("Aucun rendez-vous demain.")}
          </div>
          ${close.length ? html`<div class="card">
            <header><h2>Rendez-vous à clôturer</h2><span class="small muted">Passés, encore « prévus »</span>
              ${close.length > 1 ? html`<button class="btn xs" data-act="close-all">${icon("check")} Tout marquer effectué</button>` : ""}</header>
            <ul class="list">${close.slice(0, 12).map((a) => { const p = v.get(a.patientId); const s = serviceOf(st, a.service); return html`<li class="li">
              <span class="bar" style="--c:${uni(a.univers).c}"></span>
              <div class="grow"><div class="t">${fullName(p)}</div><div class="s">${fmtDate(a.start, { short: true })} ${timeOf(a.start)} · ${s ? s.nom : uni(a.univers).nom}</div></div>
              <button class="btn xs" data-act="mark" data-id="${a.id}" data-s="termine">${icon("check")} Effectué</button>
              <button class="btn xs ghost" data-act="mark" data-id="${a.id}" data-s="absent">Absent</button></li>`; })}</ul>
          </div>` : ""}
        </div>
        <div class="stack">
          <div class="card">
            <header><h2>Tâches</h2><a class="btn sm ghost" href="#/taches">Toutes</a></header>
            ${tasks.length ? html`<ul class="list">${tasks.map((t) => taskLi(t))}</ul>` : emptyState("Rien d'urgent.", html`<button class="btn sm" data-act="new-task">${icon("plus")} Ajouter une tâche</button>`)}
          </div>
          <div class="card">
            <header><h2>Factures</h2><a class="btn sm ghost" href="#/factures">Toutes</a></header>
            ${unb.length ? html`<div class="note" style="margin-bottom:10px">${icon("invoice")}<span><b>${unb.length}</b> rendez-vous à facturer. <a href="#/factures?f=afacturer">Préparer les factures</a></span></div>` : ""}
            ${late.length ? html`<ul class="list">${late.slice(0, 6).map((i) => { const p = v.get(i.patientId); return html`<li><a class="li" href="#/facture/${i.id}">
              <div class="grow"><div class="t">${i.numero} · ${fullName(p)}</div><div class="s">Échéance ${fmtDate(i.echeance, { short: true })}</div></div>
              <b class="num" style="color:var(--err)">${chf(invTotals(i).solde)}</b></a></li>`; })}</ul>` : !unb.length ? emptyState("Aucune facture en retard.") : ""}
          </div>
        </div>
      </div>`;
  },
  actions: {
    "appt-open": (el) => apptDetails(app.vault.get(el.dataset.id), el.dataset.occ || ""),
    "new-rdv": () => openApptForm({}),
    "new-task": () => openTaskForm(null),
    seen: async (el) => { await markSeen(el.dataset.id); },
    mark: async (el) => {
      const a = app.vault.get(el.dataset.id);
      if (!a) return;
      await app.vault.put({ ...a, statut: el.dataset.s });
      toast(`${fullName(app.vault.get(a.patientId))} : ${STATUTS[el.dataset.s].nom.toLowerCase()}`);
    },
    "close-all": async () => {
      const list = toClose();
      await app.vault.putMany(list.map((a) => ({ ...a, statut: "termine" })));
      toast(`${list.length} rendez-vous marqués effectués`);
    },
    "task-toggle": (el) => toggleTask(el.dataset.id),
    "task-open": (el) => openTaskForm(app.vault.get(el.dataset.id)),
    bill: (el) => newInvoice({ patientId: el.dataset.id }),
  },
};
