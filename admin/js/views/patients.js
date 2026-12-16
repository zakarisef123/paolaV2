// Patients : liste, fiche, formulaire, documents.
import { html, icon, toast, formModal, confirmBox, chf, sel, chk, downloadBlob, openBlob, shareFile, emptyState, esc } from "../ui.js";
import { app } from "../state.js";
import {
  fullName, sortName, searchText, norm, UNIVERS, SOURCES, getSettings, lieuNom, apptsOf, nextAppt, lastAppt, patientBalance,
  invTotals, invStatus, fmtPhone, phoneIntl, waLink, mailLink, contactPhone, contactEmail, isCancelled, serviceOf, uni,
} from "../model.js";
import { fmtDate, fmtDT, ageText, age, today, timeOf, relDay } from "../dates.js";
import { uniChip, statutPill, invPill, avatar } from "../components.js";
import { toCSV, phoneNat } from "../lib/csv.js";
import { medTabs, MED } from "./medical.js";
import { openApptForm, apptDetails } from "./agenda.js";
import { newInvoice } from "./invoices.js";
import { openComposer } from "./messages.js";
import { openTaskForm } from "./tasks.js";

const L = { q: "", f: "actifs", u: "", sort: "nom" };

// ---------------------------------------------------------------- Liste
export default {
  title: "Patients",
  deps: ["patient", "appt", "invoice"],
  render() {
    const v = app.vault;
    const n = norm(L.q);
    let list = v.all("patient").filter((p) => (L.f === "archives" ? p.archive : L.f === "tous" ? true : !p.archive));
    if (L.u) list = list.filter((p) => (p.univers || []).includes(L.u));
    if (n) list = list.filter((p) => searchText(p).includes(n));
    const rows = list.map((p) => ({ p, last: lastAppt(v, p.id), next: nextAppt(v, p.id), bal: patientBalance(v, p.id) }));
    const by = {
      nom: (a, b) => (sortName(a.p) < sortName(b.p) ? -1 : 1),
      recent: (a, b) => ((b.last && b.last.start) || "").localeCompare((a.last && a.last.start) || ""),
      prochain: (a, b) => ((a.next && a.next.start) || "9").localeCompare((b.next && b.next.start) || "9"),
      solde: (a, b) => b.bal - a.bal,
    };
    rows.sort(by[L.sort] || by.nom);
    const total = v.all("patient").filter((p) => !p.archive).length;
    return html`
      <div class="toolbar">
        <input type="search" placeholder="Rechercher (nom, téléphone, e-mail…)" value="${L.q}" data-input="search" aria-label="Rechercher un patient">
        <div class="seg">
          ${[["actifs", "Actifs"], ["tous", "Tous"], ["archives", "Archivés"]].map(([k, t]) => html`<button type="button" class="${L.f === k ? "on" : ""}" data-act="filter" data-f="${k}">${t}</button>`)}
        </div>
        <select data-change="uni" aria-label="Accompagnement">
          <option value="">Tous les accompagnements</option>
          ${Object.entries(UNIVERS).filter(([k]) => k !== "autre" && k !== "urgence").map(([k, u]) => html`<option value="${k}"${sel(L.u, k)}>${u.nom}</option>`)}
        </select>
        <select data-change="sort" aria-label="Trier">
          ${[["nom", "Trier par nom"], ["recent", "Dernière visite"], ["prochain", "Prochain rendez-vous"], ["solde", "Solde dû"]].map(([k, t]) => html`<option value="${k}"${sel(L.sort, k)}>${t}</option>`)}
        </select>
        <span class="grow"></span>
        <button class="btn ghost sm hide-m" data-act="export">${icon("download")} Exporter</button>
        <button class="btn primary" data-act="new">${icon("plus")} Nouveau patient</button>
      </div>
      <div class="card flush">
        ${rows.length ? html`<div class="tbl-wrap"><table class="tbl cards">
          <thead><tr><th>Patient</th><th class="hide-m">Contact</th><th class="hide-m">Accompagnement</th><th class="hide-m">Dernière visite</th><th>Prochain RDV</th><th class="num">Solde dû</th></tr></thead>
          <tbody>${rows.map(({ p, last, next, bal }) => html`<tr class="click" data-act="open" data-id="${p.id}">
            <td><div class="row" style="flex-wrap:nowrap">${avatar(p)}<div style="min-width:0"><b>${fullName(p)}</b>${p.archive ? html` <span class="pill">archivé</span>` : ""}<div class="small muted">${p.naissance ? ageText(p.naissance) : ""}${p.representant && p.representant.nom ? ` · ${p.representant.nom}` : ""}</div></div></div></td>
            <td class="hide-m small">${fmtPhone(contactPhone(p))}<div class="muted">${contactEmail(p)}</div></td>
            <td class="hide-m"><div class="tags">${(p.univers || []).map(uniChip)}</div></td>
            <td class="hide-m small">${last ? fmtDate(last.start, { short: true }) : html`<span class="faint">–</span>`}</td>
            <td class="small">${next ? html`${relDay(next.start)} ${timeOf(next.start)}` : html`<span class="faint">–</span>`}</td>
            <td class="num">${bal > 0 ? html`<b style="color:var(--err)">${chf(bal)}</b>` : html`<span class="faint">–</span>`}</td>
          </tr>`)}</tbody></table></div>`
        : emptyState(total ? "Aucun patient ne correspond à la recherche." : "Aucun patient pour l'instant.", html`<button class="btn primary" data-act="new">${icon("plus")} Ajouter un patient</button>`)}
      </div>
      <p class="muted small" style="margin-top:10px">${rows.length} patient${rows.length > 1 ? "s" : ""} affiché${rows.length > 1 ? "s" : ""} · ${total} actif${total > 1 ? "s" : ""}</p>`;
  },
  actions: {
    search: (el) => { L.q = el.value; app.refresh(); setTimeout(() => { const i = document.querySelector('[data-input="search"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 0); },
    filter: (el) => { L.f = el.dataset.f; app.refresh(); },
    uni: (el) => { L.u = el.value; app.refresh(); },
    sort: (el) => { L.sort = el.value; app.refresh(); },
    open: (el) => app.go(`#/patient/${el.dataset.id}`),
    new: async () => { const p = await openPatientForm(null); if (p) app.go(`#/patient/${p.id}`); },
    export: () => exportPatients(),
  },
};

function exportPatients() {
  const st = getSettings(app.vault);
  const rows = app.vault.all("patient").sort((a, b) => (sortName(a) < sortName(b) ? -1 : 1));
  const csv = toCSV(rows, [
    { h: "Nom", v: (p) => p.nom }, { h: "Prénom", v: (p) => p.prenom }, { h: "Naissance", v: (p) => p.naissance },
    { h: "Téléphone", v: (p) => phoneNat(p.tel) }, { h: "E-mail", v: (p) => p.email },
    { h: "Rue", v: (p) => (p.adresse || {}).rue }, { h: "N°", v: (p) => (p.adresse || {}).no }, { h: "NPA", v: (p) => (p.adresse || {}).npa }, { h: "Localité", v: (p) => (p.adresse || {}).localite },
    { h: "Représentant", v: (p) => (p.representant || {}).nom }, { h: "Assurance", v: (p) => p.assurance },
    { h: "Accompagnements", v: (p) => (p.univers || []).map((u) => UNIVERS[u] ? UNIVERS[u].court : u).join(", ") },
    { h: "Lieu", v: (p) => lieuNom(st, p.lieu) }, { h: "Source", v: (p) => p.source }, { h: "Archivé", v: (p) => (p.archive ? "oui" : "") },
  ]);
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `patients-${today()}.csv`);
}

// ---------------------------------------------------------------- Formulaire
export function openPatientForm(p, prefill = {}) {
  const st = getSettings(app.vault);
  const x = p || { univers: [], adresse: { pays: "CH" }, canal: "whatsapp", consentement: false, ...prefill };
  const a = x.adresse || {};
  const r = x.representant || {};
  return formModal({
    title: p ? `Modifier – ${fullName(p)}` : "Nouveau patient",
    wide: true,
    body: html`
      <fieldset><legend>Identité</legend><div class="fgrid c4">
        <label class="f span2">Prénom<input name="prenom" required value="${x.prenom || ""}" autocomplete="off"></label>
        <label class="f span2">Nom<input name="nom" required value="${x.nom || ""}" autocomplete="off"></label>
        <label class="f span2">Date de naissance<input type="date" name="naissance" value="${x.naissance || ""}" max="${today()}"></label>
        <label class="f span2">Sexe<select name="sexe"><option value="">–</option><option value="F"${sel(x.sexe, "F")}>Féminin</option><option value="M"${sel(x.sexe, "M")}>Masculin</option><option value="X"${sel(x.sexe, "X")}>Autre</option></select></label>
      </div></fieldset>
      <fieldset><legend>Contact</legend><div class="fgrid c4">
        <label class="f span2">Téléphone<input type="tel" name="tel" value="${x.tel || ""}" placeholder="079 123 45 67" autocomplete="off"></label>
        <label class="f span2">E-mail<input type="email" name="email" value="${x.email || ""}" autocomplete="off"></label>
        <label class="f span2">Contact préféré<select name="canal">${[["whatsapp", "WhatsApp"], ["sms", "SMS"], ["email", "E-mail"], ["tel", "Téléphone"]].map(([k, t]) => html`<option value="${k}"${sel(x.canal, k)}>${t}</option>`)}</select></label>
        <label class="f span2">Lieu habituel<select name="lieu"><option value="">–</option>${st.lieux.map((l) => html`<option value="${l.id}"${sel(x.lieu, l.id)}>${l.nom}</option>`)}</select></label>
        <label class="f span3">Rue<input name="a_rue" value="${a.rue || ""}" autocomplete="off"></label>
        <label class="f">N°<input name="a_no" value="${a.no || ""}" autocomplete="off"></label>
        <label class="f">NPA<input name="a_npa" value="${a.npa || ""}" inputmode="numeric" autocomplete="off"></label>
        <label class="f span2">Localité<input name="a_localite" value="${a.localite || ""}" autocomplete="off"></label>
        <label class="f">Pays<input name="a_pays" value="${a.pays || "CH"}" maxlength="2" autocomplete="off"></label>
      </div></fieldset>
      <fieldset><legend>Représentant légal (enfant)</legend><div class="fgrid c4">
        <label class="f span2">Nom et prénom<input name="r_nom" value="${r.nom || ""}" autocomplete="off"></label>
        <label class="f span2">Lien<input name="r_lien" value="${r.lien || ""}" placeholder="mère, père…" autocomplete="off"></label>
        <label class="f span2">Téléphone<input type="tel" name="r_tel" value="${r.tel || ""}" autocomplete="off"></label>
        <label class="f span2">E-mail<input type="email" name="r_email" value="${r.email || ""}" autocomplete="off"></label>
      </div><p class="hint">Si renseigné, les factures sont adressées au représentant légal.</p></fieldset>
      <fieldset><legend>Assurance complémentaire</legend><div class="fgrid c3">
        <label class="f">Assurance<input name="assurance" value="${x.assurance || ""}" autocomplete="off"></label>
        <label class="f">N° d'assuré·e<input name="numeroAssure" value="${x.numeroAssure || ""}" autocomplete="off"></label>
        <label class="f">N° AVS (facultatif)<input name="avs" value="${x.avs || ""}" placeholder="756.xxxx.xxxx.xx" autocomplete="off"></label>
      </div></fieldset>
      <fieldset><legend>Suivi</legend>
        <div class="checks">${Object.entries(UNIVERS).filter(([k]) => k !== "autre" && k !== "urgence").map(([k, u]) => html`<label class="check"><input type="checkbox" name="univers" value="${k}" data-type="list"${chk((x.univers || []).includes(k))}> ${u.nom}</label>`)}</div>
        <div class="fgrid">
          <label class="f">Comment m'a-t-il/elle connue ?<select name="source"><option value="">–</option>${SOURCES.map((s) => html`<option${sel(x.source, s)}>${s}</option>`)}</select></label>
          <label class="f">Étiquettes<input name="tags" value="${x.tags || ""}" placeholder="ex. : famille Dupont, prioritaire"></label>
        </div>
        <label class="f">Notes administratives<textarea name="notes" rows="2" placeholder="Informations pratiques (pas de données médicales ici)">${x.notes || ""}</textarea></label>
        <label class="check"><input type="checkbox" name="consentement"${chk(x.consentement)}> Consentement au traitement des données recueilli (LPD)</label>
      </fieldset>`,
    onSubmit: async (d) => {
      const dup = !p && app.vault.all("patient").find((o) => norm(o.prenom) === norm(d.prenom) && norm(o.nom) === norm(d.nom) && (!d.naissance || !o.naissance || o.naissance === d.naissance));
      if (dup && !(await confirmBox(`Un patient « ${fullName(dup)} » existe déjà${dup.naissance ? " (né·e le " + fmtDate(dup.naissance, { short: true }) + ")" : ""}. Créer quand même un nouveau dossier ?`, { ok: "Créer quand même" }))) return false;
      const rec = {
        ...(p || { t: "patient" }),
        prenom: d.prenom, nom: d.nom, naissance: d.naissance, sexe: d.sexe, tel: d.tel, email: d.email, canal: d.canal, lieu: d.lieu,
        adresse: { rue: d.a_rue, no: d.a_no, npa: d.a_npa, localite: d.a_localite, pays: (d.a_pays || "CH").toUpperCase() },
        representant: d.r_nom || d.r_tel || d.r_email ? { nom: d.r_nom, lien: d.r_lien, tel: d.r_tel, email: d.r_email } : null,
        assurance: d.assurance, numeroAssure: d.numeroAssure, avs: d.avs,
        univers: d.univers || [], source: d.source, tags: d.tags, notes: d.notes,
        consentement: d.consentement, consentementDate: d.consentement ? (x.consentementDate || today()) : "",
      };
      const saved = await app.vault.put(rec);
      toast(p ? "Fiche mise à jour" : "Patient ajouté");
      return saved;
    },
  });
}

// ---------------------------------------------------------------- Fiche patient
const TABS = [
  ["resume", "Résumé", "user"],
  ["dossier", "Dossier", "file", true],
  ["consultations", "Consultations", "edit", true],
  ["programme", "Programme", "star", true],
  ["rdv", "Rendez-vous", "cal"],
  ["factures", "Factures", "invoice"],
  ["documents", "Documents", "upload"],
];

export const patientView = {
  navId: "patients",
  title: (args) => { const p = app.vault && app.vault.get(args[0]); return p ? fullName(p) : "Patient"; },
  render(args) {
    const v = app.vault;
    const p = v.get(args[0]);
    if (!p || p.t !== "patient") return emptyState("Ce patient n'existe pas ou a été supprimé.", html`<a class="btn" href="#/patients">Retour aux patients</a>`);
    const tab = args[1] || "resume";
    const med = app.canMed();
    const tabs = TABS.filter((t) => !t[3] || med);
    const phone = contactPhone(p), email = contactEmail(p);
    const bal = patientBalance(v, p.id);
    return html`
      <div class="phead">
        ${avatar(p)}
        <div class="grow" style="min-width:0">
          <h2>${fullName(p)} ${p.archive ? html`<span class="pill">archivé</span>` : ""}</h2>
          <div class="meta">
            ${p.naissance ? html`<span>${ageText(p.naissance)} · ${fmtDate(p.naissance, { short: true })}</span>` : ""}
            ${phone ? html`<span>${fmtPhone(phone)}</span>` : ""}
            ${email ? html`<span>${email}</span>` : ""}
            ${bal > 0 ? html`<span style="color:var(--err)">Solde dû ${chf(bal)}</span>` : ""}
          </div>
          <div class="tags" style="margin-top:6px">${(p.univers || []).map(uniChip)}${p.tags ? String(p.tags).split(",").filter((t) => t.trim()).map((t) => html`<span class="chip o">${t.trim()}</span>`) : ""}</div>
        </div>
        <div class="row">
          ${phone ? html`<a class="btn sm" href="tel:${phoneIntl(phone)}" title="Appeler">${icon("phone")}</a><a class="btn sm" href="${waLink(phone)}" target="_blank" rel="noopener" title="WhatsApp">${icon("wa")}</a>` : ""}
          <button class="btn sm" data-act="msg">${icon("msg")}<span class="hide-m">Message</span></button>
          <button class="btn sm" data-act="edit">${icon("edit")}<span class="hide-m">Modifier</span></button>
          <button class="btn sm primary" data-act="rdv">${icon("plus")} RDV</button>
          <button class="btn sm" data-act="more" aria-label="Autres actions">${icon("more")}</button>
        </div>
      </div>
      <nav class="tabs">${tabs.map(([k, t, ic]) => html`<a href="#/patient/${p.id}/${k}" class="${tab === k ? "on" : ""}">${icon(ic)}${t}</a>`)}</nav>
      ${renderTab(tab, p)}`;
  },
  actions: {
    edit: async (el) => { const p = cur(); if (p) await openPatientForm(p); },
    rdv: () => openApptForm({ patientId: cur().id }),
    msg: () => openComposer({ patient: cur() }),
    more: () => moreActions(cur()),
    "appt-open": (el) => apptDetails(app.vault.get(el.dataset.id)),
    "inv-open": (el) => app.go(`#/facture/${el.dataset.id}`),
    "new-invoice": () => newInvoice({ patientId: cur().id }),
    "new-task": () => openTaskForm(null, { patientId: cur().id }),
    "doc-upload": () => uploadDoc(cur()),
    "doc-open": (el) => openDoc(el.dataset.id, false),
    "doc-share": (el) => openDoc(el.dataset.id, true),
    "doc-del": (el) => deleteDoc(el.dataset.id),
    "fam-add": () => addFamily(cur()),
    "fam-del": async (el) => { const p = cur(); await app.vault.put({ ...p, famille: (p.famille || []).filter((x) => x !== el.dataset.id) }); },
    ...MED.actions,
  },
};
const cur = () => app.vault.get(location.hash.split("/")[2]);

function renderTab(tab, p) {
  if (["dossier", "consultations", "programme"].includes(tab)) return app.canMed() ? medTabs(tab, p) : "";
  if (tab === "rdv") return tabRdv(p);
  if (tab === "factures") return tabFactures(p);
  if (tab === "documents") return tabDocs(p);
  return tabResume(p);
}

function tabResume(p) {
  const v = app.vault, st = getSettings(v);
  const a = p.adresse || {}, r = p.representant || {};
  const appts = apptsOf(v, p.id);
  const t = today();
  const upcoming = appts.filter((x) => x.start.slice(0, 10) >= t && !isCancelled(x)).slice(0, 4);
  const past = appts.filter((x) => x.start.slice(0, 10) < t || x.statut === "termine");
  const tasks = v.all("task").filter((x) => x.patientId === p.id && !x.fait);
  const fam = (p.famille || []).map((id) => v.get(id)).filter(Boolean);
  const lastCons = app.canMed() ? v.all("consult").filter((c) => c.patientId === p.id).sort((x, y) => (x.date < y.date ? 1 : -1))[0] : null;
  return html`<div class="grid g-main">
    <div class="card">
      <header><h2>Coordonnées</h2></header>
      <dl class="kv">
        <dt>Téléphone</dt><dd>${p.tel ? html`<a href="tel:${phoneIntl(p.tel)}">${fmtPhone(p.tel)}</a>` : "–"}</dd>
        <dt>E-mail</dt><dd>${p.email ? html`<a href="mailto:${p.email}">${p.email}</a>` : "–"}</dd>
        <dt>Adresse</dt><dd>${a.rue || a.localite ? html`${a.rue || ""} ${a.no || ""}<br>${a.npa || ""} ${a.localite || ""}${a.pays && a.pays !== "CH" ? " (" + a.pays + ")" : ""}` : "–"}</dd>
        <dt>Contact préféré</dt><dd>${{ whatsapp: "WhatsApp", sms: "SMS", email: "E-mail", tel: "Téléphone" }[p.canal] || "–"}</dd>
        ${r.nom ? html`<dt>Représentant</dt><dd>${r.nom}${r.lien ? ` (${r.lien})` : ""}${r.tel ? html`<br><a href="tel:${phoneIntl(r.tel)}">${fmtPhone(r.tel)}</a>` : ""}${r.email ? html`<br>${r.email}` : ""}</dd>` : ""}
        <dt>Assurance</dt><dd>${p.assurance || "–"}${p.numeroAssure ? ` · n° ${p.numeroAssure}` : ""}</dd>
        ${p.avs ? html`<dt>N° AVS</dt><dd>${p.avs}</dd>` : ""}
        <dt>Lieu habituel</dt><dd>${lieuNom(st, p.lieu) || "–"}</dd>
        <dt>Connu·e via</dt><dd>${p.source || "–"}</dd>
        <dt>Consentement LPD</dt><dd>${p.consentement ? `oui${p.consentementDate ? " – " + fmtDate(p.consentementDate, { short: true }) : ""}` : html`<span style="color:var(--warn)">non renseigné</span>`}</dd>
        <dt>Dossier créé</dt><dd>${p.createdAt ? fmtDate(new Date(p.createdAt).toISOString().slice(0, 10), { short: true }) : "–"}</dd>
      </dl>
      ${p.notes ? html`<hr class="sep"><p class="small muted">Notes administratives</p><p class="pre">${p.notes}</p>` : ""}
      <hr class="sep">
      <div class="card-h"><h3>Famille</h3><button class="btn xs" data-act="fam-add">${icon("plus")} Lier</button></div>
      ${fam.length ? html`<ul class="list">${fam.map((f) => html`<li class="li"><a class="grow" href="#/patient/${f.id}">${fullName(f)}</a><span class="small muted">${f.naissance ? ageText(f.naissance) : ""}</span><button class="ib" data-act="fam-del" data-id="${f.id}" aria-label="Retirer">${icon("x")}</button></li>`)}</ul>` : html`<p class="small muted">Aucun lien familial.</p>`}
    </div>
    <div class="stack">
      <div class="card">
        <header><h2>Prochains rendez-vous</h2><button class="btn xs" data-act="rdv">${icon("plus")} RDV</button></header>
        ${upcoming.length ? html`<ul class="list">${upcoming.map((x) => apptLi(x))}</ul>` : html`<p class="small muted">Aucun rendez-vous à venir.</p>`}
        <p class="small muted" style="margin-top:8px">${past.length} rendez-vous passé${past.length > 1 ? "s" : ""}.</p>
      </div>
      ${lastCons ? html`<div class="card"><header><h2>Dernière consultation</h2><a class="btn xs" href="#/patient/${p.id}/consultations">Voir</a></header>
        <p class="small muted">${fmtDate(lastCons.date.slice(0, 10))}</p><p>${lastCons.motif || ""}</p>
        ${(lastCons.prescriptions || []).filter((x) => x.remede).length ? html`<ul class="rx">${lastCons.prescriptions.filter((x) => x.remede).map((x) => html`<li><b>${x.remede} ${x.puissance || ""}</b> ${x.posologie ? "– " + x.posologie : ""}</li>`)}</ul>` : ""}
        ${lastCons.suivi ? html`<p class="small" style="margin-top:8px">Prochain contrôle conseillé : <b>${lastCons.suivi}</b></p>` : ""}</div>` : ""}
      <div class="card">
        <header><h2>Tâches</h2><button class="btn xs" data-act="new-task">${icon("plus")} Tâche</button></header>
        ${tasks.length ? html`<ul class="list">${tasks.map((x) => html`<li class="li"><span class="grow">${x.titre}</span><span class="small muted">${x.echeance ? fmtDate(x.echeance, { short: true }) : ""}</span></li>`)}</ul>` : html`<p class="small muted">Aucune tâche.</p>`}
      </div>
    </div>
  </div>`;
}

export function apptLi(x, showPatient = false) {
  const st = getSettings(app.vault);
  const svc = serviceOf(st, x.service);
  const u = uni(x.univers);
  const p = showPatient ? app.vault.get(x.patientId) : null;
  return html`<li class="li click" data-act="appt-open" data-id="${x.id}" style="cursor:pointer">
    <span class="bar" style="--c:${u.c}"></span>
    <div class="time">${timeOf(x.start)}<small>${relDay(x.start)}</small></div>
    <div class="grow"><div class="t">${showPatient ? (p ? fullName(p) : x.titre || "") : svc ? svc.nom : u.nom}</div><div class="s">${showPatient && svc ? svc.nom + " · " : ""}${lieuNom(st, x.lieu)}</div></div>
    ${statutPill(x.statut)}
  </li>`;
}

function tabRdv(p) {
  const appts = apptsOf(app.vault, p.id).slice().reverse();
  const done = appts.filter((a) => a.statut === "termine").length;
  const abs = appts.filter((a) => a.statut === "absent" || a.statut === "tardif").length;
  return html`<div class="card">
    <header><h2>Rendez-vous</h2><span class="small muted">${done} effectué${done > 1 ? "s" : ""} · ${abs} absence${abs > 1 ? "s" : ""} / annulation${abs > 1 ? "s" : ""} tardive${abs > 1 ? "s" : ""}</span><button class="btn sm primary" data-act="rdv">${icon("plus")} Nouveau</button></header>
    ${appts.length ? html`<ul class="list">${appts.map((x) => apptLi(x))}</ul>` : emptyState("Aucun rendez-vous.")}
  </div>`;
}

function tabFactures(p) {
  const invs = app.vault.all("invoice").filter((i) => i.patientId === p.id).sort((a, b) => ((b.date || "") < (a.date || "") ? -1 : 1));
  const bal = patientBalance(app.vault, p.id);
  return html`<div class="card flush">
    <header><h2>Factures</h2>${bal > 0 ? html`<span class="pill" style="--c:var(--err)">Solde dû ${chf(bal)}</span>` : ""}<button class="btn sm primary" data-act="new-invoice">${icon("plus")} Facturer</button></header>
    ${invs.length ? html`<div class="tbl-wrap"><table class="tbl cards"><thead><tr><th>N°</th><th>Date</th><th class="num">Montant</th><th class="num hide-m">Payé</th><th>Statut</th></tr></thead><tbody>
      ${invs.map((i) => { const t = invTotals(i); return html`<tr class="click" data-act="inv-open" data-id="${i.id}"><td><b>${i.numero || "Brouillon"}</b></td><td class="small">${i.date ? fmtDate(i.date, { short: true }) : ""}</td><td class="num">${chf(t.total)}</td><td class="num hide-m">${chf(t.paid)}</td><td>${invPill(invStatus(i))}</td></tr>`; })}
    </tbody></table></div>` : html`<div style="padding:0 18px 16px">${emptyState("Aucune facture.")}</div>`}
  </div>`;
}

// ---------------------------------------------------------------- Documents chiffrés
function tabDocs(p) {
  const v = app.vault;
  const docs = [...v.all("doc"), ...(app.canMed() ? v.all("mdoc") : [])].filter((d) => d.patientId === p.id).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return html`<div class="card">
    <header><h2>Documents</h2><button class="btn sm primary" data-act="doc-upload">${icon("upload")} Ajouter</button></header>
    <p class="small muted">Rapports, analyses, bilans, courriers… Les fichiers sont chiffrés sur cet appareil avant l'envoi (4 Mo maximum par fichier).</p>
    ${docs.length ? html`<ul class="list">${docs.map((d) => html`<li class="li">
      ${icon("file")}
      <div class="grow"><div class="t">${d.nom}</div><div class="s">${d.categorie || ""}${d.t === "mdoc" ? " · confidentiel" : ""} · ${fmtSize(d.taille)} · ${d.date ? fmtDate(d.date, { short: true }) : ""}</div></div>
      <button class="btn xs" data-act="doc-open" data-id="${d.id}">${icon("eye")}<span class="hide-m">Ouvrir</span></button>
      <button class="btn xs" data-act="doc-share" data-id="${d.id}" aria-label="Télécharger">${icon("download")}</button>
      <button class="ib" data-act="doc-del" data-id="${d.id}" aria-label="Supprimer">${icon("trash")}</button>
    </li>`)}</ul>` : emptyState("Aucun document.")}
  </div>`;
}
const fmtSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " Mo" : Math.max(1, Math.round((n || 0) / 1024)) + " Ko");

export async function shrinkImage(file) {
  if (!/^image\/(jpeg|png|webp|heic)/.test(file.type) || file.size < 2_500_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch { return file; }
}

function uploadDoc(p) {
  const med = app.canMed();
  return formModal({
    title: "Ajouter un document",
    submit: "Chiffrer et envoyer",
    body: html`
      <label class="f">Fichier<input type="file" name="file" required accept=".pdf,image/*,.doc,.docx,.txt,.xls,.xlsx"></label>
      <label class="f">Catégorie<select name="categorie">${["Rapport médical", "Analyse / bilan", "Courrier", "Questionnaire", "Ordonnance", "Facture / assurance", "Autre"].map((c) => html`<option>${c}</option>`)}</select></label>
      ${med ? html`<label class="check"><input type="checkbox" name="medical" checked> Document médical confidentiel (invisible pour l'accès « gestion »)</label>` : ""}`,
    onSubmit: async (d, form) => {
      let file = form.querySelector("input[type=file]").files[0];
      if (!file) return false;
      if (!navigator.onLine) { toast("Connexion internet nécessaire pour envoyer un fichier.", "err"); return false; }
      file = await shrinkImage(file);
      if (file.size > 4_000_000) { toast("Fichier trop volumineux (4 Mo au maximum).", "err"); return false; }
      const isMed = med && d.medical;
      const fileId = app.vault.newId(isMed ? "mdoc" : "doc").replace(/(m\.)?(mdoc|doc)-/, (m0, m1) => (m1 || "") + "file-");
      await app.vault.putFile(fileId, new Uint8Array(await file.arrayBuffer()));
      await app.vault.put({ t: isMed ? "mdoc" : "doc", patientId: p.id, nom: file.name, mime: file.type || "application/octet-stream", taille: file.size, fileId, categorie: d.categorie, date: today() });
      toast("Document ajouté (chiffré)");
      return true;
    },
  });
}

async function openDoc(id, download) {
  const d = app.vault.get(id);
  if (!d) return;
  toast("Déchiffrement…", "info", 1200);
  const blob = app.vault.getFile(d.fileId).then((bytes) => new Blob([bytes], { type: d.mime || "application/octet-stream" }));
  if (download) await shareFile(await blob, d.nom);
  else await openBlob(blob, d.nom);
}

async function deleteDoc(id) {
  const d = app.vault.get(id);
  if (!d || !(await confirmBox(`Supprimer définitivement « ${d.nom} » ?`, { danger: true, ok: "Supprimer" }))) return;
  await app.vault.deleteFile(d.fileId).catch(() => {});
  await app.vault.remove(id);
  toast("Document supprimé");
}

async function addFamily(p) {
  const others = app.vault.all("patient").filter((x) => x.id !== p.id && !(p.famille || []).includes(x.id)).sort((a, b) => (sortName(a) < sortName(b) ? -1 : 1));
  await formModal({
    title: "Lier un membre de la famille",
    submit: "Lier",
    body: html`<label class="f">Patient<select name="id" required><option value="">Choisir…</option>${others.map((o) => html`<option value="${o.id}">${fullName(o)}${o.naissance ? " (" + ageText(o.naissance) + ")" : ""}</option>`)}</select></label>`,
    onSubmit: async (d) => {
      if (!d.id) return false;
      const o = app.vault.get(d.id);
      await app.vault.putMany([{ ...p, famille: [...new Set([...(p.famille || []), d.id])] }, { ...o, famille: [...new Set([...(o.famille || []), p.id])] }]);
      return true;
    },
  });
}

async function moreActions(p) {
  const { modal } = await import("../ui.js");
  modal({
    title: fullName(p),
    cls: "sheet",
    body: html`<div class="menu-list">
      <button type="button" data-close data-m="invoice">${icon("invoice")}<span>Créer une facture</span></button>
      <button type="button" data-close data-m="task">${icon("tasks")}<span>Ajouter une tâche</span></button>
      <button type="button" data-close data-m="export">${icon("download")}<span>Exporter la fiche (droit d'accès LPD)</span></button>
      <button type="button" data-close data-m="archive">${icon("lock")}<span>${p.archive ? "Réactiver le dossier" : "Archiver le dossier"}</span></button>
      <button type="button" data-close data-m="delete" style="color:var(--err)">${icon("trash")}<span>Supprimer définitivement</span></button>
    </div>`,
    onOpen: (d) => d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-m]");
      if (!b) return;
      const m = b.dataset.m;
      setTimeout(async () => {
        if (m === "invoice") newInvoice({ patientId: p.id });
        if (m === "task") openTaskForm(null, { patientId: p.id });
        if (m === "export") exportOne(p);
        if (m === "archive") { await app.vault.put({ ...p, archive: !p.archive }); toast(p.archive ? "Dossier réactivé" : "Dossier archivé"); }
        if (m === "delete") deletePatient(p);
      }, 30);
    }),
  });
}

function exportOne(p) {
  const v = app.vault;
  const data = {
    exporte_le: new Date().toISOString(), patient: p,
    rendez_vous: apptsOf(v, p.id),
    factures: v.all("invoice").filter((i) => i.patientId === p.id),
    ...(app.canMed() ? {
      dossier: v.get("m.dos-" + p.id) || null,
      consultations: v.all("consult").filter((c) => c.patientId === p.id),
      programmes: v.all("programme").filter((c) => c.patientId === p.id),
      agenda_sommeil: v.all("sleep").filter((c) => c.patientId === p.id),
      isi: v.all("isi").filter((c) => c.patientId === p.id),
    } : {}),
  };
  const clean = JSON.parse(JSON.stringify(data, (k, val) => (k === "_u" || k === "_by" || k === "cal" ? undefined : val)));
  downloadBlob(new Blob([JSON.stringify(clean, null, 2)], { type: "application/json" }), `dossier-${norm(p.nom)}-${norm(p.prenom)}.json`.replace(/\s+/g, "-"));
  toast("Fiche exportée. À conserver en lieu sûr.", "info");
}

async function deletePatient(p) {
  const v = app.vault;
  const invs = v.all("invoice").filter((i) => i.patientId === p.id && i.numero);
  if (invs.length) {
    toast("Ce patient a des factures émises (à conserver 10 ans) : archivez plutôt le dossier.", "err", 6000);
    return;
  }
  if (!(await confirmBox(`Supprimer définitivement ${fullName(p)} et tout son dossier (rendez-vous, consultations, documents) ? Cette action est irréversible.`, { danger: true, ok: "Supprimer définitivement" }))) return;
  const { forgetAppt } = await import("../calsync.js");
  const related = [
    ...v.all("appt"), ...v.all("invoice"), ...v.all("task"), ...v.all("doc"),
    ...(app.canMed() ? [...v.all("consult"), ...v.all("programme"), ...v.all("sleep"), ...v.all("isi"), ...v.all("mdoc")] : []),
  ].filter((x) => x.patientId === p.id);
  for (const x of related) {
    if (x.t === "appt") await forgetAppt(x);
    if (x.fileId) await v.deleteFile(x.fileId).catch(() => {});
    await v.remove(x.id);
  }
  if (app.canMed() && v.get("m.dos-" + p.id)) await v.remove("m.dos-" + p.id);
  await v.remove(p.id);
  toast("Patient supprimé");
  app.go("#/patients");
}

export { esc };
