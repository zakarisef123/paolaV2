// Import d'un fichier Excel (ou CSV) : recettes, dépenses et patients, avec aperçu avant
// l'enregistrement, sans doublons, et possibilité d'annuler un import entier.
import { html, icon, toast, modal, confirmBox, chf, emptyState, downloadBlob } from "../ui.js";
import { app } from "../state.js";
import { allPayments, MODES, DEPENSES, UNIVERS, uni } from "../model.js";
import { fmtDate, today } from "../dates.js";
import { readSheets, writeXlsx } from "../lib/sheet.js";
import { planImport } from "../lib/importer.js";

const MAX_ROWS = 5000;

export function downloadTemplate() {
  const blob = writeXlsx([
    { name: "Recettes", widths: [12, 12, 34, 24, 22, 20, 30], rows: [["Date", "Montant", "Libellé", "Patient", "Moyen de paiement", "Activité", "Notes"]] },
    { name: "Dépenses", widths: [12, 12, 36, 26, 20, 30], rows: [["Date", "Montant", "Libellé", "Catégorie", "Moyen de paiement", "Notes"]] },
    { name: "Patients", widths: [16, 18, 16, 16, 26, 22, 6, 8, 16, 18, 18, 20], rows: [["Prénom", "Nom", "Date de naissance", "Téléphone", "E-mail", "Rue", "N°", "NPA", "Localité", "Assurance", "Activité", "Notes"]] },
    { name: "Mode d'emploi", widths: [110], rows: [
      ["Comment remplir ce fichier"],
      ["Une ligne par paiement, par dépense ou par patient. Gardez la première ligne (les titres des colonnes)."],
      ["Date : 15.01.2027 ou 2027-01-15. Montant : 120 ou 120.50 (sans « CHF » si possible)."],
      ["Moyen de paiement : Espèces, TWINT, Virement, Carte ou Autre."],
      ["Activité : Homéopathie, Coaching parental, Coaching en sommeil ou Urgence."],
      ["Catégorie de dépense : Loyer, Formation, Cotisations, Assurances, Remèdes, Fournitures, Informatique, Téléphone, Déplacements, Site web, Frais bancaires ou Autre."],
      ["Patient (feuille Recettes) : « Prénom Nom », tel qu'il est enregistré dans l'admin, pour relier le paiement à son dossier."],
      ["Vos propres tableaux marchent aussi : les colonnes sont reconnues par leur titre (Date, Montant, Recette, Dépense, Libellé, Prénom, Nom…)."],
      ["Importer deux fois le même fichier ne crée pas de doublons. Un import peut être annulé en entier dans Finances → Importer."],
    ] },
  ]);
  downloadBlob(blob, "homeomed-modele-import.xlsx");
}

function existingData() {
  const v = app.vault;
  return {
    patients: v.all("patient"),
    incomes: v.all("income").map((x) => { const p = x.patientId && v.get(x.patientId); return { ...x, patientNom: p ? `${p.prenom} ${p.nom}` : x.patientNom }; }),
    expenses: v.all("expense"),
    payments: allPayments(v).map((p) => ({ date: p.date, montant: p.montant, patientId: p.invoice.patientId })),
  };
}

export function openImport() {
  let plan = null, fileName = "";
  return modal({
    title: "Importer un fichier Excel",
    wide: true,
    body: html`
      <p class="lead">Recettes, dépenses et patients sont remplis automatiquement à partir de votre tableau (Excel .xlsx, Numbers exporté en Excel, ou CSV).</p>
      <div class="row">
        <label class="btn primary">${icon("upload")} Choisir le fichier<input type="file" data-file accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden></label>
        <button type="button" class="btn ghost" data-tpl>${icon("download")} Télécharger le modèle Excel</button>
      </div>
      <p class="hint">Le fichier est lu sur cet appareil : rien n'est envoyé avant que vous cliquiez sur « Importer ». Rien n'est créé en double si vous importez deux fois le même fichier.</p>
      <div data-preview></div>
      <div data-history>${history()}</div>`,
    actions: html`<span class="grow"></span><button type="button" class="btn ghost" data-close>Fermer</button><button type="button" class="btn primary" data-go disabled>Importer</button>`,
    onOpen: (d, close) => {
      const prev = d.querySelector("[data-preview]"), go = d.querySelector("[data-go]");
      d.querySelector("[data-tpl]").addEventListener("click", downloadTemplate);
      d.querySelector("[data-file]").addEventListener("change", async (e) => {
        const f = e.target.files[0];
        e.target.value = "";
        if (!f) return;
        fileName = f.name;
        prev.innerHTML = String(html`<p class="muted">Lecture de « ${f.name} »…</p>`);
        go.disabled = true;
        try {
          if (f.size > 15_000_000) throw new Error("Fichier trop volumineux (15 Mo au maximum).");
          const sheets = await readSheets(f);
          if (sheets.reduce((s, x) => s + x.rows.length, 0) > MAX_ROWS) throw new Error(`Trop de lignes (${MAX_ROWS} au maximum par import). Coupez le fichier en plusieurs parties.`);
          plan = planImport(sheets, existingData(), { categoriesValides: Object.keys(DEPENSES), modesValides: Object.keys(MODES), universValides: Object.keys(UNIVERS) });
          prev.innerHTML = String(preview(plan, f.name));
          go.disabled = !(plan.patients.length + plan.incomes.length + plan.expenses.length);
          go.textContent = go.disabled ? "Rien à importer" : `Importer ${count(plan)} ligne${count(plan) > 1 ? "s" : ""}`;
        } catch (err) {
          plan = null;
          prev.innerHTML = String(html`<p class="t-err">${icon("alert")} ${err.message || String(err)}</p>`);
        }
      });
      go.addEventListener("click", async () => {
        if (!plan) return;
        go.disabled = true;
        d.dataset.busy = "1";
        try {
          const n = await save(plan, fileName);
          toast(`Import terminé : ${n} fiche${n > 1 ? "s" : ""} créée${n > 1 ? "s" : ""}`);
          close("ok");
        } catch (err) {
          toast(err.message || String(err), "err");
          go.disabled = false;
        } finally { delete d.dataset.busy; }
      });
      d.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-undo]");
        if (!b) return;
        e.preventDefault();
        if (await undoImport(b.dataset.undo)) d.querySelector("[data-history]").innerHTML = String(history());
      });
    },
  });
}

const count = (p) => p.patients.length + p.incomes.length + p.expenses.length;
const sumOf = (l) => l.reduce((s, x) => s + x.montant, 0);

function preview(p, name) {
  const lim = 8;
  const more = (l) => (l.length > lim ? html`<p class="small muted">… et ${l.length - lim} autre${l.length - lim > 1 ? "s" : ""}</p>` : "");
  return html`
    <div class="card">
      <header><h2>Aperçu de « ${name} »</h2></header>
      <div class="stat-tiles">
        <div><b class="num">${p.incomes.length}</b><span>recettes · ${chf(sumOf(p.incomes))}</span></div>
        <div><b class="num">${p.expenses.length}</b><span>dépenses · ${chf(sumOf(p.expenses))}</span></div>
        <div><b class="num">${p.patients.length}</b><span>patients</span></div>
        <div><b class="num">${p.skipped.length}</b><span>lignes ignorées</span></div>
      </div>
      <p class="small muted">Feuilles lues : ${p.sheets.map((s) => `${s.name} (${s.kind === "patients" ? "patients" : s.kind === "depenses" ? "dépenses" : s.kind === "recettes" ? "recettes" : s.kind ? "recettes et dépenses" : "non reconnue"})`).join(", ")}</p>
    </div>
    ${p.incomes.length ? html`<h3>Recettes</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Libellé</th><th>Patient</th><th class="hide-m">Moyen</th><th class="num">Montant</th></tr></thead><tbody>
      ${p.incomes.slice(0, lim).map((x) => html`<tr><td class="nowrap">${fmtDate(x.date, { short: true })}</td><td>${x.libelle}${x.univers ? html` <small class="faint">${uni(x.univers).court}</small>` : ""}</td><td>${x._key || ""}${x.patientId || x._patient ? html` <small class="faint">(dossier)</small>` : ""}</td><td class="hide-m small">${MODES[x.mode]}</td><td class="num">${chf(x.montant)}</td></tr>`)}
    </tbody></table></div>${more(p.incomes)}` : ""}
    ${p.expenses.length ? html`<h3>Dépenses</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Libellé</th><th class="hide-m">Catégorie</th><th class="num">Montant</th></tr></thead><tbody>
      ${p.expenses.slice(0, lim).map((x) => html`<tr><td class="nowrap">${fmtDate(x.date, { short: true })}</td><td>${x.libelle}</td><td class="hide-m small">${DEPENSES[x.categorie]}</td><td class="num">${chf(x.montant)}</td></tr>`)}
    </tbody></table></div>${more(p.expenses)}` : ""}
    ${p.patients.length ? html`<h3>Patients</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nom</th><th class="hide-m">Naissance</th><th>Contact</th></tr></thead><tbody>
      ${p.patients.slice(0, lim).map((x) => html`<tr><td>${x.prenom} ${x.nom}</td><td class="hide-m">${x.naissance ? fmtDate(x.naissance, { short: true }) : ""}</td><td class="small">${[x.tel, x.email].filter(Boolean).join(" · ")}</td></tr>`)}
    </tbody></table></div>${more(p.patients)}` : ""}
    ${p.skipped.length ? html`<details><summary>${p.skipped.length} ligne${p.skipped.length > 1 ? "s" : ""} ignorée${p.skipped.length > 1 ? "s" : ""} (voir pourquoi)</summary><ul class="small">${p.skipped.slice(0, 200).map((s) => html`<li>${s.sheet}${s.line ? ` · ligne ${s.line}` : ""} : ${s.why}</li>`)}</ul></details>` : ""}
    ${!count(p) && !p.skipped.length ? emptyState("Aucune ligne trouvée dans ce fichier.") : ""}`;
}

async function save(p, fileName) {
  const v = app.vault;
  const batch = v.newId("import");
  const clean = ({ _line, _key, _patient, ...x }) => ({ ...x, import: batch });
  // Les patients d'abord : les recettes du même fichier peuvent y être reliées.
  const patients = p.patients.map((x) => {
    const rec = clean(x);
    rec.id = v.newId("patient");
    x.id = rec.id;
    if (!rec.consentement) rec.consentement = false;
    return rec;
  });
  const incomes = p.incomes.map((x) => { const r = clean(x); if (x._patient && x._patient.id) { r.patientId = x._patient.id; r.patientNom = ""; } return r; });
  const expenses = p.expenses.map(clean);
  const all = [...patients, ...incomes, ...expenses];
  for (let i = 0; i < all.length; i += 200) await v.putMany(all.slice(i, i + 200));
  await v.put({ t: "import", id: batch, date: today(), fichier: fileName, patients: patients.length, recettes: incomes.length, depenses: expenses.length, montantRecettes: sumOf(incomes), montantDepenses: sumOf(expenses) });
  return all.length;
}

function history() {
  const list = app.vault.all("import").sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) return "";
  return html`<h3>Imports précédents</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Fichier</th><th>Contenu</th><th class="act"></th></tr></thead><tbody>
    ${list.map((b) => html`<tr><td class="nowrap">${fmtDate(b.date, { short: true })}</td><td class="small">${b.fichier || ""}</td>
      <td class="small">${[b.recettes ? `${b.recettes} recette${b.recettes > 1 ? "s" : ""}` : "", b.depenses ? `${b.depenses} dépense${b.depenses > 1 ? "s" : ""}` : "", b.patients ? `${b.patients} patient${b.patients > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ")}</td>
      <td class="act"><button type="button" class="btn xs ghost t-err" data-undo="${b.id}">${icon("trash")} Annuler l'import</button></td></tr>`)}
  </tbody></table></div>`;
}

async function undoImport(id) {
  const v = app.vault;
  const b = v.get(id);
  if (!b) return false;
  const types = ["income", "expense", "patient"];
  const recs = types.flatMap((t) => v.all(t).filter((x) => x.import === id));
  // Un patient importé qui a depuis des rendez-vous, factures ou dossiers est gardé.
  const used = new Set();
  for (const t of ["appt", "invoice", "dossier", "consult", "programme", "mdoc", "sleep", "isi"]) for (const x of v.all(t)) if (x.patientId) used.add(x.patientId);
  for (const x of v.all("income")) if (x.patientId && x.import !== id) used.add(x.patientId);
  const keep = recs.filter((x) => x.t === "patient" && used.has(x.id));
  const del = recs.filter((x) => !keep.includes(x));
  const msg = `Supprimer les ${del.length} fiche${del.length > 1 ? "s" : ""} créée${del.length > 1 ? "s" : ""} par l'import du ${fmtDate(b.date, { short: true })} (« ${b.fichier || "fichier"} ») ?` + (keep.length ? ` ${keep.length} patient${keep.length > 1 ? "s" : ""} déjà utilisé${keep.length > 1 ? "s" : ""} (rendez-vous, factures…) ser${keep.length > 1 ? "ont" : "a"} gardé${keep.length > 1 ? "s" : ""}.` : "");
  if (!(await confirmBox(msg, { danger: true, ok: "Annuler l'import", title: "Annuler un import" }))) return false;
  for (const x of del) await v.remove(x.id);
  await v.remove(id);
  toast(`Import annulé : ${del.length} fiche${del.length > 1 ? "s" : ""} supprimée${del.length > 1 ? "s" : ""}`);
  return true;
}
