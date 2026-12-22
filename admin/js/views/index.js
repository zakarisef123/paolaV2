// Registre des écrans, menu, ajout rapide et recherche globale.
import { html, icon, modal } from "../ui.js";
import { app } from "../state.js";
import { fullName, norm, searchText, invTotals, invStatus, INV_STATUTS } from "../model.js";
import { fmtDate } from "../dates.js";
import today from "./today.js";
import agenda, { openApptForm } from "./agenda.js";
import patients, { patientView, openPatientForm } from "./patients.js";
import invoices, { invoiceView, newInvoice } from "./invoices.js";
import finances, { openExpenseForm, openIncomeForm } from "./finances.js";
import tasks, { openTaskForm } from "./tasks.js";
import messages from "./messages.js";
import settings from "./settings.js";

export const VIEWS = {
  today, agenda, patients, patient: patientView, factures: invoices, facture: invoiceView,
  finances, taches: tasks, messages, parametres: settings,
};

export const NAV = [
  { id: "today", label: "Aujourd'hui", icon: "home", tab: true },
  { id: "agenda", label: "Agenda", icon: "cal", tab: true },
  { id: "patients", label: "Patients", icon: "users", tab: true },
  { id: "factures", label: "Factures", icon: "invoice", tab: true, badge: () => app.vault.all("invoice").filter((i) => invStatus(i) === "retard").length },
  { id: "finances", label: "Finances", icon: "chart" },
  { id: "taches", label: "Tâches", icon: "tasks", badge: () => app.vault.all("task").filter((t) => !t.fait && t.echeance && t.echeance <= new Date().toISOString().slice(0, 10)).length },
  { id: "messages", label: "Messages types", icon: "msg" },
  { id: "parametres", label: "Paramètres", icon: "gear" },
];

export function quickAdd() {
  modal({
    title: "Nouveau",
    body: html`<div class="qa">
      <button type="button" data-close data-q="appt">${icon("cal")} Rendez-vous</button>
      <button type="button" data-close data-q="patient">${icon("user")} Patient</button>
      <button type="button" data-close data-q="invoice">${icon("invoice")} Facture</button>
      <button type="button" data-close data-q="task">${icon("tasks")} Tâche</button>
      <button type="button" data-close data-q="income">${icon("money")} Encaissement</button>
      <button type="button" data-close data-q="expense">${icon("money")} Dépense</button>
      <button type="button" data-close data-q="block">${icon("clock")} Plage bloquée</button>
    </div>`,
    onOpen: (d) => d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-q]");
      if (!b) return;
      const q = b.dataset.q;
      setTimeout(() => {
        if (q === "appt") openApptForm({});
        if (q === "block") openApptForm({ kind: "bloc" });
        if (q === "patient") openPatientForm(null).then((p) => p && app.go(`#/patient/${p.id}`));
        if (q === "invoice") newInvoice({});
        if (q === "task") openTaskForm(null);
        if (q === "expense") openExpenseForm(null);
        if (q === "income") openIncomeForm(null);
      }, 30);
    }),
  });
}

export function globalSearch(q) {
  const n = norm(q);
  const v = app.vault;
  const pats = v.all("patient").filter((p) => searchText(p).includes(n)).slice(0, 8);
  const invs = v.all("invoice").filter((i) => (i.numero || "").includes(q.trim())).slice(0, 5);
  if (!pats.length && !invs.length) return html`<p class="muted small" style="padding:8px 10px">Aucun résultat.</p>`;
  return html`
    ${pats.length ? html`<h4>Patients</h4>${pats.map((p) => html`<a href="#/patient/${p.id}">${icon("user")}<span>${fullName(p)}${p.archive ? " (archivé)" : ""}<br><small>${[p.naissance ? fmtDate(p.naissance, { short: true }) : "", p.tel, p.email].filter(Boolean).join(" · ")}</small></span></a>`)}` : ""}
    ${invs.length ? html`<h4>Factures</h4>${invs.map((i) => {
      const p = v.get(i.patientId);
      return html`<a href="#/facture/${i.id}">${icon("invoice")}<span>${i.numero} – ${fullName(p)}<br><small>${INV_STATUTS[invStatus(i)].nom} · CHF ${invTotals(i).total.toFixed(2)}</small></span></a>`;
    })}` : ""}`;
}
