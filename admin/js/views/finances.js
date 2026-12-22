// Finances : encaissements, dépenses, résultat, activité, export pour la fiduciaire.
import { html, icon, toast, formModal, confirmBox, chf, chf0, round2, sel, emptyState, downloadBlob, openBlob } from "../ui.js";
import { app } from "../state.js";
import { getSettings, fullName, serviceOf, uni, invTotals, invStatus, allPayments, lineTotal, MODES, DEPENSES, UNIVERS } from "../model.js";
import { openImport } from "./import.js";
import { today, fmtDate, addMonths, MONTHS, MONTHS_SHORT } from "../dates.js";
import { chart } from "../lib/charts.js";
import { toCSV } from "../lib/csv.js";
import { shrinkImage } from "./patients.js";

const S = { year: "", tab: "apercu", cat: "" };
const C_IN = "#1C75BB", C_OUT = "#D9572B";
const sum = (list, f) => round2(list.reduce((s, x) => s + (Number(f(x)) || 0), 0));
const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : 0);

// Activité d'une ligne de facture (rendez-vous, sinon prestation).
function uniOfLine(l, st) {
  const a = l.apptId && app.vault.get(l.apptId);
  if (a && a.univers) return a.univers;
  const s = serviceOf(st, l.service || (a && a.service));
  return (s && s.univers) || "autre";
}

function hbars(rows, fmt = chf0) {
  const max = Math.max(...rows.map((r) => r[1]), 1);
  const tot = rows.reduce((s, r) => s + r[1], 0);
  return html`<div class="hbar">${rows.map(([label, val]) => html`
    <span>${label}</span><span class="b" aria-hidden="true"><i style="width:${Math.max(1.5, (val / max) * 100).toFixed(1)}%"></i></span>
    <span class="num nowrap">${fmt(val)} <small class="faint">${pctOf(val, tot)} %</small></span>`)}</div>`;
}

// ---------------------------------------------------------------- Dépense
export function openExpenseForm(e, prefill = {}) {
  const x = e || { date: today(), categorie: "autre", mode: "carte", ...prefill };
  return formModal({
    title: e ? "Dépense" : "Nouvelle dépense",
    body: html`
      <div class="fgrid keep2">
        <label class="f">Date<input type="date" name="date" required value="${x.date}"></label>
        <label class="f">Montant (CHF)<input name="montant" required inputmode="decimal" data-type="number" value="${x.montant != null ? x.montant : ""}" placeholder="0.00"></label>
      </div>
      <label class="f">Libellé<input name="libelle" required value="${x.libelle || ""}" placeholder="ex. Loyer cabinet décembre, cotisation ASCA…"></label>
      <div class="fgrid keep2">
        <label class="f">Catégorie<select name="categorie">${Object.entries(DEPENSES).map(([k, t]) => html`<option value="${k}"${sel(x.categorie, k)}>${t}</option>`)}</select></label>
        <label class="f">Payée par<select name="mode">${Object.entries(MODES).map(([k, t]) => html`<option value="${k}"${sel(x.mode, k)}>${t}</option>`)}</select></label>
      </div>
      <label class="f">Notes<textarea name="notes" rows="2">${x.notes || ""}</textarea></label>
      <label class="f">${x.fileId ? "Remplacer le justificatif" : "Justificatif (photo ou PDF, chiffré)"}<input type="file" name="file" accept="image/*,.pdf"></label>
      ${x.fileId ? html`<p class="hint">${icon("file")} ${x.fileNom || "Justificatif"} · <button type="button" class="link" data-receipt>Voir</button></p>` : ""}`,
    extra: e ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onOpen: (d) => {
      const b = d.querySelector("[data-receipt]");
      if (b) b.addEventListener("click", () => viewReceipt(x).catch((err) => toast(err.message, "err")));
    },
    onSubmit: async (data, form, close, val) => {
      if (val === "del") {
        if (!(await confirmBox("Supprimer cette dépense ?", { danger: true, ok: "Supprimer" }))) return false;
        if (e.fileId) await app.vault.deleteFile(e.fileId).catch(() => {});
        await app.vault.remove(e.id);
        toast("Dépense supprimée");
        return true;
      }
      if (!(data.montant > 0)) { toast("Indiquez un montant.", "err"); return false; }
      const rec = { ...(e || { t: "expense" }), date: data.date, montant: round2(data.montant), libelle: data.libelle, categorie: data.categorie, mode: data.mode, notes: data.notes };
      let file = form.querySelector("input[type=file]").files[0];
      if (file) {
        if (!navigator.onLine) { toast("Connexion internet nécessaire pour envoyer le justificatif.", "err"); return false; }
        file = await shrinkImage(file);
        if (file.size > 4_000_000) { toast("Fichier trop volumineux (4 Mo au maximum).", "err"); return false; }
        const fileId = app.vault.newId("expense").replace(/^expense-/, "file-");
        await app.vault.putFile(fileId, new Uint8Array(await file.arrayBuffer()));
        if (e && e.fileId) await app.vault.deleteFile(e.fileId).catch(() => {});
        Object.assign(rec, { fileId, fileNom: file.name, fileMime: file.type || "application/octet-stream" });
      }
      await app.vault.put(rec);
      toast(e ? "Dépense modifiée" : "Dépense ajoutée");
      return true;
    },
  });
}

function viewReceipt(x) {
  return openBlob(app.vault.getFile(x.fileId).then((b) => new Blob([b], { type: x.fileMime || "application/octet-stream" })), x.fileNom || "justificatif");
}

// ---------------------------------------------------------------- Encaissement libre
// Paiement saisi à la main, sans facture ni rendez-vous (séance payée en espèces, TWINT…).
const incomeWho = (x) => { const p = x.patientId && app.vault.get(x.patientId); return p ? fullName(p) : x.patientNom || ""; };
export function openIncomeForm(e, prefill = {}) {
  const v = app.vault;
  const x = e || { date: today(), mode: "twint", univers: "", ...prefill };
  const pts = v.all("patient").sort((a, b) => fullName(a).localeCompare(fullName(b), "fr"));
  return formModal({
    title: e ? "Encaissement" : "Nouvel encaissement",
    body: html`
      <div class="fgrid keep2">
        <label class="f">Date<input type="date" name="date" required value="${x.date}"></label>
        <label class="f">Montant (CHF)<input name="montant" required inputmode="decimal" data-type="number" value="${x.montant != null ? x.montant : ""}" placeholder="0.00"></label>
      </div>
      <label class="f">Libellé<input name="libelle" required value="${x.libelle || ""}" placeholder="ex. Séance de suivi, bon cadeau, atelier…"></label>
      <label class="f">Patient (facultatif)<input name="patient" list="inc-pts" value="${incomeWho(x)}" placeholder="Prénom Nom" autocomplete="off"><datalist id="inc-pts">${pts.map((p) => html`<option value="${fullName(p)}">`)}</datalist></label>
      <div class="fgrid keep2">
        <label class="f">Payé par<select name="mode">${Object.entries(MODES).map(([k, t]) => html`<option value="${k}"${sel(x.mode, k)}>${t}</option>`)}</select></label>
        <label class="f">Activité<select name="univers"><option value="">–</option>${Object.entries(UNIVERS).map(([k, u]) => html`<option value="${k}"${sel(x.univers, k)}>${u.nom}</option>`)}</select></label>
      </div>
      <label class="f">Notes<textarea name="notes" rows="2">${x.notes || ""}</textarea></label>
      <p class="hint">Pour un paiement lié à une facture, ouvrez plutôt la facture et cliquez sur « Paiement » : elle passera en « Payée ».</p>`,
    extra: e ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onSubmit: async (data, form, close, val) => {
      if (val === "del") {
        if (!(await confirmBox("Supprimer cet encaissement ?", { danger: true, ok: "Supprimer" }))) return false;
        await v.remove(e.id);
        toast("Encaissement supprimé");
        return true;
      }
      if (!(data.montant > 0)) { toast("Indiquez un montant.", "err"); return false; }
      const who = String(data.patient || "").trim();
      const nk = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
      const pt = who ? pts.find((p) => nk(fullName(p)) === nk(who) || nk(`${p.nom} ${p.prenom}`) === nk(who)) : null;
      const rec = { ...(e || { t: "income" }), date: data.date, montant: round2(data.montant), libelle: data.libelle, mode: data.mode, univers: data.univers || (pt && (pt.univers || []).length === 1 ? pt.univers[0] : ""), patientId: pt ? pt.id : "", patientNom: pt ? "" : who, notes: data.notes };
      await v.put(rec);
      toast(e ? "Encaissement modifié" : "Encaissement ajouté");
      return true;
    },
  });
}

// ---------------------------------------------------------------- Calculs de l'année
function yearData(Y) {
  const v = app.vault, st = getSettings(v);
  const inY = (d) => (d || "").slice(0, 4) === Y;
  const pays = [...allPayments(v), ...v.all("income").map((x) => ({ date: x.date, montant: x.montant, mode: x.mode, income: x }))].filter((p) => inY(p.date));
  const exps = v.all("expense").filter((e) => inY(e.date));
  const invs = v.all("invoice").filter((i) => i.numero && !i.annulee && inY(i.date));
  const t = today();
  const encM = Array(12).fill(0), depM = Array(12).fill(0);
  for (const p of pays) encM[+p.date.slice(5, 7) - 1] += Number(p.montant) || 0;
  for (const e of exps) depM[+e.date.slice(5, 7) - 1] += Number(e.montant) || 0;
  const future = (m) => Y > t.slice(0, 4) || (Y === t.slice(0, 4) && m > +t.slice(5, 7) - 1);
  const byUni = {};
  for (const i of invs) for (const l of i.lignes || []) { const u = uniOfLine(l, st); byUni[u] = (byUni[u] || 0) + lineTotal(l); }
  for (const p of pays) if (p.income) { const x = p.income, pt = x.patientId && v.get(x.patientId); const u = x.univers || (pt && (pt.univers || []).length === 1 ? pt.univers[0] : "autre"); byUni[u] = (byUni[u] || 0) + (Number(x.montant) || 0); }
  const byMode = {};
  for (const p of pays) byMode[p.mode || "autre"] = (byMode[p.mode || "autre"] || 0) + (Number(p.montant) || 0);
  const byCat = {};
  for (const e of exps) byCat[e.categorie || "autre"] = (byCat[e.categorie || "autre"] || 0) + (Number(e.montant) || 0);
  const appts = v.all("appt").filter((a) => a.kind !== "bloc" && a.patientId && inY(a.start));
  const done = appts.filter((a) => a.statut === "termine" || ((a.statut === "prevu" || a.statut === "confirme") && a.end.slice(0, 10) < t));
  return {
    pays, exps, invs,
    enc: sum(pays, (p) => p.montant), dep: sum(exps, (e) => e.montant), fact: round2(sum(invs, (i) => invTotals(i).total) + sum(pays.filter((p) => p.income), (p) => p.montant)),
    encM: encM.map((x, m) => (future(m) ? null : round2(x))), depM: depM.map((x, m) => (future(m) ? null : round2(x))),
    byUni, byMode, byCat,
    nDone: done.length, nAbs: appts.filter((a) => a.statut === "absent").length, nLate: appts.filter((a) => a.statut === "tardif").length,
    doneByUni: done.reduce((o, a) => { o[a.univers || "autre"] = (o[a.univers || "autre"] || 0) + 1; return o; }, {}),
    nNew: v.all("patient").filter((p) => p.createdAt && inY(new Date(p.createdAt).toISOString())).length,
  };
}

// Même période l'année précédente (jusqu'à aujourd'hui pour l'année en cours).
function prevSame(Y) {
  const t = today();
  const P = String(+Y - 1);
  const lim = Y === t.slice(0, 4) ? P + t.slice(4) : P + "-12-31";
  return sum([...allPayments(app.vault), ...app.vault.all("income")].filter((p) => (p.date || "").slice(0, 4) === P && p.date <= lim), (p) => p.montant);
}

// ---------------------------------------------------------------- Écran
export default {
  title: "Finances",
  deps: ["invoice", "expense", "income", "import", "appt", "patient", "settings"],
  render() {
    const v = app.vault;
    const t = today();
    const years = new Set([t.slice(0, 4)]);
    for (const i of v.all("invoice")) { if (i.date) years.add(i.date.slice(0, 4)); for (const p of i.paiements || []) if (p.date) years.add(p.date.slice(0, 4)); }
    for (const e of [...v.all("expense"), ...v.all("income")]) if (e.date) years.add(e.date.slice(0, 4));
    const Y = S.year && years.has(S.year) ? S.year : t.slice(0, 4);
    const D = yearData(Y);
    const open = v.all("invoice").filter((i) => ["emise", "partielle", "retard"].includes(invStatus(i)));
    const due = sum(open, (i) => invTotals(i).solde);
    const prev = prevSame(Y);
    const evo = prev > 0 ? Math.round(((D.enc - prev) / prev) * 100) : null;
    const res = round2(D.enc - D.dep);
    return html`
      <div class="toolbar">
        <div class="seg">
          ${[["apercu", "Vue d'ensemble"], ["encaissements", "Encaissements"], ["depenses", "Dépenses"]].map(([k, l]) => html`<button type="button" class="${S.tab === k ? "on" : ""}" data-act="tab" data-t="${k}">${l}</button>`)}
        </div>
        <select data-change="year" aria-label="Année">${[...years].sort().reverse().map((y) => html`<option value="${y}"${sel(Y, y)}>${y}</option>`)}</select>
        <span class="grow"></span>
        <button class="btn ghost sm" data-act="import" title="Importer un fichier Excel" aria-label="Importer un fichier Excel">${icon("upload")}<span class="hide-m">Importer Excel</span></button>
        <button class="btn ghost sm" data-act="export" data-y="${Y}" title="Export fiduciaire" aria-label="Export fiduciaire">${icon("download")}<span class="hide-m">Export fiduciaire</span></button>
        <button class="btn" data-act="new-inc">${icon("plus")} Encaissement</button>
        <button class="btn primary" data-act="new-exp">${icon("plus")} Dépense</button>
      </div>
      <div class="kpis">
        <div class="kpi"><span>Encaissé ${Y}</span><b>${chf0(D.enc)}</b><small>${evo == null ? `${D.pays.length} paiement${D.pays.length > 1 ? "s" : ""}` : `${evo >= 0 ? "+" : "−"}${Math.abs(evo)} % par rapport à ${+Y - 1}${Y === t.slice(0, 4) ? " à la même date" : ""}`}</small></div>
        <div class="kpi"><span>Dépenses ${Y}</span><b>${chf0(D.dep)}</b><small>${D.exps.length} dépense${D.exps.length > 1 ? "s" : ""}</small></div>
        <div class="kpi ${res < 0 ? "alert" : ""}"><span>Résultat ${Y}</span><b>${chf0(res)}</b><small>encaissé − dépenses</small></div>
        <a class="kpi" href="#/factures?f=apayer"><span>À encaisser</span><b>${chf0(due)}</b><small>${open.length} facture${open.length > 1 ? "s" : ""} ouverte${open.length > 1 ? "s" : ""}</small></a>
      </div>
      ${S.tab === "depenses" ? expensesTab(D, Y) : S.tab === "encaissements" ? paymentsTab(D, Y) : overview(D, Y)}`;
  },
  actions: {
    tab: (el) => { S.tab = el.dataset.t; app.refresh(); },
    year: (el) => { S.year = el.value; app.refresh(); },
    cat: (el) => { S.cat = el.value; app.refresh(); },
    "new-exp": () => openExpenseForm(null),
    "new-inc": () => openIncomeForm(null),
    "inc-open": (el) => openIncomeForm(app.vault.get(el.dataset.id)),
    import: () => openImport(),
    "exp-open": (el) => openExpenseForm(app.vault.get(el.dataset.id)),
    "exp-dup": async (el) => {
      const e = app.vault.get(el.dataset.id);
      if (!e) return;
      const { id, fileId, fileNom, fileMime, createdAt, createdBy, _u, _by, ...rest } = e;
      await app.vault.put({ ...rest, date: addMonths(e.date, 1) });
      toast(`Dépense copiée au ${fmtDate(addMonths(e.date, 1), { short: true })}`);
    },
    receipt: (el) => viewReceipt(app.vault.get(el.dataset.id)),
    export: (el) => exportYear(el.dataset.y),
  },
};

function overview(D, Y) {
  const uniRows = Object.entries(D.byUni).filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1]).map(([k, x]) => [uni(k).nom, x]);
  const modeRows = Object.entries(D.byMode).filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1]).map(([k, x]) => [MODES[k] || "Autre", x]);
  const catRows = Object.entries(D.byCat).filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1]).map(([k, x]) => [DEPENSES[k] || "Autre", x]);
  const hasMonths = D.encM.some((x) => x) || D.depM.some((x) => x);
  return html`
    <div class="card">
      <header><h2>Encaissements et dépenses par mois</h2></header>
      ${hasMonths ? chart({
        type: "columns", title: `Encaissements et dépenses par mois en ${Y}`, height: 240,
        labels: MONTHS_SHORT, longLabels: MONTHS.map((m) => `${m} ${Y}`),
        series: [{ name: "Encaissé", color: C_IN, values: D.encM }, { name: "Dépenses", color: C_OUT, values: D.depM }],
        fmt: chf0,
      }) : emptyState(`Aucun encaissement ni dépense en ${Y}.`)}
    </div>
    <div class="grid g2">
      <div class="card">
        <header><h2>Par activité</h2><span class="small muted">${chf0(D.fact)}</span></header>
        <p class="small muted">Factures émises et encaissements saisis à la main</p>
        ${uniRows.length ? hbars(uniRows) : emptyState("Aucune facture émise.")}
      </div>
      <div class="card">
        <header><h2>Encaissé par moyen de paiement</h2></header>
        ${modeRows.length ? hbars(modeRows) : emptyState("Aucun encaissement.")}
      </div>
      <div class="card">
        <header><h2>Activité ${Y}</h2></header>
        <div class="stat-tiles">
          <div><b class="num">${D.nDone}</b><span>rendez-vous effectués</span></div>
          <div><b class="num">${D.nNew}</b><span>nouveaux patients</span></div>
          <div><b class="num">${D.nAbs}</b><span>absences</span></div>
          <div><b class="num">${D.nLate}</b><span>annulations &lt; 24 h</span></div>
        </div>
        ${Object.keys(D.doneByUni).length ? hbars(Object.entries(D.doneByUni).sort((a, b) => b[1] - a[1]).map(([k, n]) => [uni(k).nom, n]), (n) => `${n} rdv`) : ""}
      </div>
      <div class="card">
        <header><h2>Dépenses par catégorie</h2><button class="btn xs" data-act="tab" data-t="depenses">Détail</button></header>
        ${catRows.length ? hbars(catRows) : emptyState("Aucune dépense.", html`<button class="btn sm" data-act="new-exp">${icon("plus")} Ajouter une dépense</button>`)}
      </div>
    </div>`;
}

function paymentsTab(D, Y) {
  const v = app.vault;
  const list = D.pays.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  return html`<div class="card flush">
    <header><h2>Encaissements ${Y}</h2><span class="small muted">${chf(D.enc)}</span><button class="btn xs" data-act="new-inc">${icon("plus")} Encaissement</button></header>
    ${list.length ? html`<div class="tbl-wrap"><table class="tbl cards">
      <thead><tr><th>Date</th><th>Facture / libellé</th><th>Patient</th><th class="hide-m">Moyen</th><th class="num">Montant</th></tr></thead>
      <tbody>${list.map((p) => { if (p.income) { const x = p.income; return html`<tr class="click" data-act="inc-open" data-id="${x.id}">
        <td class="nowrap">${fmtDate(p.date, { short: true })}</td>
        <td><span class="small">${x.libelle}</span></td>
        <td>${incomeWho(x)}</td>
        <td class="hide-m small">${MODES[p.mode] || "Autre"}</td>
        <td class="num">${chf(p.montant)}</td></tr>`; } const i = p.invoice; const pt = v.get(i.patientId); return html`<tr>
        <td class="nowrap">${fmtDate(p.date, { short: true })}</td>
        <td><a href="#/facture/${i.id}">${i.numero}</a></td>
        <td>${pt ? fullName(pt) : i.patientSnap ? `${i.patientSnap.prenom} ${i.patientSnap.nom}` : ""}</td>
        <td class="hide-m small">${MODES[p.mode] || "Autre"}</td>
        <td class="num">${chf(p.montant)}</td></tr>`; })}</tbody>
    </table></div>` : emptyState(`Aucun encaissement en ${Y}.`, html`<button class="btn sm" data-act="new-inc">${icon("plus")} Ajouter un encaissement</button> <button class="btn sm ghost" data-act="import">${icon("upload")} Importer Excel</button>`)}
  </div>`;
}

function expensesTab(D, Y) {
  const list = D.exps.filter((e) => !S.cat || e.categorie === S.cat).sort((a, b) => (a.date < b.date ? 1 : -1));
  return html`<div class="card flush">
    <header><h2>Dépenses ${Y}</h2>
      <select data-change="cat" aria-label="Catégorie"><option value="">Toutes les catégories</option>${Object.entries(DEPENSES).map(([k, t]) => html`<option value="${k}"${sel(S.cat, k)}>${t}</option>`)}</select>
      <span class="small muted">${chf(sum(list, (e) => e.montant))}</span></header>
    ${list.length ? html`<div class="tbl-wrap"><table class="tbl cards">
      <thead><tr><th>Date</th><th>Libellé</th><th class="hide-m">Catégorie</th><th class="num">Montant</th><th class="act"></th></tr></thead>
      <tbody>${list.map((e) => html`<tr class="click" data-act="exp-open" data-id="${e.id}">
        <td class="nowrap">${fmtDate(e.date, { short: true })}</td>
        <td>${e.libelle}${e.fileId ? html` <button type="button" class="ib" data-act="receipt" data-id="${e.id}" title="Voir le justificatif" aria-label="Voir le justificatif">${icon("file")}</button>` : ""}</td>
        <td class="hide-m small">${DEPENSES[e.categorie] || "Autre"}</td>
        <td class="num">${chf(e.montant)}</td>
        <td class="act"><button type="button" class="btn xs ghost" data-act="exp-dup" data-id="${e.id}" title="Copier au mois suivant">${icon("copy")}<span class="hide-m">Mois suivant</span></button></td></tr>`)}</tbody>
    </table></div>` : emptyState(S.cat ? "Aucune dépense dans cette catégorie." : `Aucune dépense en ${Y}.`, html`<button class="btn sm" data-act="new-exp">${icon("plus")} Ajouter une dépense</button>`)}
  </div>`;
}

// Journal recettes / dépenses de l'année (sans données de santé ni noms de patients).
function exportYear(Y) {
  const D = yearData(Y);
  const rows = [
    ...D.pays.map((p) => ({ date: p.date, type: "Recette", piece: p.income ? "Encaissement" : `Facture ${p.invoice.numero}`, cat: MODES[p.mode] || "Autre", lib: p.income ? p.income.libelle || "Honoraires" : "Honoraires", rec: p.montant, dep: "" })),
    ...D.exps.map((e) => ({ date: e.date, type: "Dépense", piece: e.fileId ? "Justificatif enregistré" : "", cat: DEPENSES[e.categorie] || "Autre", lib: e.libelle, rec: "", dep: e.montant, mode: MODES[e.mode] || "" })),
  ].sort((a, b) => (a.date < b.date ? -1 : 1));
  const csv = toCSV(rows, [
    { h: "Date", v: (r) => r.date }, { h: "Type", v: (r) => r.type }, { h: "Pièce", v: (r) => r.piece },
    { h: "Catégorie / moyen", v: (r) => r.cat }, { h: "Libellé", v: (r) => r.lib },
    { h: "Recette CHF", v: (r) => (r.rec === "" ? "" : Number(r.rec).toFixed(2)) }, { h: "Dépense CHF", v: (r) => (r.dep === "" ? "" : Number(r.dep).toFixed(2)) },
  ]);
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `homeomed-journal-${Y}.csv`);
  toast(`Journal ${Y} exporté (${rows.length} lignes)`);
}
