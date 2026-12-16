// Factures : Tarif 590 (assurances complémentaires) ou facture simple, QR-facture,
// paiements, quittances, rappels, rendez-vous à facturer.
import { html, icon, toast, formModal, modal, confirmBox, chf, money, round2, sel, emptyState, openBlob, shareFile, downloadBlob } from "../ui.js";
import { app } from "../state.js";
import {
  getSettings, fullName, serviceOf, uni, invTotals, invStatus, nextInvoiceNumber, invoicedApptIds, MODES, INV_STATUTS,
  norm, searchText, lineTotal, UNIVERS,
} from "../model.js";
import { today, addDays, fmtDate, timeOf, nowLocal, MONTHS } from "../dates.js";
import { patientPicker, bindPatientPicker, requirePicked, invPill, statutPill } from "../components.js";
import { invoicePdf, snapPatient, debtorOf } from "../lib/docpdf.js";
import { ibanValid, invoiceReference, formatRef } from "../lib/qrbill.js";
import { toCSV } from "../lib/csv.js";
import { openPatientForm } from "./patients.js";

const MOTIFS = { maladie: "Maladie", accident: "Accident", maternite: "Maternité", prevention: "Prévention" };
const F = { f: "toutes", q: "", year: "" };

// ---------------------------------------------------------------- Rendez-vous à facturer
// Effectués (ou passés et pas encore clôturés), annulations tardives ; sans les prestations gratuites.
export function unbilledAppts(patientId = null) {
  const v = app.vault, st = getSettings(v);
  const billed = invoicedApptIds(v);
  const now = nowLocal();
  return v.all("appt").filter((a) => {
    if (a.kind === "bloc" || !a.patientId || billed.has(a.id) || a.nonFacture || (patientId && a.patientId !== patientId)) return false;
    const s = serviceOf(st, a.service);
    if (s && !(Number(s.prix) > 0)) return false;
    if (a.statut === "tardif") return Number(st.facturation.tardifPct) > 0;
    if (a.statut === "termine") return true;
    return (a.statut === "prevu" || a.statut === "confirme") && a.end <= now;
  }).sort((a, b) => (a.start < b.start ? -1 : 1));
}

function lineFor(a, st, tardif = false) {
  const s = serviceOf(st, a.service);
  const prix = s ? Number(s.prix) || 0 : 0;
  const lib = s ? s.libelle || s.nom : uni(a.univers).nom;
  if (tardif || a.statut === "tardif") {
    const pct = Number(st.facturation.tardifPct) || 100;
    return { date: a.start.slice(0, 10), code: "", libelle: `Annulation tardive (moins de 24 h) – ${lib}, rendez-vous du ${fmtDate(a.start, { short: true })} à ${timeOf(a.start)}`, qte: 1, prix: round2((prix * pct) / 100), apptId: a.id, service: a.service || "" };
  }
  return { date: a.start.slice(0, 10), code: s ? s.code || "" : "", libelle: lib, qte: 1, prix, apptId: a.id, service: a.service || "" };
}

const apptCheck = (a, st, on) => {
  const s = serviceOf(st, a.service);
  return html`<label class="check appt-check"><input type="checkbox" name="appt" value="${a.id}" data-type="list"${on ? html` checked` : ""}>
    <span class="grow">${fmtDate(a.start, { short: true })} ${timeOf(a.start)} · ${s ? s.nom : uni(a.univers).nom}${a.statut === "tardif" ? " (annulation tardive)" : ""}</span>
    <b class="num">${s ? chf(a.statut === "tardif" ? (s.prix * (Number(st.facturation.tardifPct) || 100)) / 100 : s.prix) : ""}</b></label>`;
};

// ---------------------------------------------------------------- Nouvelle facture
export function newInvoice({ patientId = "", apptIds = [], tardif = false } = {}) {
  const v = app.vault, st = getSettings(v);
  const pre = new Set(apptIds);
  return formModal({
    title: "Nouvelle facture",
    submit: "Créer la facture",
    body: html`
      ${patientPicker(patientId)}
      <div data-appts></div>
      <div class="fgrid keep2">
        <label class="f">Type<select name="type">
          <option value="590"${sel(tardif || !st.facturation.tarif590 ? "simple" : "590", "590")}>Tarif 590 (assurance complémentaire)</option>
          <option value="simple"${sel(tardif || !st.facturation.tarif590 ? "simple" : "590", "simple")}>Facture simple</option>
        </select></label>
        <label class="f">Motif<select name="motif">${Object.entries(MOTIFS).map(([k, t]) => html`<option value="${k}">${t}</option>`)}</select></label>
      </div>
      ${tardif ? html`<p class="hint">Annulation tardive : une facture simple est conseillée (les assurances ne remboursent pas les annulations).</p>` : ""}`,
    onOpen: (d) => {
      const box = d.querySelector("[data-appts]");
      const draw = (pid) => {
        const list = pid ? unbilledAppts(pid) : [];
        for (const id of pre) { const a = v.get(id); if (a && a.patientId === pid && !list.includes(a)) list.push(a); }
        list.sort((a, b) => (a.start < b.start ? -1 : 1));
        box.innerHTML = String(pid ? (list.length
          ? html`<p class="f" style="margin-bottom:4px">Rendez-vous à facturer</p><div class="appt-checks">${list.map((a) => apptCheck(a, st, !pre.size || pre.has(a.id)))}</div>`
          : html`<p class="hint">Aucun rendez-vous à facturer pour ce patient : la facture sera créée vide, vous pourrez ajouter des prestations.</p>`) : "");
      };
      bindPatientPicker(d, { onPick: (p) => { pre.clear(); draw(p && p.id); }, onCreate: (x) => openPatientForm(null, x) });
      draw(patientId);
    },
    onSubmit: async (data, form) => {
      if (!requirePicked(form)) return false;
      const ids = data.appt || [];
      const appts = ids.map((id) => v.get(id)).filter(Boolean).sort((a, b) => (a.start < b.start ? -1 : 1));
      const inv = await v.put({
        t: "invoice", patientId: data.patientId, type: data.type, motif: data.motif, date: "", delai: Number(st.facturation.delai) || 30,
        lignes: appts.map((a) => lineFor(a, st, tardif && pre.has(a.id))), paiements: [], remarques: "",
      });
      setTimeout(() => app.go(`#/facture/${inv.id}`), 30);
      return true;
    },
  });
}

// Une facture (brouillon) par patient pour tous les rendez-vous à facturer.
async function billAll(patientIds) {
  const v = app.vault, st = getSettings(v);
  const recs = [];
  for (const pid of patientIds) {
    const appts = unbilledAppts(pid);
    if (!appts.length) continue;
    const allTardif = appts.every((a) => a.statut === "tardif");
    recs.push({ t: "invoice", patientId: pid, type: allTardif || !st.facturation.tarif590 ? "simple" : "590", motif: "maladie", date: "", delai: Number(st.facturation.delai) || 30, lignes: appts.map((a) => lineFor(a, st)), paiements: [], remarques: "" });
  }
  if (!recs.length) return;
  await v.putMany(recs);
  toast(`${recs.length} brouillon${recs.length > 1 ? "s" : ""} de facture créé${recs.length > 1 ? "s" : ""}`);
  F.f = "brouillons";
  app.go("#/factures?f=brouillons");
}

// ---------------------------------------------------------------- Émission
async function emit(inv) {
  const v = app.vault, st = getSettings(v);
  const p = v.get(inv.patientId);
  const t = invTotals(inv);
  if (!(inv.lignes || []).length || t.total <= 0) { toast("Ajoutez au moins une prestation avec un montant.", "err"); return; }
  if (!p) { toast("Choisissez le patient.", "err"); return; }
  const missing = [];
  const a = p.adresse || {};
  if (!a.rue || !a.npa || !a.localite) missing.push("l'adresse du patient");
  if (inv.type === "590" && !p.naissance) missing.push("la date de naissance");
  if (inv.type === "590" && !st.facturation.rcc) missing.push("votre n° RCC (Paramètres › Facturation)");
  if (!ibanValid(st.facturation.iban)) missing.push("un IBAN valable pour la QR-facture (Paramètres › Facturation)");
  if (missing.length && !(await confirmBox(`Il manque ${missing.join(", ")}. Émettre quand même ?`, { title: "Informations manquantes", ok: "Émettre quand même" }))) return;
  const date = inv.date || today();
  const numero = nextInvoiceNumber(v, date.slice(0, 4));
  const snap = snapPatient(p);
  const delai = Number(inv.delai != null ? inv.delai : st.facturation.delai) || 30;
  const upd = {
    ...inv, numero, date, delai, echeance: addDays(date, delai),
    emetteur: { ...st.facturation }, cabinet: { ...st.cabinet }, patientSnap: snap, debiteur: debtorOf(snap),
    reference: ibanValid(st.facturation.iban) ? invoiceReference(st.facturation.iban, numero) : null, emiseLe: Date.now(), emisePar: app.user.id,
  };
  await v.put(upd);
  // Les rendez-vous facturés et passés sont marqués « effectués ».
  const now = nowLocal();
  const done = (inv.lignes || []).map((l) => l.apptId && v.get(l.apptId)).filter((x) => x && x.end <= now && (x.statut === "prevu" || x.statut === "confirme"));
  if (done.length) await v.putMany(done.map((x) => ({ ...x, statut: "termine" })));
  toast(`Facture ${numero} émise`);
}

async function pdfOf(inv, kind = "facture", extra = {}) {
  const st = getSettings(app.vault);
  return invoicePdf(inv, st, app.vault.get(inv.patientId), kind, extra);
}
const fileName = (inv, kind = "Facture") => `${kind}-${inv.numero || "brouillon"}-${(inv.patientSnap ? inv.patientSnap.nom : fullName(app.vault.get(inv.patientId))) || ""}.pdf`.replace(/[^\w.-]+/g, "_");

function payForm(inv) {
  const t = invTotals(inv);
  return formModal({
    title: "Enregistrer un paiement",
    body: html`
      <div class="fgrid keep2">
        <label class="f">Date<input type="date" name="date" required value="${today()}"></label>
        <label class="f">Montant (CHF)<input name="montant" required inputmode="decimal" data-type="number" value="${t.solde.toFixed(2)}"></label>
      </div>
      <label class="f">Moyen de paiement<select name="mode">${Object.entries(MODES).map(([k, m]) => html`<option value="${k}"${sel("virement", k)}>${m}</option>`)}</select></label>
      <p class="hint">Solde actuel : ${chf(t.solde)}</p>`,
    onSubmit: async (d) => {
      if (!(d.montant > 0)) { toast("Montant invalide.", "err"); return false; }
      const cur = app.vault.get(inv.id);
      const paiements = [...(cur.paiements || []), { date: d.date, montant: round2(d.montant), mode: d.mode }];
      await app.vault.put({ ...cur, paiements });
      const s = invTotals({ ...cur, paiements }).solde;
      toast(s <= 0.004 ? "Facture entièrement payée" : `Paiement enregistré · reste ${chf(s)}`);
      return true;
    },
  });
}

async function reminder(inv) {
  const n = (inv.rappels || []).length + 1;
  const texte = n === 1
    ? "Sauf erreur de ma part, la facture ci-dessous n'a pas encore été réglée. Je vous remercie de bien vouloir procéder au paiement du solde dans les 10 jours. Si le paiement a été effectué entre-temps, merci de ne pas tenir compte de ce rappel."
    : "Malgré mon précédent rappel, la facture ci-dessous reste impayée. Je vous remercie de régler le solde dans les 10 jours ou de me contacter si vous rencontrez une difficulté.";
  return formModal({
    title: `${n > 1 ? n + "e rappel" : "Rappel"} – facture ${inv.numero}`,
    submit: "Créer le rappel (PDF)",
    body: html`<label class="f">Texte du rappel<textarea name="texte" rows="5">${texte}</textarea></label>
      <p class="hint">Le PDF reprend la facture et une nouvelle QR-facture pour le solde.</p>`,
    onSubmit: async (d) => {
      const cur = app.vault.get(inv.id);
      const opened = openBlob(pdfOf(cur, "rappel", { date: today(), niveau: n, texte: d.texte }), fileName(cur, "Rappel"));
      await app.vault.put({ ...cur, rappels: [...(cur.rappels || []), { date: today(), niveau: n }] });
      await opened;
      return true;
    },
  });
}

// ---------------------------------------------------------------- Liste
const FILTERS = [["toutes", "Toutes"], ["afacturer", "À facturer"], ["brouillons", "Brouillons"], ["apayer", "À encaisser"], ["retard", "En retard"], ["payees", "Payées"], ["annulees", "Annulées"]];

function toBill() {
  const v = app.vault, st = getSettings(v);
  const by = new Map();
  for (const a of unbilledAppts()) { if (!by.has(a.patientId)) by.set(a.patientId, []); by.get(a.patientId).push(a); }
  const rows = [...by.entries()].map(([pid, list]) => ({ p: v.get(pid), list })).filter((x) => x.p).sort((a, b) => (fullName(a.p) < fullName(b.p) ? -1 : 1));
  if (!rows.length) return html`<div class="card">${emptyState("Tous les rendez-vous effectués sont facturés.")}</div>`;
  const amount = (a) => { const s = serviceOf(st, a.service); return s ? (a.statut === "tardif" ? (s.prix * (Number(st.facturation.tardifPct) || 100)) / 100 : Number(s.prix) || 0) : 0; };
  return html`<div class="card flush">
    <header><h2>Rendez-vous à facturer</h2><span class="small muted">${rows.length} patient${rows.length > 1 ? "s" : ""}</span>
      <button class="btn sm primary" data-act="bill-all">${icon("invoice")} Préparer toutes les factures</button></header>
    <div class="tbl-wrap"><table class="tbl cards"><thead><tr><th>Patient</th><th>Rendez-vous</th><th class="num">Montant</th><th class="act"></th></tr></thead><tbody>
      ${rows.map(({ p, list }) => html`<tr>
        <td><b>${fullName(p)}</b></td>
        <td class="small">${list.map((a) => html`<div>${fmtDate(a.start, { short: true })} ${timeOf(a.start)} · ${(serviceOf(st, a.service) || {}).nom || uni(a.univers).nom} ${a.statut !== "termine" ? statutPill(a.statut) : ""}</div>`)}</td>
        <td class="num">${chf(list.reduce((s, a) => s + amount(a), 0))}</td>
        <td class="act"><button class="btn xs" data-act="bill-one" data-id="${p.id}">Facturer</button></td></tr>`)}
    </tbody></table></div></div>`;
}

export default {
  title: "Factures",
  deps: ["invoice", "patient", "appt", "settings"],
  render(args, q) {
    const v = app.vault;
    if (q.get("f")) F.f = q.get("f");
    const all = v.all("invoice");
    const years = [...new Set(all.map((i) => (i.date || "").slice(0, 4)).filter(Boolean))].sort().reverse();
    const n = norm(F.q);
    let list = all.filter((i) => {
      const s = invStatus(i);
      if (F.f === "brouillons" && s !== "brouillon") return false;
      if (F.f === "apayer" && !["emise", "partielle", "retard"].includes(s)) return false;
      if (F.f === "retard" && s !== "retard") return false;
      if (F.f === "payees" && s !== "payee") return false;
      if (F.f === "annulees" && s !== "annulee") return false;
      if (F.year && (i.date || "").slice(0, 4) !== F.year && s !== "brouillon") return false;
      if (n) { const p = v.get(i.patientId); if (!((i.numero || "").includes(F.q.trim()) || (p && searchText(p).includes(n)))) return false; }
      return true;
    }).sort((a, b) => (!a.numero !== !b.numero ? (!a.numero ? -1 : 1) : (b.numero || b.id) < (a.numero || a.id) ? -1 : 1));
    const open = all.filter((i) => ["emise", "partielle", "retard"].includes(invStatus(i)));
    const late = open.filter((i) => invStatus(i) === "retard");
    const ym = today().slice(0, 7);
    const paidMonth = all.filter((i) => !i.annulee).flatMap((i) => i.paiements || []).filter((x) => (x.date || "").slice(0, 7) === ym).reduce((s, x) => s + (Number(x.montant) || 0), 0);
    const unb = unbilledAppts();
    const seen = new Set(), dups = new Set();
    for (const i of all) if (i.numero) { if (seen.has(i.numero)) dups.add(i.numero); seen.add(i.numero); }
    return html`
      ${dups.size ? html`<div class="note warn" style="margin-bottom:14px">${icon("alert")}<span>Plusieurs factures portent le même numéro (${[...dups].join(", ")}), sans doute émises en même temps sur deux appareils. Annulez celle en trop puis dupliquez-la pour lui donner un nouveau numéro.</span></div>` : ""}
      <div class="kpis">
        <a class="kpi" href="#/factures?f=apayer"><span>À encaisser</span><b>${chf(open.reduce((s, i) => s + invTotals(i).solde, 0))}</b><small>${open.length} facture${open.length > 1 ? "s" : ""}</small></a>
        <a class="kpi ${late.length ? "alert" : ""}" href="#/factures?f=retard"><span>En retard</span><b>${chf(late.reduce((s, i) => s + invTotals(i).solde, 0))}</b><small>${late.length} facture${late.length > 1 ? "s" : ""}</small></a>
        <a class="kpi" href="#/finances"><span>Encaissé ce mois</span><b>${chf(paidMonth)}</b><small>${MONTHS[+ym.slice(5, 7) - 1]}</small></a>
        <a class="kpi" href="#/factures?f=afacturer"><span>À facturer</span><b>${unb.length}</b><small>rendez-vous</small></a>
      </div>
      <div class="toolbar">
        <div class="seg seg-scroll">${FILTERS.map(([k, t]) => html`<a href="#/factures?f=${k}" class="${F.f === k ? "on" : ""}">${t}${k === "afacturer" && unb.length ? html` <em class="cnt">${unb.length}</em>` : ""}</a>`)}</div>
        ${F.f !== "afacturer" ? html`<input type="search" placeholder="N° ou patient" value="${F.q}" data-input="search" aria-label="Rechercher une facture">
          <select data-change="year" aria-label="Année"><option value="">Toutes les années</option>${years.map((y) => html`<option value="${y}"${sel(F.year, y)}>${y}</option>`)}</select>` : ""}
        <span class="grow"></span>
        <button class="btn ghost sm hide-m" data-act="export">${icon("download")} Exporter</button>
        <button class="btn primary" data-act="new">${icon("plus")} Nouvelle facture</button>
      </div>
      ${F.f === "afacturer" ? toBill() : html`<div class="card flush">
        ${list.length ? html`<div class="tbl-wrap"><table class="tbl cards">
          <thead><tr><th>N°</th><th>Patient</th><th class="hide-m">Date</th><th class="hide-m">Type</th><th class="num">Montant</th><th class="num hide-m">Solde</th><th>Statut</th></tr></thead>
          <tbody>${list.map((i) => { const t = invTotals(i); const p = v.get(i.patientId); return html`<tr class="click" data-act="open" data-id="${i.id}">
            <td><a href="#/facture/${i.id}"><b>${i.numero || "Brouillon"}</b></a></td>
            <td>${p ? fullName(p) : i.patientSnap ? `${i.patientSnap.prenom} ${i.patientSnap.nom}` : "–"}</td>
            <td class="hide-m small">${i.date ? fmtDate(i.date, { short: true }) : ""}</td>
            <td class="hide-m small">${i.type === "simple" ? "Simple" : "Tarif 590"}</td>
            <td class="num">${chf(t.total)}</td>
            <td class="num hide-m">${t.solde > 0 && i.numero && !i.annulee ? chf(t.solde) : html`<span class="faint">–</span>`}</td>
            <td>${invPill(invStatus(i))}</td></tr>`; })}</tbody></table></div>`
        : emptyState(all.length ? "Aucune facture dans cette liste." : "Aucune facture pour l'instant.", html`<button class="btn primary" data-act="new">${icon("plus")} Nouvelle facture</button>`)}
      </div>`}`;
  },
  actions: {
    search: (el) => { F.q = el.value; app.refresh(); setTimeout(() => { const i = document.querySelector('[data-input="search"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 0); },
    year: (el) => { F.year = el.value; app.refresh(); },
    open: (el) => app.go(`#/facture/${el.dataset.id}`),
    new: () => newInvoice({}),
    "bill-one": (el) => newInvoice({ patientId: el.dataset.id, apptIds: unbilledAppts(el.dataset.id).map((a) => a.id) }),
    "bill-all": async () => {
      const ids = [...new Set(unbilledAppts().map((a) => a.patientId))];
      if (await confirmBox(`Préparer ${ids.length} facture${ids.length > 1 ? "s" : ""} (une par patient) ? Elles restent en brouillon jusqu'à leur émission.`, { ok: "Préparer" })) await billAll(ids);
    },
    export: () => exportInvoices(),
  },
};

function exportInvoices() {
  const v = app.vault;
  const rows = v.all("invoice").filter((i) => i.numero && (!F.year || (i.date || "").slice(0, 4) === F.year)).sort((a, b) => (a.numero < b.numero ? -1 : 1));
  const csv = toCSV(rows, [
    { h: "N°", v: (i) => i.numero }, { h: "Date", v: (i) => i.date }, { h: "Échéance", v: (i) => i.echeance },
    { h: "Patient", v: (i) => (i.patientSnap ? `${i.patientSnap.prenom} ${i.patientSnap.nom}` : fullName(v.get(i.patientId))) },
    { h: "Type", v: (i) => (i.type === "simple" ? "Simple" : "Tarif 590") }, { h: "Total", v: (i) => invTotals(i).total.toFixed(2) },
    { h: "Payé", v: (i) => invTotals(i).paid.toFixed(2) }, { h: "Solde", v: (i) => (i.annulee ? "0.00" : invTotals(i).solde.toFixed(2)) },
    { h: "Statut", v: (i) => INV_STATUTS[invStatus(i)].nom },
  ]);
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `factures${F.year ? "-" + F.year : ""}.csv`);
}

// ---------------------------------------------------------------- Une facture
function draftEditor(inv, st) {
  const t = invTotals(inv);
  const is590 = inv.type !== "simple";
  const groups = Object.entries(UNIVERS).map(([k, u]) => [u, st.prestations.filter((s) => (s.univers || "autre") === k)]).filter(([, l]) => l.length);
  return html`<form class="card" id="inv-form" data-submit="save" data-guard autocomplete="off">
    <header><h2>Brouillon</h2><span class="small muted">Modifiable jusqu'à l'émission</span></header>
    ${patientPicker(inv.patientId)}
    <div class="fgrid c4">
      <label class="f">Type<select name="type" data-change="retype"><option value="590"${sel(inv.type || "590", "590")}>Tarif 590</option><option value="simple"${sel(inv.type, "simple")}>Simple</option></select></label>
      <label class="f">Motif<select name="motif"${is590 ? "" : html` disabled`}>${Object.entries(MOTIFS).map(([k, x]) => html`<option value="${k}"${sel(inv.motif || "maladie", k)}>${x}</option>`)}</select></label>
      <label class="f">Date de facture<input type="date" name="date" value="${inv.date || ""}" aria-describedby="inv-date-h"><small class="hint" id="inv-date-h">Vide : date de l'émission</small></label>
      <label class="f">Délai de paiement<select name="delai" data-type="number">${[10, 15, 20, 30, 45, 60].map((n) => html`<option value="${n}"${sel(inv.delai != null ? inv.delai : st.facturation.delai, n)}>${n} jours</option>`)}</select></label>
    </div>
    <div class="tbl-wrap"><table class="lines inv-lines">
      <thead><tr><th style="width:132px">Date</th>${is590 ? html`<th style="width:84px">Code</th>` : ""}<th>Prestation</th><th style="width:64px">Qté</th><th style="width:96px">Prix</th><th class="num" style="width:96px">Montant</th><th style="width:36px"></th></tr></thead>
      <tbody>${(inv.lignes || []).map((l, i) => html`<tr data-line="${i}" data-appt="${l.apptId || ""}">
        <td><input type="date" data-k="date" value="${l.date || ""}" aria-label="Date"></td>
        ${is590 ? html`<td><input data-k="code" value="${l.code || ""}" aria-label="Code tarifaire"></td>` : ""}
        <td><input data-k="libelle" value="${l.libelle || ""}" aria-label="Prestation"></td>
        <td><input data-k="qte" inputmode="decimal" value="${l.qte}" aria-label="Quantité"></td>
        <td><input data-k="prix" inputmode="decimal" value="${l.prix}" aria-label="Prix"></td>
        <td class="num" data-total>${money(lineTotal(l))}</td>
        <td><button type="button" class="ib" data-act="del-line" data-i="${i}" aria-label="Retirer la ligne">${icon("x")}</button></td></tr>`)}
      </tbody>
      <tfoot><tr><td colspan="${is590 ? 5 : 4}" class="right"><b>Total CHF</b></td><td class="num"><b data-sum>${money(t.total)}</b></td><td></td></tr></tfoot>
    </table></div>
    <div class="row" style="margin:6px 0 14px">
      <select data-change="add-svc" aria-label="Ajouter une prestation"><option value="">+ Ajouter une prestation…</option>${groups.map(([u, l]) => html`<optgroup label="${u.nom}">${l.map((s) => html`<option value="${s.id}">${s.nom} – CHF ${s.prix}</option>`)}</optgroup>`)}</select>
      <button type="button" class="btn sm" data-act="add-line">${icon("plus")} Ligne libre</button>
      ${inv.patientId && unbilledAppts(inv.patientId).length ? html`<button type="button" class="btn sm" data-act="add-appts">${icon("cal")} Ajouter des rendez-vous</button>` : ""}
    </div>
    <label class="f">Remarques (imprimées sur la facture)<textarea name="remarques" rows="2">${inv.remarques || ""}</textarea></label>
    <div class="row">
      <button type="button" class="btn ghost t-err" data-act="del-draft">${icon("trash")} Supprimer</button>
      <span class="grow"></span>
      <button type="button" class="btn" data-act="preview">${icon("eye")} Aperçu</button>
      <button class="btn">${icon("check")} Enregistrer</button>
      <button type="button" class="btn primary" data-act="emit">${icon("invoice")} Émettre la facture</button>
    </div>
  </form>`;
}

// Lit le brouillon tel qu'il est à l'écran.
function readDraft(root, inv) {
  const f = root.querySelector("#inv-form");
  if (!f) return inv;
  const E = f.elements;
  const pick = f.querySelector("[data-picker] input[type=hidden]");
  const num = (s) => { const n = Number(String(s || "").replace(",", ".").replace(/[’' ]/g, "")); return Number.isFinite(n) ? n : 0; };
  const lignes = [...f.querySelectorAll("tr[data-line]")].map((tr) => {
    const g = (k) => { const el = tr.querySelector(`[data-k="${k}"]`); return el ? el.value.trim() : ""; };
    const old = (inv.lignes || [])[+tr.dataset.line] || {};
    return { ...old, date: g("date"), code: tr.querySelector('[data-k="code"]') ? g("code") : old.code || "", libelle: g("libelle"), qte: num(g("qte")), prix: round2(num(g("prix"))), apptId: tr.dataset.appt || "" };
  });
  return {
    ...inv, patientId: pick ? pick.value : inv.patientId, type: E.type.value, motif: E.motif.disabled ? inv.motif || "maladie" : E.motif.value,
    date: E.date.value, delai: Number(E.delai.value) || 30, remarques: E.remarques.value.trim(), lignes,
  };
}

// Modifications pas encore enregistrées : gardées en mémoire pour survivre à un
// rafraîchissement de l'écran, et enregistrées quand on quitte la facture.
const BUF = new Map();
const commit = async (d) => {
  BUF.delete(d.id);
  const f = document.getElementById("inv-form");
  if (f) delete f.dataset.dirty;
  return app.vault.put(d);
};
const saveDraft = async (root, inv, patch = {}) => { const d = { ...readDraft(root, inv), ...patch }; await commit(d); return d; };
function flushDrafts() {
  for (const [id, b] of BUF) {
    const rec = app.vault && app.vault.get(id);
    BUF.delete(id);
    if (rec && !rec.numero && rec._u === b.base && JSON.stringify(b.d) !== JSON.stringify(rec)) app.vault.put(b.d).catch(() => {});
  }
}
if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => { if (!/^#\/facture\//.test(location.hash)) flushDrafts(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushDrafts(); });
}

function emittedView(inv, st) {
  const v = app.vault;
  const t = invTotals(inv);
  const s = invStatus(inv);
  const is590 = inv.type !== "simple";
  const p = v.get(inv.patientId);
  const snap = inv.patientSnap || {};
  return html`
    <div class="card">
      <div class="inv-sum">
        <div><span>Total</span><b class="num">${chf(t.total)}</b></div>
        <div><span>Payé</span><b class="num">${chf(t.paid)}</b></div>
        <div><span>Solde</span><b class="num" style="${t.solde > 0 && !inv.annulee ? "color:var(--err)" : ""}">${chf(inv.annulee ? 0 : t.solde)}</b></div>
        <div><span>Échéance</span><b>${inv.echeance ? fmtDate(inv.echeance, { short: true }) : "–"}</b></div>
      </div>
      <dl class="kv" style="margin-top:14px">
        <dt>Patient</dt><dd>${p ? html`<a href="#/patient/${p.id}">${fullName(p)}</a>` : `${snap.prenom || ""} ${snap.nom || ""}`}</dd>
        <dt>Date</dt><dd>${fmtDate(inv.date)}</dd>
        <dt>Type</dt><dd>${is590 ? `Tarif 590 – ${MOTIFS[inv.motif || "maladie"]}` : "Facture simple"}</dd>
        ${inv.reference ? html`<dt>Référence</dt><dd class="num small">${formatRef(inv.reference)}</dd>` : ""}
        ${(inv.rappels || []).length ? html`<dt>Rappels</dt><dd>${inv.rappels.map((r) => `${r.niveau > 1 ? r.niveau + "e rappel" : "Rappel"} le ${fmtDate(r.date, { short: true })}`).join(" · ")}</dd>` : ""}
        ${inv.remarques ? html`<dt>Remarques</dt><dd class="pre">${inv.remarques}</dd>` : ""}
      </dl>
    </div>
    <div class="card flush">
      <header><h2>Prestations</h2></header>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th>${is590 ? html`<th>Code</th>` : ""}<th>Prestation</th><th class="num">Qté</th><th class="num">Prix</th><th class="num">Montant</th></tr></thead>
        <tbody>${(inv.lignes || []).map((l) => html`<tr><td class="small nowrap">${fmtDate(l.date, { short: true })}</td>${is590 ? html`<td class="small">${l.code || ""}</td>` : ""}<td>${l.libelle}</td><td class="num">${l.qte}</td><td class="num">${money(l.prix)}</td><td class="num">${money(lineTotal(l))}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="${is590 ? 5 : 4}" class="right">Total CHF</td><td class="num">${money(t.total)}</td></tr></tfoot></table></div>
    </div>
    <div class="card">
      <header><h2>Paiements</h2>${!inv.annulee && t.solde > 0.004 ? html`<button class="btn sm primary" data-act="pay">${icon("money")} Encaisser</button>` : ""}</header>
      ${(inv.paiements || []).length ? html`<ul class="list">${inv.paiements.map((x, i) => html`<li class="li">
        <div class="grow"><div class="t">${chf(x.montant)}</div><div class="s">${fmtDate(x.date, { short: true })} · ${MODES[x.mode] || x.mode || ""}</div></div>
        <button class="ib" data-act="del-pay" data-i="${i}" aria-label="Supprimer le paiement">${icon("trash")}</button></li>`)}</ul>`
      : emptyState(inv.annulee ? "Facture annulée." : "Aucun paiement enregistré.")}
      ${s === "payee" ? html`<p class="ok-t small" style="margin-top:8px">${icon("check")} Facture entièrement payée</p>` : ""}
    </div>`;
}

export const invoiceView = {
  title: (args) => { const i = app.vault.get(args[0]); return i && i.numero ? `Facture ${i.numero}` : "Facture"; },
  navId: "factures",
  deps: ["invoice", "patient", "settings", "appt"],
  render(args) {
    const v = app.vault, st = getSettings(v);
    const inv = v.get(args[0]);
    if (!inv || inv.t !== "invoice") return html`<div class="card">${emptyState("Facture introuvable.", html`<a class="btn" href="#/factures">Retour aux factures</a>`)}</div>`;
    const s = invStatus(inv);
    const p = v.get(inv.patientId);
    const t = invTotals(inv);
    return html`
      <div class="pagehead">
        <a class="btn sm ghost" href="#/factures">${icon("left")} Factures</a>
        <h2>${inv.numero ? `Facture ${inv.numero}` : "Nouvelle facture"}</h2>${invPill(s)}
        ${p ? html`<span class="muted">${fullName(p)}</span>` : ""}
        <span class="grow"></span>
        ${inv.numero ? html`
          <button class="btn sm" data-act="pdf">${icon("print")} PDF</button>
          <button class="btn sm" data-act="share">${icon("share")} Envoyer</button>
          ${!inv.annulee && t.solde > 0.004 ? html`<button class="btn sm primary" data-act="pay">${icon("money")} Encaisser</button>` : ""}
          <button class="btn sm ghost" data-act="more" aria-label="Plus d'actions">${icon("more")}</button>` : ""}
      </div>
      ${inv.annulee ? html`<div class="note warn" style="margin-bottom:14px">${icon("alert")}<span>Facture annulée le ${fmtDate(String(inv.annulee).slice(0, 10), { short: true })}. Elle reste dans la numérotation.</span></div>` : ""}
      ${inv.numero ? emittedView(inv, st) : draftEditor((BUF.get(inv.id) || {}).base === inv._u ? BUF.get(inv.id).d : inv, st)}`;
  },
  mount(root, args) {
    const inv = app.vault.get(args[0]);
    if (!inv || inv.numero) return;
    const f = root.querySelector("#inv-form");
    const keep = () => BUF.set(inv.id, { base: inv._u, d: readDraft(root, inv) });
    bindPatientPicker(f, { onPick: () => saveDraft(root, inv), onCreate: (x) => openPatientForm(null, x) });
    f.addEventListener("change", keep);
    f.addEventListener("input", (e) => {
      keep();
      const tr = e.target.closest("tr[data-line]");
      if (!tr) return;
      const n = (r, k) => Number(String((r.querySelector(`[data-k="${k}"]`) || {}).value || "").replace(",", ".")) || 0;
      tr.querySelector("[data-total]").textContent = money(n(tr, "qte") * n(tr, "prix"));
      let sum = 0;
      f.querySelectorAll("tr[data-line]").forEach((r) => { sum += n(r, "qte") * n(r, "prix"); });
      f.querySelector("[data-sum]").textContent = money(sum);
    });
  },
  actions: {
    save: async () => { const inv = cur(); await saveDraft(document, inv); toast("Brouillon enregistré"); },
    retype: async () => { await saveDraft(document, cur()); },
    "add-line": async () => { const inv = readDraft(document, cur()); await commit({ ...inv, lignes: [...inv.lignes, { date: today(), code: "", libelle: "", qte: 1, prix: 0 }] }); },
    "add-svc": async (el) => {
      const st = getSettings(app.vault);
      const s = serviceOf(st, el.value);
      if (!s) return;
      const inv = readDraft(document, cur());
      await commit({ ...inv, lignes: [...inv.lignes, { date: today(), code: s.code || "", libelle: s.libelle || s.nom, qte: 1, prix: Number(s.prix) || 0, service: s.id }] });
    },
    "add-appts": async () => {
      const inv = readDraft(document, cur());
      const st = getSettings(app.vault);
      const list = unbilledAppts(inv.patientId).filter((a) => !inv.lignes.some((l) => l.apptId === a.id));
      if (!list.length) return toast("Aucun autre rendez-vous à facturer.", "info");
      await formModal({
        title: "Ajouter des rendez-vous", submit: "Ajouter",
        body: html`<div class="appt-checks">${list.map((a) => apptCheck(a, st, true))}</div>`,
        onSubmit: async (d) => {
          const add = (d.appt || []).map((id) => app.vault.get(id)).filter(Boolean).map((a) => lineFor(a, st));
          const lignes = [...inv.lignes, ...add].sort((x, y) => ((x.date || "") < (y.date || "") ? -1 : 1));
          await commit({ ...inv, lignes });
          return true;
        },
      });
    },
    "del-line": async (el) => { const inv = readDraft(document, cur()); inv.lignes.splice(+el.dataset.i, 1); await commit(inv); },
    "del-draft": async () => {
      if (!(await confirmBox("Supprimer ce brouillon de facture ?", { danger: true, ok: "Supprimer" }))) return;
      BUF.delete(cur().id);
      await app.vault.remove(cur().id);
      toast("Brouillon supprimé");
      app.go("#/factures");
    },
    preview: async () => { const p = saveDraft(document, cur()); await openBlob(p.then((inv) => pdfOf(inv)), fileName(cur())); },
    emit: async () => {
      const inv = await saveDraft(document, cur());
      if (!(await confirmBox(`Émettre la facture de ${chf(invTotals(inv).total)} ? Un numéro lui sera attribué et elle ne pourra plus être modifiée (seulement annulée).`, { ok: "Émettre" }))) return;
      await emit(app.vault.get(inv.id));
    },
    pdf: async () => { const inv = cur(); await openBlob(pdfOf(inv), fileName(inv)); },
    share: async () => {
      const inv = cur();
      const r = await shareFile(await pdfOf(inv), fileName(inv), `Facture ${inv.numero}`);
      if (r === "downloaded") {
        const { openComposer } = await import("./messages.js");
        openComposer({ patient: app.vault.get(inv.patientId), invoice: inv, template: "facture", note: "Le PDF de la facture vient d'être téléchargé : joignez-le à votre message." });
      }
    },
    pay: () => payForm(cur()),
    "del-pay": async (el) => {
      if (!(await confirmBox("Supprimer ce paiement ?", { danger: true, ok: "Supprimer" }))) return;
      const inv = cur();
      const paiements = (inv.paiements || []).filter((_, i) => i !== +el.dataset.i);
      await app.vault.put({ ...inv, paiements });
    },
    more: () => {
      const inv = cur();
      const t = invTotals(inv);
      modal({
        title: `Facture ${inv.numero}`, cls: "sheet",
        body: html`<div class="menu-list">
          ${t.paid > 0 ? html`<button type="button" data-close data-m="quittance">${icon("check")}<span>Quittance (PDF)</span></button>` : ""}
          ${!inv.annulee && t.solde > 0.004 ? html`<button type="button" data-close data-m="rappel">${icon("alert")}<span>Rappel de paiement</span></button>` : ""}
          <button type="button" data-close data-m="dup">${icon("copy")}<span>Dupliquer en nouveau brouillon</span></button>
          ${!inv.annulee ? html`<button type="button" data-close data-m="cancel" class="t-err">${icon("x")}<span>Annuler la facture</span></button>` : ""}
        </div>`,
        onOpen: (d) => d.addEventListener("click", (e) => {
          const b = e.target.closest("[data-m]");
          if (b) setTimeout(() => moreAction(b.dataset.m, inv).catch((err) => toast(err.message, "err")), 30);
        }),
      });
    },
  },
};

function cur() { const id = location.hash.split("/")[2]; return app.vault.get(decodeURIComponent((id || "").split("?")[0])); }

async function moreAction(m, inv) {
  const v = app.vault;
  if (m === "quittance") await openBlob(pdfOf(inv, "quittance", { date: today() }), fileName(inv, "Quittance"));
  if (m === "rappel") await reminder(inv);
  if (m === "dup") {
    const st = getSettings(v);
    const d = await v.put({ t: "invoice", patientId: inv.patientId, type: inv.type, motif: inv.motif, date: "", delai: Number(st.facturation.delai) || 30, lignes: (inv.lignes || []).map((l) => ({ ...l, apptId: "" })), paiements: [], remarques: inv.remarques || "" });
    app.go(`#/facture/${d.id}`);
  }
  if (m === "cancel") {
    const t = invTotals(inv);
    if (!(await confirmBox(`Annuler la facture ${inv.numero} ?${t.paid > 0 ? " Des paiements sont enregistrés : pensez au remboursement." : ""} Les rendez-vous redeviennent « à facturer ».`, { danger: true, ok: "Annuler la facture" }))) return;
    await v.put({ ...inv, annulee: new Date().toISOString(), annuleePar: app.user.id });
    toast(`Facture ${inv.numero} annulée`);
  }
}
