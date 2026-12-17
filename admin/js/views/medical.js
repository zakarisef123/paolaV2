// Dossier médical : anamnèse, consultations et prescriptions, programmes (Barkley, coaching en sommeil),
// agenda du sommeil et questionnaire ISI. Visible seulement avec l'accès « médical ».
import { html, icon, toast, formModal, confirmBox, chk, sel, emptyState, openBlob } from "../ui.js";
import { app } from "../state.js";
import {
  fullName, getSettings, UNIVERS, uni, PROGRAMMES, ISI_ITEMS, isiBand, sleepCalc, sleepWindowAdvice, apptsOf, serviceOf, norm,
} from "../model.js";
import { today, fmtDate, fmtDT, nowLocal, addMonths, addDays, fmtDuration, timeOf, minOfDay } from "../dates.js";
import { prescriptionPdf } from "../lib/docpdf.js";
import { chart } from "../lib/charts.js";
import { uniChip } from "../components.js";

const pid = () => decodeURIComponent(location.hash.split("/")[2] || "");
export const dosId = (patientId) => "m.dos-" + patientId;
const byDate = (a, b) => ((a.date || "") < (b.date || "") ? -1 : (a.date || "") > (b.date || "") ? 1 : 0);
export const consultsOf = (patientId) => app.vault.all("consult").filter((c) => c.patientId === patientId).sort(byDate).reverse();
const sleepOf = (patientId) => app.vault.all("sleep").filter((x) => x.patientId === patientId).sort(byDate);
const isiOf = (patientId) => app.vault.all("isi").filter((x) => x.patientId === patientId).sort(byDate);

const DOS_FIELDS = [
  ["motif", "Motif de consultation et attentes", 3],
  ["histoire", "Histoire et contexte", 4],
  ["atcdPerso", "Antécédents personnels", 3],
  ["atcdFam", "Antécédents familiaux", 2],
  ["traitements", "Traitements en cours (médicaments, compléments)", 2],
  ["allergies", "Allergies et intolérances", 2],
  ["vie", "Mode de vie (sommeil, alimentation, activité, travail)", 3],
  ["terrain", "Observations homéopathiques (terrain, modalités, désirs et aversions)", 4],
  ["enfant", "Situation de l'enfant (diagnostic, école, suivis en cours)", 3],
  ["notes", "Notes libres", 3],
];

// ---------------------------------------------------------------- Onglets
export function medTabs(tab, p) {
  const d = app.vault.get(dosId(p.id));
  const alert = d && d.alertes ? html`<div class="note warn" style="margin-bottom:14px">${icon("alert")}<span><b>Points d'attention :</b> ${d.alertes}</span></div>` : "";
  if (tab === "dossier") return html`${alert}${tabDossier(p, d)}`;
  if (tab === "consultations") return html`${alert}${tabConsults(p)}`;
  return tabProgramme(p);
}

function tabDossier(p, d) {
  const filled = d ? DOS_FIELDS.filter(([k]) => d[k]) : [];
  return html`<div class="card">
    <header><h2>Dossier médical</h2>${d ? html`<span class="small muted">Mis à jour le ${fmtDate(new Date(d._u || d.createdAt).toISOString().slice(0, 10), { short: true })}</span>` : ""}
      <button class="btn sm" data-act="dos-edit">${icon("edit")} ${d ? "Modifier" : "Compléter"}</button></header>
    ${d && (d.medecin || d.medecinTel) ? html`<dl class="kv" style="margin-bottom:14px"><dt>Médecin traitant</dt><dd>${d.medecin || ""}${d.medecinTel ? html` · <a href="tel:${d.medecinTel.replace(/[^\d+]/g, "")}">${d.medecinTel}</a>` : ""}</dd></dl>` : ""}
    ${filled.length ? filled.map(([k, label]) => html`<section class="dos-s"><h3>${label}</h3><p class="pre">${d[k]}</p></section>`)
      : emptyState("Le dossier n'est pas encore rempli.", html`<button class="btn primary" data-act="dos-edit">Compléter le dossier</button>`)}
  </div>`;
}

function openDossierForm(p) {
  const d = app.vault.get(dosId(p.id)) || { t: "dossier", id: dosId(p.id), patientId: p.id };
  return formModal({
    title: `Dossier médical – ${fullName(p)}`,
    wide: true,
    body: html`
      <label class="f">Points d'attention <small class="faint">(affichés en évidence)</small><input name="alertes" value="${d.alertes || ""}" placeholder="ex. : allergie à la pénicilline, grossesse, anticoagulants"></label>
      <div class="fgrid">
        <label class="f">Médecin traitant<input name="medecin" value="${d.medecin || ""}" autocomplete="off"></label>
        <label class="f">Téléphone du médecin<input type="tel" name="medecinTel" value="${d.medecinTel || ""}" autocomplete="off"></label>
      </div>
      ${DOS_FIELDS.map(([k, label, rows]) => html`<label class="f">${label}<textarea name="${k}" rows="${rows}">${d[k] || ""}</textarea></label>`)}`,
    onSubmit: async (data) => {
      await app.vault.put({ ...d, ...data });
      toast("Dossier enregistré");
      return true;
    },
  });
}

// ---------------------------------------------------------------- Consultations
function tabConsults(p) {
  const list = consultsOf(p.id);
  return html`<div class="card">
    <header><h2>Consultations</h2><span class="small muted">${list.length || ""}</span><button class="btn sm primary" data-act="cons-new">${icon("plus")} Nouvelle consultation</button></header>
    ${list.length ? html`<div class="tl">${list.map(consItem)}</div>` : emptyState("Aucune consultation notée pour l'instant.")}
  </div>`;
}

function consItem(c) {
  const u = uni(c.univers);
  const rx = (c.prescriptions || []).filter((r) => r.remede);
  return html`<article class="tl-item" style="--c:${u.c}">
    <div class="row">
      <h3>${fmtDate(c.date.slice(0, 10), { dow: true })}${timeOf(c.date) ? " · " + timeOf(c.date) : ""}</h3>
      ${uniChip(c.univers)}
      <span class="grow"></span>
      ${rx.length ? html`<button class="btn xs" data-act="cons-pdf" data-id="${c.id}">${icon("print")}<span class="hide-m">Prescription</span></button>` : ""}
      <button class="btn xs" data-act="cons-edit" data-id="${c.id}" aria-label="Modifier">${icon("edit")}</button>
    </div>
    ${c.motif ? html`<p style="margin:4px 0"><b>${c.motif}</b></p>` : ""}
    ${c.notes ? html`<p class="pre">${c.notes}</p>` : ""}
    ${c.analyse ? html`<p class="pre small muted">${c.analyse}</p>` : ""}
    ${rx.length ? html`<ul class="rx">${rx.map((r) => html`<li><b>${r.remede}${r.puissance ? " " + r.puissance : ""}</b>${[r.forme, r.posologie, r.duree && "pendant " + r.duree].filter(Boolean).length ? " – " + [r.forme, r.posologie, r.duree && "pendant " + r.duree].filter(Boolean).join(", ") : ""}</li>`)}</ul>` : ""}
    ${c.conseils ? html`<p class="small" style="margin-top:8px"><b>Conseils :</b> ${c.conseils}</p>` : ""}
    ${c.suivi ? html`<p class="small">Prochain contrôle conseillé : <b>${c.suivi}</b></p>` : ""}
  </article>`;
}

const POTENCES = ["4 CH", "5 CH", "7 CH", "9 CH", "12 CH", "15 CH", "30 CH", "200 K", "1000 K (MK)", "LM 1", "LM 2", "LM 3", "6 DH", "TM"];
const FORMES = ["granules", "globules", "dose", "gouttes", "comprimés", "pommade", "gel", "sirop", "suppositoires"];
const rxRow = (r = {}) => html`<tr data-rx>
  <td class="c-rem"><input data-k="remede" list="dl-rem" value="${r.remede || ""}" placeholder="Remède" aria-label="Remède" autocomplete="off"></td>
  <td class="c-pot"><input data-k="puissance" list="dl-pot" value="${r.puissance || ""}" placeholder="Puissance" aria-label="Puissance" autocomplete="off"></td>
  <td class="c-forme"><input data-k="forme" list="dl-forme" value="${r.forme || ""}" placeholder="Forme" aria-label="Forme" autocomplete="off"></td>
  <td class="c-poso"><input data-k="posologie" value="${r.posologie || ""}" placeholder="Posologie (ex. : 3 granules 3×/jour)" aria-label="Posologie" autocomplete="off"></td>
  <td class="c-dur"><input data-k="duree" value="${r.duree || ""}" placeholder="Durée" aria-label="Durée" autocomplete="off"></td>
  <td class="c-del"><button type="button" class="ib" data-rx-del aria-label="Retirer la ligne">${icon("x")}</button></td>
</tr>`;
const readRx = (form) => [...form.querySelectorAll("tr[data-rx]")].map((tr) => {
  const o = {};
  for (const i of tr.querySelectorAll("[data-k]")) o[i.dataset.k] = i.value.trim();
  return o;
}).filter((o) => o.remede);

export function openConsultForm(c, pre = {}) {
  const v = app.vault;
  const st = getSettings(v);
  const x = c || { t: "consult", univers: "homeo", date: nowLocal(), prescriptions: [], ...pre };
  const p = v.get(x.patientId);
  if (!p) return toast("Patient introuvable", "err");
  const appts = apptsOf(v, p.id).filter((a) => a.kind !== "bloc").slice(-15).reverse();
  if (!c && !x.apptId) { const t = appts.find((a) => a.start.slice(0, 10) === today()); if (t) { x.apptId = t.id; x.univers = t.univers || x.univers; } }
  const all = v.all("consult");
  const remedies = [...new Set(all.flatMap((k) => (k.prescriptions || []).map((r) => r.remede)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const last = consultsOf(p.id).find((k) => k.id !== x.id && (k.prescriptions || []).some((r) => r.remede));
  const rows = x.prescriptions && x.prescriptions.length ? x.prescriptions : [{}];
  return formModal({
    title: c ? `Consultation du ${fmtDate(c.date.slice(0, 10), { short: true })}` : `Consultation – ${fullName(p)}`,
    wide: true,
    body: html`
      <div class="fgrid c3">
        <label class="f">Date et heure<input type="datetime-local" name="date" required value="${x.date}"></label>
        <label class="f">Accompagnement<select name="univers">${Object.entries(UNIVERS).map(([k, u]) => html`<option value="${k}"${sel(x.univers, k)}>${u.nom}</option>`)}</select></label>
        <label class="f">Rendez-vous lié<select name="apptId"><option value="">–</option>${appts.map((a) => { const s = serviceOf(st, a.service); return html`<option value="${a.id}"${sel(x.apptId, a.id)}>${fmtDT(a.start)}${s ? " – " + s.nom : ""}</option>`; })}</select></label>
      </div>
      <label class="f">Motif / thème de la séance<input name="motif" value="${x.motif || ""}" autocomplete="off"></label>
      <label class="f">Observations et notes de séance<textarea name="notes" rows="7">${x.notes || ""}</textarea></label>
      <label class="f">Analyse / répertorisation<textarea name="analyse" rows="3">${x.analyse || ""}</textarea></label>
      <fieldset><legend>Prescription</legend>
        <table class="lines rx-lines"><thead><tr><th>Remède</th><th>Puissance</th><th>Forme</th><th>Posologie</th><th>Durée</th><th></th></tr></thead>
          <tbody>${rows.map(rxRow)}</tbody></table>
        <div class="row" style="margin:8px 0 10px">
          <button type="button" class="btn xs" data-rx-add>${icon("plus")} Ajouter une ligne</button>
          ${last ? html`<button type="button" class="btn xs ghost" data-rx-last>${icon("copy")} Reprendre la prescription du ${fmtDate(last.date.slice(0, 10), { short: true })}</button>` : ""}
        </div>
        <datalist id="dl-rem">${remedies.map((r) => html`<option value="${r}"></option>`)}</datalist>
        <datalist id="dl-pot">${POTENCES.map((r) => html`<option value="${r}"></option>`)}</datalist>
        <datalist id="dl-forme">${FORMES.map((r) => html`<option value="${r}"></option>`)}</datalist>
      </fieldset>
      <label class="f">Conseils donnés<textarea name="conseils" rows="2">${x.conseils || ""}</textarea></label>
      <label class="f">Prochain contrôle conseillé<input name="suivi" value="${x.suivi || ""}" placeholder="ex. : dans 4 à 6 semaines" autocomplete="off"></label>`,
    extra: c ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onOpen: (d) => {
      const tbody = d.querySelector(".rx-lines tbody");
      d.addEventListener("click", (e) => {
        if (e.target.closest("[data-rx-add]")) { tbody.insertAdjacentHTML("beforeend", String(rxRow({}))); tbody.lastElementChild.querySelector("input").focus(); }
        const del = e.target.closest("[data-rx-del]");
        if (del) { del.closest("tr").remove(); if (!tbody.children.length) tbody.insertAdjacentHTML("beforeend", String(rxRow({}))); }
        if (e.target.closest("[data-rx-last]") && last) {
          for (const tr of [...tbody.children]) if (![...tr.querySelectorAll("input")].some((i) => i.value.trim())) tr.remove();
          tbody.insertAdjacentHTML("beforeend", last.prescriptions.filter((r) => r.remede).map((r) => String(rxRow(r))).join(""));
        }
      });
    },
    onSubmit: async (data, form, close, val) => {
      if (val === "del") {
        if (!(await confirmBox("Supprimer définitivement cette consultation ?", { danger: true, ok: "Supprimer" }))) return false;
        await v.remove(c.id);
        toast("Consultation supprimée");
        return true;
      }
      const rec = { ...x, ...data, prescriptions: readRx(form) };
      await v.put(rec);
      toast(c ? "Consultation mise à jour" : "Consultation enregistrée");
      return true;
    },
  });
}

async function consPdf(id) {
  const c = app.vault.get(id);
  const p = c && app.vault.get(c.patientId);
  if (!c || !p) return;
  const blob = prescriptionPdf(c, p, getSettings(app.vault));
  await openBlob(blob, `prescription-${norm(p.nom).replace(/\s+/g, "-")}-${c.date.slice(0, 10)}.pdf`);
}

// ---------------------------------------------------------------- Programmes
function tabProgramme(p) {
  const v = app.vault;
  const progs = v.all("programme").filter((x) => x.patientId === p.id).sort((a, b) => ((b.debut || "") < (a.debut || "") ? -1 : 1));
  const tcci = progs.find((x) => x.kind === "tcci" && x.statut !== "termine") || progs.find((x) => x.kind === "tcci");
  const sleep = sleepOf(p.id), isi = isiOf(p.id);
  const starters = html`<button class="btn ${progs.length ? "xs" : "primary"}" data-act="prog-new" data-kind="barkley">${icon("plus")} Coaching parental TDAH</button><button class="btn ${progs.length ? "xs" : "primary"}" data-act="prog-new" data-kind="tcci">${icon("plus")} Coaching en sommeil</button>`;
  return html`
    ${progs.length ? progs.map(progCard) : html`<div class="card"><header><h2>Programmes</h2></header>${emptyState("Aucun programme pour ce patient.", html`<div class="row" style="justify-content:center">${starters}</div>`)}</div>`}
    ${progs.length ? html`<div class="row small" style="margin:12px 0"><span class="muted">Démarrer un autre programme :</span>${starters}</div>` : ""}
    ${tcci || sleep.length || isi.length ? sleepSection(tcci, sleep, isi) : ""}`;
}

const PSTAT = { cours: { nom: "En cours", c: "#1C75BB" }, termine: { nom: "Terminé", c: "#2e7d32" }, pause: { nom: "En pause", c: "#b7791f" }, arrete: { nom: "Interrompu", c: "#6b6f73" } };

function progCard(x) {
  const P = PROGRAMMES[x.kind] || PROGRAMMES.barkley;
  const steps = P.steps.map((nom, i) => ({ nom, ...((x.steps || [])[i] || {}) }));
  const done = steps.filter((s) => s.done).length;
  const lastDone = steps.filter((s) => s.done && s.date).map((s) => s.date).sort().pop();
  const bonus = x.bonus || {};
  const bonusDate = bonus.date || (lastDone && done === steps.length ? addMonths(lastDone, P.bonusMois) : "");
  const u = uni(P.univers);
  const ps = PSTAT[x.statut || "cours"] || PSTAT.cours;
  return html`<div class="card prog" style="--c:${u.c}">
    <header><h2>${P.nom}</h2><span class="pill" style="--c:${ps.c}">${ps.nom}</span><button class="btn xs" data-act="prog-edit" data-id="${x.id}">${icon("edit")}<span class="hide-m">Modifier</span></button></header>
    <p class="small muted">${x.debut ? `Débuté le ${fmtDate(x.debut)}` : ""} · ${done} / ${steps.length} étapes</p>
    <div class="progress" style="margin:8px 0 14px"><i style="width:${Math.round((done / steps.length) * 100)}%"></i></div>
    ${x.objectifs ? html`<p class="small"><b>Objectifs :</b> <span class="pre">${x.objectifs}</span></p>` : ""}
    <ol class="steps">
      ${steps.map((s, i) => html`<li class="${s.done ? "done" : ""}">
        <button type="button" class="n" data-act="prog-step" data-id="${x.id}" data-i="${i}" aria-label="${s.done ? "Marquer comme non faite" : "Marquer comme faite"} : étape ${i + 1}" aria-pressed="${s.done ? "true" : "false"}">${s.done ? icon("check") : i + 1}</button>
        <div class="grow"><b>${s.nom}</b>${s.date ? html`<div class="small muted">${fmtDate(s.date, { short: true })}</div>` : ""}${s.notes ? html`<div class="small pre">${s.notes}</div>` : ""}</div>
        <button type="button" class="ib" data-act="prog-step-edit" data-id="${x.id}" data-i="${i}" aria-label="Notes de l'étape ${i + 1}">${icon("edit")}</button>
      </li>`)}
      <li class="bonus ${bonus.done ? "done" : ""}">
        <span class="n">${icon("star")}</span>
        <div class="grow"><b>${P.bonus}</b><div class="small muted">${bonus.done ? `Effectuée${bonus.date ? " le " + fmtDate(bonus.date, { short: true }) : ""}` : bonusDate ? `À prévoir vers le ${fmtDate(bonusDate, { short: true })}` : "À planifier à la fin du programme"}</div></div>
        ${bonus.done ? "" : html`<button type="button" class="btn xs" data-act="prog-bonus" data-id="${x.id}">${icon("cal")}<span class="hide-m">Planifier</span></button>`}
        <button type="button" class="btn xs ghost" data-act="prog-bonus-done" data-id="${x.id}">${bonus.done ? "Annuler" : "Effectuée"}</button>
      </li>
    </ol>
    ${x.notes ? html`<hr class="sep"><p class="small pre">${x.notes}</p>` : ""}
  </div>`;
}

function openProgForm(x, kind, patientId) {
  const isNew = !x;
  const rec = x || { t: "programme", kind, patientId, debut: today(), statut: "cours", steps: [], bonus: {} };
  const P = PROGRAMMES[rec.kind];
  const f = rec.fenetre || {};
  return formModal({
    title: isNew ? `Démarrer : ${P.nom}` : P.nom,
    body: html`
      <div class="fgrid">
        <label class="f">Début<input type="date" name="debut" value="${rec.debut || ""}" required></label>
        <label class="f">Statut<select name="statut">${Object.entries(PSTAT).map(([k, s]) => html`<option value="${k}"${sel(rec.statut || "cours", k)}>${s.nom}</option>`)}</select></label>
      </div>
      ${rec.kind === "tcci" ? html`<fieldset><legend>Fenêtre de sommeil prescrite</legend><div class="fgrid keep2">
        <label class="f">Coucher<input type="time" name="f_coucher" value="${f.coucher || ""}"></label>
        <label class="f">Lever<input type="time" name="f_lever" value="${f.lever || ""}"></label></div></fieldset>` : ""}
      <label class="f">Objectifs<textarea name="objectifs" rows="3">${rec.objectifs || ""}</textarea></label>
      <label class="f">Notes<textarea name="notes" rows="3">${rec.notes || ""}</textarea></label>`,
    extra: isNew ? "" : html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>`,
    onSubmit: async (d, form, close, val) => {
      if (val === "del") {
        if (!(await confirmBox("Supprimer ce programme et son suivi d'étapes ?", { danger: true, ok: "Supprimer" }))) return false;
        await app.vault.remove(rec.id);
        return true;
      }
      const out = { ...rec, debut: d.debut, statut: d.statut, objectifs: d.objectifs, notes: d.notes };
      if (rec.kind === "tcci") {
        const hist = rec.fenetres || [];
        const nf = { coucher: d.f_coucher, lever: d.f_lever };
        if (nf.coucher && nf.lever && (nf.coucher !== f.coucher || nf.lever !== f.lever)) out.fenetres = [...hist, { ...nf, date: today() }];
        out.fenetre = nf;
      }
      await app.vault.put(out);
      toast(isNew ? "Programme démarré" : "Programme mis à jour");
      return true;
    },
  });
}

async function toggleStep(id, i) {
  const x = app.vault.get(id);
  if (!x) return;
  const steps = [...(x.steps || [])];
  const s = { ...(steps[i] || {}) };
  s.done = !s.done;
  if (s.done && !s.date) s.date = today();
  steps[i] = s;
  for (let k = 0; k < steps.length; k++) if (!steps[k]) steps[k] = {};
  const P = PROGRAMMES[x.kind];
  const allDone = P.steps.every((_, k) => steps[k] && steps[k].done);
  await app.vault.put({ ...x, steps });
  if (allDone && s.done) toast(`Programme complet ! Pensez à la ${P.bonus.toLowerCase()}.`, "info", 5000);
}

function editStep(id, i) {
  const x = app.vault.get(id);
  const P = PROGRAMMES[x.kind];
  const s = (x.steps || [])[i] || {};
  return formModal({
    title: `Étape ${i + 1} – ${P.steps[i]}`,
    body: html`
      <label class="check"><input type="checkbox" name="done"${chk(s.done)}> Étape faite</label>
      <label class="f">Date<input type="date" name="date" value="${s.date || ""}"></label>
      <label class="f">Notes de l'étape<textarea name="notes" rows="5">${s.notes || ""}</textarea></label>`,
    onSubmit: async (d) => {
      const cur = app.vault.get(id);
      const steps = [...(cur.steps || [])];
      for (let k = 0; k <= i; k++) if (!steps[k]) steps[k] = {};
      steps[i] = { done: d.done, date: d.date || (d.done ? today() : ""), notes: d.notes };
      await app.vault.put({ ...cur, steps });
      return true;
    },
  });
}

async function planBonus(id) {
  const x = app.vault.get(id);
  const P = PROGRAMMES[x.kind];
  const steps = x.steps || [];
  const lastDone = steps.filter((s) => s && s.done && s.date).map((s) => s.date).sort().pop() || today();
  const date = (x.bonus && x.bonus.date) || addMonths(lastDone, P.bonusMois);
  const { openApptForm } = await import("./agenda.js");
  openApptForm({ patientId: x.patientId, service: x.kind === "tcci" ? "t-bonus" : "c-bonus", date: date < today() ? today() : date });
}

async function bonusDone(id) {
  const x = app.vault.get(id);
  const b = x.bonus || {};
  await app.vault.put({ ...x, bonus: b.done ? { ...b, done: false } : { ...b, done: true, date: b.date && b.date <= today() ? b.date : today() } });
}

// ---------------------------------------------------------------- Sommeil (coaching en sommeil)
function sleepSection(prog, sleep, isi) {
  const adv = sleepWindowAdvice(sleep);
  const last7 = sleep.slice(-7).map(sleepCalc).filter(Boolean);
  const avg = (k) => (last7.length ? last7.reduce((s, x) => s + x[k], 0) / last7.length : null);
  const f = prog && prog.fenetre;
  const fdur = f && f.coucher && f.lever ? ((minOfDay("2000-01-01T" + f.lever) - minOfDay("2000-01-01T" + f.coucher) + 1440) % 1440) : 0;
  const recent = sleep.slice(-21);
  const lastIsi = isi[isi.length - 1];
  const band = lastIsi ? isiBand(lastIsi.score) : null;
  const tc = uni("tcci").c;
  return html`<div class="grid g2" style="margin-top:16px">
    <div class="card">
      <header><h2>Agenda du sommeil</h2><button class="btn sm primary" data-act="sleep-new">${icon("plus")} Nuit</button></header>
      ${last7.length ? html`<div class="mini-kpis">
        <div><span>Sommeil moyen</span><b>${fmtDuration(avg("tst"))}</b></div>
        <div><span>Temps au lit</span><b>${fmtDuration(avg("tib"))}</b></div>
        <div><span>Efficacité</span><b>${Math.round(avg("se"))} %</b></div>
      </div><p class="xs faint" style="margin-top:-4px">Moyennes des ${last7.length} dernières nuits notées.</p>` : ""}
      ${prog ? html`<p class="small">${f && f.coucher && f.lever ? html`Fenêtre de sommeil prescrite : <b>${f.coucher} → ${f.lever}</b> (${fmtDuration(fdur)})` : html`<span class="muted">Aucune fenêtre de sommeil définie.</span>`} <button class="link" data-act="prog-edit" data-id="${prog.id}">${f && f.coucher ? "Ajuster" : "Définir"}</button></p>` : ""}
      ${sleep.length ? html`<div class="note ${adv.delta < 0 ? "warn" : ""}" style="margin-bottom:12px">${icon("info")}<span>${adv.text}${adv.n >= 5 ? ` Moyenne : ${Math.round(adv.se)} % sur ${adv.n} nuits.` : ""}</span></div>` : ""}
      ${recent.length >= 2 ? chart({
        type: "line", title: "Efficacité du sommeil par nuit", height: 190,
        labels: recent.map((e) => fmtDate(e.date, { short: true }).slice(0, 5)),
        longLabels: recent.map((e) => "Nuit du " + fmtDate(e.date, { short: true })),
        series: [{ name: "Efficacité", color: tc, values: recent.map((e) => { const c = sleepCalc(e); return c ? Math.round(c.se) : null; }) }],
        yMin: 50, yMax: 100, fmt: (v) => v + " %", tick: (v) => v + " %",
        refs: [{ v: 85, label: "85 %" }, { v: 90, label: "90 %" }],
      }) : ""}
      ${sleep.length ? html`<div class="tbl-wrap" style="margin-top:8px"><table class="tbl cards sleep-t"><thead><tr><th>Nuit du</th><th>Au lit</th><th class="num">Sommeil</th><th class="num">Efficacité</th><th class="num hide-m">Qualité</th></tr></thead><tbody>
        ${sleep.slice(-14).reverse().map((e) => { const c = sleepCalc(e); return html`<tr class="click" data-act="sleep-edit" data-id="${e.id}"><td>${fmtDate(e.date, { short: true })}</td><td class="small">${e.coucher || "?"} → ${e.lever || "?"}</td><td class="num">${c ? fmtDuration(c.tst) : "–"}</td><td class="num hide-m">${c ? Math.round(c.se) + " %" : "–"}</td><td class="num hide-m">${e.qualite ? e.qualite + " / 5" : "–"}</td></tr>`; })}
      </tbody></table></div>` : emptyState("Aucune nuit notée.")}
    </div>
    <div class="card">
      <header><h2>Sévérité de l'insomnie (ISI)</h2><button class="btn sm" data-act="isi-new">${icon("plus")} Questionnaire</button></header>
      ${lastIsi ? html`<div class="isi-score" style="--c:${band.c}"><b>${lastIsi.score}</b><span>/ 28</span><div><strong>${band.nom}</strong><small>${fmtDate(lastIsi.date)}</small></div></div>` : emptyState("Aucun questionnaire ISI pour l'instant.")}
      ${isi.length >= 2 ? chart({
        type: "line", title: "Évolution du score ISI", height: 170,
        labels: isi.map((e) => fmtDate(e.date, { short: true }).slice(0, 5)),
        longLabels: isi.map((e) => fmtDate(e.date, { short: true })),
        series: [{ name: "Score ISI", color: tc, values: isi.map((e) => e.score) }],
        yMin: 0, yMax: 28, refs: [{ v: 8, label: "8" }, { v: 15, label: "15 : seuil clinique" }],
      }) : ""}
      ${isi.length ? html`<ul class="list" style="margin-top:8px">${isi.slice().reverse().map((e) => { const b = isiBand(e.score); return html`<li class="li click" data-act="isi-edit" data-id="${e.id}" style="cursor:pointer"><span class="dot" style="--c:${b.c}"></span><span class="grow">${fmtDate(e.date, { short: true })}<span class="small muted"> · ${b.nom}</span></span><b class="num">${e.score}</b></li>`; })}</ul>` : ""}
      <p class="xs faint" style="margin-top:10px">0–7 : pas d'insomnie · 8–14 : sub-clinique · 15–21 : modérée · 22–28 : sévère.</p>
    </div>
  </div>`;
}

function openSleepForm(e, patientId) {
  const x = e || { t: "sleep", patientId, date: addDays(today(), -1) };
  return formModal({
    title: e ? `Nuit du ${fmtDate(e.date, { short: true })}` : "Ajouter une nuit",
    body: html`
      <div class="fgrid c4 keep2">
        <label class="f span2">Nuit du<input type="date" name="date" required value="${x.date}" max="${today()}"></label>
        <label class="f span2">Qualité ressentie<select name="qualite"><option value="">–</option>${[1, 2, 3, 4, 5].map((n) => html`<option value="${n}"${sel(x.qualite, n)}>${n} – ${["très mauvaise", "mauvaise", "moyenne", "bonne", "très bonne"][n - 1]}</option>`)}</select></label>
        <label class="f">Couché à<input type="time" name="coucher" required value="${x.coucher || ""}"></label>
        <label class="f">Lumière éteinte<input type="time" name="extinction" value="${x.extinction || ""}"></label>
        <label class="f">Endormi en (min)<input type="number" name="latence" min="0" max="600" inputmode="numeric" data-type="number" value="${x.latence ?? ""}"></label>
        <label class="f">Réveils (nombre)<input type="number" name="reveils" min="0" max="50" inputmode="numeric" data-type="number" value="${x.reveils ?? ""}"></label>
        <label class="f">Éveillé la nuit (min)<input type="number" name="waso" min="0" max="900" inputmode="numeric" data-type="number" value="${x.waso ?? ""}"></label>
        <label class="f">Réveil final<input type="time" name="reveil" value="${x.reveil || ""}"></label>
        <label class="f">Levé à<input type="time" name="lever" required value="${x.lever || ""}"></label>
        <label class="f">Sieste (min)<input type="number" name="sieste" min="0" max="600" inputmode="numeric" data-type="number" value="${x.sieste ?? ""}"></label>
      </div>
      <label class="f">Médicament ou aide au sommeil<input name="medic" value="${x.medic || ""}" autocomplete="off"></label>
      <label class="f">Remarques<textarea name="notes" rows="2">${x.notes || ""}</textarea></label>
      <p class="note" data-calc>${icon("moon")}<span></span></p>`,
    extra: e ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onOpen: (d) => {
      const out = d.querySelector("[data-calc] span");
      const upd = () => {
        const g = (n) => d.querySelector(`[name=${n}]`).value;
        const c = sleepCalc({ coucher: g("coucher"), lever: g("lever"), extinction: g("extinction"), reveil: g("reveil"), latence: g("latence"), waso: g("waso") });
        out.textContent = c ? `Temps au lit ${fmtDuration(c.tib)} · sommeil ${fmtDuration(c.tst)} · efficacité ${Math.round(c.se)} %` : "Renseignez au moins l'heure du coucher et du lever.";
      };
      d.addEventListener("input", upd);
      upd();
    },
    onSubmit: async (data, form, close, val) => {
      if (val === "del") { await app.vault.remove(e.id); return true; }
      await app.vault.put({ ...x, ...data });
      toast("Nuit enregistrée");
      return true;
    },
  });
}

const ISI_SCALES = [
  ["Aucune", "Extrême"], ["Aucune", "Extrême"], ["Aucune", "Extrême"],
  ["Très satisfait·e", "Très insatisfait·e"],
  ["Aucunement", "Extrêmement"], ["Aucunement", "Extrêmement"], ["Aucunement", "Extrêmement"],
];
function openIsiForm(e, patientId) {
  const x = e || { t: "isi", patientId, date: today(), items: [] };
  return formModal({
    title: "Index de sévérité de l'insomnie (ISI)",
    body: html`
      <label class="f">Date<input type="date" name="date" required value="${x.date}" max="${today()}"></label>
      <p class="small muted">Au cours des deux dernières semaines, de 0 à 4 :</p>
      ${ISI_ITEMS.map((q, i) => html`<div class="isi-q">
        <p>${i + 1}. ${q}</p>
        <div class="choice" role="radiogroup" aria-label="${q}">${[0, 1, 2, 3, 4].map((n) => html`<label><input type="radio" name="q${i}" value="${n}" required${chk((x.items || [])[i] === n)}><span>${n}</span></label>`)}</div>
        <div class="isi-scale"><span>${ISI_SCALES[i][0]}</span><span>${ISI_SCALES[i][1]}</span></div>
      </div>`)}
      <p class="note" data-total>${icon("info")}<span></span></p>`,
    extra: e ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onOpen: (d) => {
      const out = d.querySelector("[data-total] span");
      const upd = () => {
        const vals = ISI_ITEMS.map((_, i) => { const r = d.querySelector(`[name=q${i}]:checked`); return r ? +r.value : null; });
        const n = vals.filter((v) => v != null).length;
        const s = vals.reduce((a, v) => a + (v || 0), 0);
        out.textContent = n === 7 ? `Score : ${s} / 28 – ${isiBand(s).nom}` : `Score partiel : ${s} (${n} / 7 réponses)`;
      };
      d.addEventListener("change", upd);
      upd();
    },
    onSubmit: async (data, form, close, val) => {
      if (val === "del") { await app.vault.remove(e.id); return true; }
      const items = ISI_ITEMS.map((_, i) => Number(data["q" + i]));
      await app.vault.put({ ...x, date: data.date, items, score: items.reduce((a, b) => a + b, 0) });
      toast("Questionnaire enregistré");
      return true;
    },
  });
}

// ---------------------------------------------------------------- Actions (fusionnées dans la fiche patient)
export const MED = {
  actions: {
    "dos-edit": () => openDossierForm(app.vault.get(pid())),
    "cons-new": () => openConsultForm(null, { patientId: pid() }),
    "cons-edit": (el) => openConsultForm(app.vault.get(el.dataset.id)),
    "cons-pdf": (el) => consPdf(el.dataset.id),
    "prog-new": (el) => openProgForm(null, el.dataset.kind, pid()),
    "prog-edit": (el) => openProgForm(app.vault.get(el.dataset.id)),
    "prog-step": (el) => toggleStep(el.dataset.id, +el.dataset.i),
    "prog-step-edit": (el) => editStep(el.dataset.id, +el.dataset.i),
    "prog-bonus": (el) => planBonus(el.dataset.id),
    "prog-bonus-done": (el) => bonusDone(el.dataset.id),
    "sleep-new": () => openSleepForm(null, pid()),
    "sleep-edit": (el) => openSleepForm(app.vault.get(el.dataset.id)),
    "isi-new": () => openIsiForm(null, pid()),
    "isi-edit": (el) => openIsiForm(app.vault.get(el.dataset.id)),
  },
};
