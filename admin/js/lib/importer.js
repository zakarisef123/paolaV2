// Import d'un tableau Excel : reconnaît les colonnes, classe chaque ligne (recette, dépense,
// patient), et prépare les fiches à créer. Rien n'est écrit ici : la vue montre l'aperçu,
// puis enregistre. Un fichier importé deux fois ne crée pas de doublons.
import { excelDate } from "./sheet.js";

export const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const key = (s) => norm(s).replace(/ /g, "");

// Noms de colonnes reconnus (sans accents, espaces ni ponctuation).
const COLS = {
  date: ["date", "jour", "datepaiement", "datedepaiement", "dateencaissement", "datedepense", "datefacture", "le"],
  montant: ["montant", "montantchf", "somme", "prix", "total", "chf", "valeur", "montantttc", "tarif"],
  recette: ["recette", "recettes", "recettechf", "encaissement", "encaissements", "encaisse", "entree", "entrees", "credit", "revenu", "revenus", "honoraires"],
  depense: ["depense", "depenses", "depensechf", "sortie", "sorties", "debit", "charge", "charges", "achat", "achats"],
  type: ["type", "nature", "sens", "genre", "operation"],
  libelle: ["libelle", "description", "designation", "objet", "motif", "detail", "details", "intitule", "texte", "fournisseur", "prestation"],
  categorie: ["categorie", "rubrique", "compte", "poste", "categoriededepense"],
  mode: ["moyen", "mode", "moyendepaiement", "modedepaiement", "paiement", "payepar", "reglement", "payement"],
  patient: ["patient", "patiente", "client", "cliente", "nomdupatient", "nompatient", "nomprenom", "prenomnom", "personne"],
  activite: ["activite", "univers", "domaine", "service", "therapie", "specialite"],
  notes: ["notes", "note", "remarque", "remarques", "commentaire", "commentaires"],
  prenom: ["prenom", "prenoms", "firstname"],
  nom: ["nom", "nomdefamille", "lastname"],
  naissance: ["naissance", "datedenaissance", "nele", "nee", "neele", "anniversaire", "ddn"],
  tel: ["telephone", "tel", "portable", "natel", "mobile", "numero de telephone", "numerodetelephone", "phone"],
  email: ["email", "mail", "courriel", "adresseemail", "adressemail", "emailaddress"],
  rue: ["rue", "adresse", "adressepostale", "domicile"],
  no: ["no", "n", "numero", "nrue"],
  npa: ["npa", "codepostal", "cp", "zip"],
  localite: ["localite", "ville", "lieu", "commune"],
  pays: ["pays"],
  sexe: ["sexe", "genre"],
  assurance: ["assurance", "caisse", "caissemaladie", "assurancemaladie", "assureur"],
  numeroAssure: ["numeroassure", "noassure", "nassure", "numerodassure", "numerodassurance"],
  avs: ["avs", "noavs", "navs", "numeroavs"],
  source: ["source", "connu", "connupar", "commentmatrouvee", "commentmavezvousconnue", "provenance"],
};
const ALIAS = new Map();
for (const [f, list] of Object.entries(COLS)) for (const a of list) if (!ALIAS.has(a.replace(/ /g, ""))) ALIAS.set(a.replace(/ /g, ""), f);

function mapHeader(row) {
  const m = {};
  row.forEach((h, i) => {
    const k = key(h);
    if (!k) return;
    let f = ALIAS.get(k);
    if (!f) {
      // « Montant (CHF) », « Date du paiement », « Moyen de paiement utilisé »…
      for (const [a, ff] of ALIAS) if (a.length >= 4 && k.startsWith(a)) { f = ff; break; }
    }
    if (f && m[f] == null) m[f] = i;
  });
  return m;
}

// ---------------------------------------------------------------- Valeurs
export function parseAmount(v) {
  if (typeof v === "number") return isFinite(v) ? Math.round(v * 100) / 100 : null;
  let s = String(v == null ? "" : v).replace(/chf|fr\.?|sfr|\s|\u00a0|\u202f|['’]/gi, "").replace(/[–—−]/g, "-");
  s = s.replace(/[.,]-+$/, ""); // « 150.- » = 150 francs
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /-/.test(s);
  s = s.replace(/[()+-]/g, "");
  if (/,\d{1,2}$/.test(s) && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(parseFloat(s) * 100) / 100;
  return neg ? -n : n;
}

export function parseDate(v) {
  if (typeof v === "number") return v > 20000 && v < 80000 ? excelDate(v) : "";
  const s = String(v == null ? "" : v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(s.replace(/\s.*$/, ""));
  if (m) { let y = +m[3]; if (y < 100) y += y > 60 ? 1900 : 2000; return ymd(y, +m[2], +m[1]); }
  if (/^\d{5}$/.test(s)) return parseDate(+s);
  return "";
}
function ymd(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return "";
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCDate() !== d) return "";
  return dt.toISOString().slice(0, 10);
}

const has = (s, re) => re.test(norm(s));
export function guessMode(s) {
  const n = norm(s);
  if (!n) return "";
  if (/espece|cash|liquide|comptant|caisse/.test(n)) return "especes";
  if (/twint/.test(n)) return "twint";
  if (/virement|qr|bvr|banque|bancaire|banking|iban|bv|postfinance|transfert|lsv|recouvrement/.test(n)) return "virement";
  if (/carte|cb|visa|master|maestro|debit|sumup|postcard|amex|terminal|v pay|vpay/.test(n)) return "carte";
  return "autre";
}
export function guessCategorie(s) {
  const n = norm(s);
  if (!n) return "";
  const R = [
    ["loyer", /loyer|bail|location cabinet|charges locatives|cabinet/],
    ["formation", /formation|cours|seminaire|congres|supervision|atelier|certificat|diplome/],
    ["cotisations", /cotisation|asca|rme|association|membre|affiliation|ordre|federation|shi|svh|apthom/],
    ["assurances", /assurance|rc pro|responsabilite civile|axa|zurich|mobiliere|helvetia|baloise|allianz/],
    ["remedes", /remede|granule|tube|globule|materiel|boiron|heel|similasan|omida|pharmacie|teinture/],
    ["fournitures", /fourniture|papier|bureau|imprim|encre|toner|enveloppe|timbre|poste|classeur/],
    ["informatique", /informatique|logiciel|abonnement|ordinateur|mac|apple|icloud|microsoft|office|adobe|zoom|onedoc|licence|app/],
    ["telecom", /telephone|internet|swisscom|salt|sunrise|mobile|natel|wifi|fibre/],
    ["deplacements", /deplacement|train|cff|sbb|essence|carburant|parking|voiture|transport|bus|km|peage|vignette|taxi/],
    ["publicite", /publicite|site|web|communication|google|marketing|flyer|carte de visite|facebook|instagram|annonce|nextvalue|hebergement|domaine|infomaniak|netlify/],
    ["banque", /banque|frais bancaire|bancaire|frais de compte|postfinance|ubs|raiffeisen|bcv|commission|frais twint|frais sumup/],
  ];
  for (const [k, re] of R) if (re.test(n)) return k;
  return "";
}
export function guessUnivers(s) {
  const n = norm(s);
  if (!n) return "";
  if (/urgence/.test(n)) return "urgence";
  if (/sommeil|insomnie|tcc|tcci/.test(n)) return "tcci";
  if (/coaching|tdah|parental|barkley|top|parent/.test(n)) return "coaching";
  if (/homeo|homoeo|consultation|anamnese|suivi/.test(n)) return "homeo";
  return "";
}
const isExpenseWord = (s) => has(s, /depense|sortie|debit|achat|frais|charge|paye|facture fournisseur/);
const isIncomeWord = (s) => has(s, /recette|encaiss|entree|credit|revenu|honoraire|vente|paiement recu|recu/);

// ---------------------------------------------------------------- Plan d'import
// existing : { patients, incomes, expenses, payments } (fiches déjà enregistrées)
export function planImport(sheets, existing, { categoriesValides, modesValides, universValides } = {}) {
  const plan = { patients: [], incomes: [], expenses: [], skipped: [], sheets: [] };
  const okCat = (k) => (!categoriesValides || categoriesValides.includes(k) ? k : "autre");
  const okMode = (k) => (!modesValides || modesValides.includes(k) ? k : "autre");
  const okUni = (k) => (!universValides || universValides.includes(k) ? k : "");

  // Patients connus (par « prénom nom » et « nom prénom »)
  const byName = new Map();
  const addName = (p) => {
    const a = norm(`${p.prenom} ${p.nom}`), b = norm(`${p.nom} ${p.prenom}`);
    for (const k of [a, b]) if (k && !byName.has(k)) byName.set(k, p);
  };
  existing.patients.forEach(addName);
  const findPatient = (s) => (s ? byName.get(norm(s)) || null : null);

  // Compteurs de doublons : ce qui existe déjà n'est pas recréé, même si le fichier est importé deux fois.
  const counter = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const incKey = (x) => `${x.date}|${Number(x.montant).toFixed(2)}|${norm(x.libelle)}|${norm(x.patientNom || "")}`;
  const expKey = (x) => `${x.date}|${Number(x.montant).toFixed(2)}|${norm(x.libelle)}`;
  const payKey = (x) => `${x.date}|${Number(x.montant).toFixed(2)}|${x.patientId || ""}`;
  const incSeen = counter(existing.incomes, incKey), expSeen = counter(existing.expenses, expKey), paySeen = counter(existing.payments, payKey);
  const take = (m, k) => { const n = m.get(k) || 0; if (n > 0) { m.set(k, n - 1); return true; } return false; };

  // Les feuilles de patients d'abord : les paiements des autres feuilles peuvent y être reliés.
  const isPeople = (sh) => (sh.rows || []).slice(0, 15).some((r) => { const m = mapHeader(r || []); return Object.keys(m).length >= 2 && (m.prenom != null || (m.nom != null && (m.tel != null || m.email != null || m.naissance != null))) && m.montant == null && m.recette == null && m.depense == null; });
  const ordered = [...sheets.filter(isPeople), ...sheets.filter((x) => !isPeople(x))];
  for (const sh of ordered) {
    const rows = sh.rows || [];
    // Ligne d'en-tête : la première (parmi les 15 premières) qui a au moins 2 colonnes reconnues.
    let hi = -1, map = null;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const m = mapHeader(rows[i] || []);
      if (Object.keys(m).length >= 2) { hi = i; map = m; break; }
    }
    const info = { name: sh.name, kind: "", rows: 0, cols: map ? Object.keys(map) : [] };
    plan.sheets.push(info);
    if (!map) { if (rows.some((r) => r.some((c) => String(c).trim()))) plan.skipped.push({ sheet: sh.name, line: 0, why: "Colonnes non reconnues (ligne d'en-tête : Date, Montant, Libellé… ou Prénom, Nom…)" }); continue; }
    const money = map.montant != null || map.recette != null || map.depense != null;
    const people = map.prenom != null || (map.nom != null && (map.tel != null || map.email != null || map.naissance != null));
    const sname = norm(sh.name);
    const sheetKind = people && !money ? "patients" : /depense|sortie|charge|achat|frais/.test(sname) ? "depenses" : /recette|encaiss|paiement|entree|honoraire|revenu/.test(sname) ? "recettes" : money ? "finances" : "";
    info.kind = sheetKind;
    if (!sheetKind) { plan.skipped.push({ sheet: sh.name, line: hi + 1, why: "Ni montants ni patients dans cette feuille" }); continue; }
    const get = (r, f) => (map[f] != null ? r[map[f]] : "");
    const str = (r, f) => String(get(r, f) == null ? "" : get(r, f)).trim();

    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (!r.some((c) => String(c).trim())) continue;
      const line = i + 1;
      const skip = (why) => plan.skipped.push({ sheet: sh.name, line, why });
      info.rows++;

      if (sheetKind === "patients") {
        let prenom = str(r, "prenom"), nom = str(r, "nom");
        if (!prenom && nom.includes(" ")) { const w = nom.split(/\s+/); prenom = w.slice(1).join(" "); nom = w[0]; }
        if (!prenom && !nom) { skip("Prénom et nom manquants"); continue; }
        const naissance = parseDate(get(r, "naissance"));
        const dup = findPatient(`${prenom} ${nom}`);
        if (dup && (!naissance || !dup.naissance || dup.naissance === naissance)) { skip(`Patient déjà enregistré : ${prenom} ${nom}`); continue; }
        const sx = norm(str(r, "sexe"));
        const p = {
          t: "patient", prenom, nom, naissance,
          sexe: /^(f|femme|feminin|fille|madame|mme)/.test(sx) ? "F" : /^(m|homme|masculin|garcon|monsieur)/.test(sx) ? "M" : "",
          tel: str(r, "tel"), email: str(r, "email").toLowerCase(), canal: str(r, "email") && !str(r, "tel") ? "email" : "sms",
          adresse: { rue: str(r, "rue"), no: str(r, "no"), npa: str(r, "npa").replace(/\.0$/, ""), localite: str(r, "localite"), pays: (str(r, "pays") || "CH").slice(0, 2).toUpperCase() },
          assurance: str(r, "assurance"), numeroAssure: str(r, "numeroAssure"), avs: str(r, "avs"),
          univers: [okUni(guessUnivers(str(r, "activite")))].filter(Boolean), source: str(r, "source"), notes: str(r, "notes"),
          _line: `${sh.name} · ligne ${line}`,
        };
        plan.patients.push(p);
        addName(p);
        continue;
      }

      const date = parseDate(get(r, "date"));
      if (!date) { skip(str(r, "date") ? `Date illisible : « ${str(r, "date")} »` : "Date manquante"); continue; }
      const libelle = str(r, "libelle"), notes = str(r, "notes");
      const pName = str(r, "patient");
      const out = [];
      const rec = parseAmount(get(r, "recette")), dep = parseAmount(get(r, "depense"));
      if (rec) out.push(["in", Math.abs(rec)]);
      if (dep) out.push(["out", Math.abs(dep)]);
      if (!out.length) {
        const m = parseAmount(get(r, "montant"));
        if (m == null || m === 0) { skip(str(r, "montant") ? `Montant illisible : « ${str(r, "montant")} »` : "Montant manquant"); continue; }
        const tp = str(r, "type");
        let dir = tp ? (isExpenseWord(tp) ? "out" : isIncomeWord(tp) ? "in" : "") : "";
        if (!dir) dir = sheetKind === "depenses" ? "out" : sheetKind === "recettes" ? "in" : m < 0 ? "out" : "in";
        out.push([dir, Math.abs(m)]);
      }
      for (const [dir, montant] of out) {
        if (dir === "out") {
          const cat = okCat(guessCategorie(str(r, "categorie")) || guessCategorie(libelle) || "autre");
          const x = { t: "expense", date, montant, libelle: libelle || str(r, "categorie") || "Dépense", categorie: cat, mode: okMode(guessMode(str(r, "mode")) || "autre"), notes, _line: `${sh.name} · ligne ${line}` };
          if (take(expSeen, expKey(x))) { skip(`Déjà enregistrée : dépense du ${date} (${montant.toFixed(2)})`); continue; }
          plan.expenses.push(x);
        } else {
          const pt = findPatient(pName);
          const x = {
            t: "income", date, montant, mode: okMode(guessMode(str(r, "mode")) || "autre"),
            libelle: libelle || (pName ? "Séance" : "Encaissement"), univers: okUni(guessUnivers(str(r, "activite")) || guessUnivers(libelle)) || "",
            patientId: pt && pt.id ? pt.id : "", patientNom: pt ? "" : pName, _patient: pt && !pt.id ? pt : null, notes, _line: `${sh.name} · ligne ${line}`,
          };
          if (pt && pt.id && take(paySeen, payKey({ date, montant, patientId: pt.id }))) { skip(`Déjà payé par facture : ${pName}, ${date} (${montant.toFixed(2)})`); continue; }
          if (take(incSeen, incKey({ ...x, patientNom: pt ? `${pt.prenom} ${pt.nom}` : pName }))) { skip(`Déjà enregistré : encaissement du ${date} (${montant.toFixed(2)})`); continue; }
          if (pt && !x.univers && (pt.univers || []).length === 1) x.univers = pt.univers[0];
          x._key = pt ? `${pt.prenom} ${pt.nom}` : pName;
          plan.incomes.push(x);
        }
      }
    }
  }
  return plan;
}
