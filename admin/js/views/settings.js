// Paramètres : cabinet, lieux, horaires, prestations, facturation, calendrier du Mac,
// e-mails automatiques, équipe, sécurité, sauvegarde, journal des connexions.
import { html, icon, toast, formModal, modal, confirmBox, sel, chk, chf, emptyState, copyText, downloadBlob, openBlob, readForm, round2 } from "../ui.js";
import { app } from "../state.js";
import * as C from "../crypto.js";
import { api, errorText } from "../api.js";
import { getAccount, saveAccount } from "../db.js";
import { getSettings, UNIVERS, lieuAdresse, fullName, parseHours, DEFAULT_SERVICES } from "../model.js";
import { DAYS, today, addDays, fmtDate } from "../dates.js";
import { ibanValid, isQrIban, formatIban, cleanIban } from "../lib/qrbill.js";
import { invoicePdf } from "../lib/docpdf.js";
import { getConn, discover, calErrorText, clearCalCache, reconcile, calState } from "../calsync.js";
import { mailSettings, MAIL_KINDS, smsSettings, SMS_KINDS, notifyApi, notifyConfig, runNotify, notifyState } from "../notify.js";
import { smsLength, smsSender, mobileE164 } from "../lib/sms.js";
import { uniChip } from "../components.js";
import { toCSV, phoneNat } from "../lib/csv.js";
import { changePassword } from "../app.js";

const SECTIONS = [
  { id: "cabinet", label: "Cabinet", icon: "home" },
  { id: "lieux", label: "Lieux", icon: "pin" },
  { id: "horaires", label: "Horaires et agenda", icon: "clock" },
  { id: "prestations", label: "Prestations et tarifs", icon: "list" },
  { id: "facturation", label: "Facturation", icon: "invoice" },
  { id: "calendrier", label: "Calendrier du Mac", icon: "cal" },
  { id: "emails", label: "E-mails automatiques", icon: "mail" },
  // SMS automatiques (ASPSMS) : prêts mais non utilisés, les e-mails suffisent.
  // Pour les proposer : { id: "sms", label: "SMS automatiques", icon: "sms" },
  { id: "equipe", label: "Équipe", icon: "users", owner: true },
  { id: "securite", label: "Sécurité", icon: "key" },
  { id: "sauvegarde", label: "Sauvegarde", icon: "download", owner: true },
  { id: "journal", label: "Journal des connexions", icon: "eye", owner: true },
];
const ROLES = { owner: "Praticienne", full: "Accès complet (avec dossiers médicaux)", gestion: "Gestion (agenda, patients, factures – sans dossiers médicaux)" };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const WEEK = [1, 2, 3, 4, 5, 6, 0];

// Données chargées depuis le serveur (état des e-mails, équipe, journal).
const L = { status: null, credits: null, users: null, audit: null, busy: new Set() };
function load(key, fn) {
  if (L.busy.has(key)) return;
  L.busy.add(key);
  fn().then((r) => { L[key] = r; }, (e) => { L[key] = { error: errorText(e) }; })
    .finally(() => { L.busy.delete(key); if (location.hash.startsWith("#/parametres")) app.refresh(); });
}

async function saveSettings(patch, msg = "Enregistré") {
  const cur = app.vault.get("settings") || {};
  await app.vault.put({ ...cur, ...patch, t: "settings", id: "settings" });
  if (msg) toast(msg);
}
const slug = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "x";

// « 8h30-12, 13:30-18:30 » → « 08:30-12:00, 13:30-18:30 » (null si illisible).
function normHours(s) {
  const t = String(s || "").trim();
  if (!t) return "";
  const time = (x) => { const m = /^(\d{1,2})(?:\s*[:h.]\s*(\d{2}))?$/.exec(x.trim()); return m && +m[1] < 24 && (!m[2] || +m[2] < 60) ? `${m[1].padStart(2, "0")}:${m[2] || "00"}` : null; };
  const out = [];
  for (const part of t.split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
    const [a, b, extra] = part.split(/\s*[-–]\s*/);
    const ta = a && time(a), tb = b && time(b);
    if (!ta || !tb || extra != null || tb <= ta) return null;
    out.push(`${ta}-${tb}`);
  }
  return out.join(", ");
}

function glnValid(g) {
  if (!/^\d{13}$/.test(g)) return false;
  let s = 0;
  for (let i = 0; i < 12; i++) s += +g[i] * (i % 2 ? 3 : 1);
  return (10 - (s % 10)) % 10 === +g[12];
}

const SECTION_RENDER = {};
const A = {};

// ---------------------------------------------------------------- Écran
export default {
  title: "Paramètres",
  navId: "parametres",
  deps: ["settings", "calconn", "calpriv", "prefs"],
  render(args) {
    const list = SECTIONS.filter((s) => !s.owner || app.isOwner());
    const mobile = matchMedia("(max-width: 899px)").matches;
    const id = args[0] && list.some((s) => s.id === args[0]) ? args[0] : mobile ? "" : "cabinet";
    const nav = html`<nav class="set-nav" aria-label="Sections des paramètres">${list.map((s) => html`<a href="#/parametres/${s.id}" class="${s.id === id ? "on" : ""}"${s.id === id ? html` aria-current="page"` : ""}>${icon(s.icon)}<span>${s.label}</span>${mobile ? icon("right", "chev") : ""}</a>`)}</nav>`;
    if (!id) return html`<div class="card flush">${nav}</div><p class="muted small center" style="margin-top:14px">${app.user.name} · ${ROLES[app.user.role] || ""}</p>`;
    const st = getSettings(app.vault);
    let body;
    try { body = SECTION_RENDER[id](st); } catch (e) { console.error(e); body = html`<div class="card"><p>Erreur d'affichage : ${e.message}</p></div>`; }
    return html`<div class="set-wrap">
      <div class="hide-m">${nav}</div>
      <div class="set-main">${mobile ? html`<a class="btn sm ghost" href="#/parametres" style="margin-bottom:10px">${icon("left")} Paramètres</a>` : ""}${body}</div>
    </div>`;
  },
  mount(root, args) {
    const id = SECTIONS.some((s) => s.id === args[0]) ? args[0] : "";
    if ((id === "emails" || id === "sms" || id === "calendrier") && !L.status) load("status", notifyApi.status);
    if (id === "sms" && !L.credits && app.isOwner()) load("credits", notifyApi.smsCredits);
    if (id === "equipe" && !L.users && app.isOwner()) load("users", api.usersList);
    if (id === "journal" && !L.audit && app.isOwner()) load("audit", api.audit);
  },
  actions: A,
};

// ---------------------------------------------------------------- Cabinet
SECTION_RENDER.cabinet = (st) => {
  const c = st.cabinet;
  return html`<form class="card" data-submit="save-cabinet" data-guard autocomplete="off">
    <header><h2>Cabinet</h2></header>
    <p class="hint">Ces informations figurent sur les factures, dans les e-mails aux patients et dans les rendez-vous du calendrier.</p>
    <div class="fgrid">
      <label class="f">Nom du cabinet<input name="nom" required value="${c.nom}"></label>
      <label class="f">Praticienne<input name="praticienne" required value="${c.praticienne}"></label>
      <label class="f span2">Titre<input name="titre" value="${c.titre}"></label>
      <label class="f">Téléphone<input name="tel" type="tel" value="${c.tel}"></label>
      <label class="f">WhatsApp<input name="whatsapp" type="tel" value="${c.whatsapp}"></label>
      <label class="f">E-mail<input name="email" type="email" value="${c.email}"></label>
      <label class="f">Site internet<input name="site" value="${c.site}"></label>
      <label class="f span2">Mention en bas des factures<input name="mention" value="${c.mention}"></label>
    </div>
    <div class="row end"><button class="btn primary">Enregistrer</button></div>
  </form>`;
};
A["save-cabinet"] = async (form) => {
  const st = getSettings(app.vault);
  await saveSettings({ cabinet: { ...st.cabinet, ...readForm(form) } });
};

// ---------------------------------------------------------------- Lieux
SECTION_RENDER.lieux = (st) => html`<div class="card">
  <header><h2>Lieux de consultation</h2><button class="btn sm primary" data-act="lieu-edit">${icon("plus")} Ajouter</button></header>
  <ul class="list">${st.lieux.map((l) => html`<li class="li">
    <span class="li-ic">${icon(l.rue ? "pin" : l.id === "telephone" ? "phone" : "link")}</span>
    <div class="grow"><div class="t">${l.nom}</div><div class="s">${lieuAdresse(l) || "À distance (sans adresse)"}</div></div>
    <button class="btn xs" data-act="lieu-edit" data-id="${l.id}">${icon("edit")}<span class="hide-m">Modifier</span></button></li>`)}</ul>
</div>`;
A["lieu-edit"] = (el) => {
  const st = getSettings(app.vault);
  const l = el.dataset.id ? st.lieux.find((x) => x.id === el.dataset.id) : null;
  return formModal({
    title: l ? "Modifier le lieu" : "Nouveau lieu",
    body: html`
      <label class="f">Nom<input name="nom" required value="${l ? l.nom : ""}" placeholder="ex. Cabinet de Pully"></label>
      <label class="f">Complément (centre, bâtiment…)<input name="complement" value="${(l && l.complement) || ""}"></label>
      <div class="fgrid c3"><label class="f span2">Rue<input name="rue" value="${(l && l.rue) || ""}"></label><label class="f">N°<input name="no" value="${(l && l.no) || ""}"></label></div>
      <div class="fgrid c3"><label class="f">NPA<input name="npa" value="${(l && l.npa) || ""}" inputmode="numeric"></label><label class="f span2">Localité<input name="localite" value="${(l && l.localite) || ""}"></label></div>
      <p class="hint">Laissez l'adresse vide pour une consultation à distance (visioconférence, téléphone).</p>`,
    extra: l ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onSubmit: async (d, form, close, val) => {
      let lieux = st.lieux.slice();
      if (val === "del") {
        const n = app.vault.all("appt").filter((a) => a.lieu === l.id && a.start >= today()).length;
        if (n) { toast(`${n} rendez-vous à venir ont lieu à cet endroit : changez-les d'abord.`, "err", 5000); return false; }
        if (!(await confirmBox(`Supprimer le lieu « ${l.nom} » ?`, { danger: true, ok: "Supprimer" }))) return false;
        lieux = lieux.filter((x) => x.id !== l.id);
      } else if (l) {
        lieux = lieux.map((x) => (x.id === l.id ? { ...x, ...d } : x));
      } else {
        let id = slug(d.nom);
        while (lieux.some((x) => x.id === id)) id += "-2";
        lieux.push({ id, ...d });
      }
      await saveSettings({ lieux }, val === "del" ? "Lieu supprimé" : "Lieu enregistré");
      return true;
    },
  });
};

// ---------------------------------------------------------------- Horaires
SECTION_RENDER.horaires = (st) => {
  const ag = st.agenda;
  return html`<form class="card" data-submit="save-horaires" data-guard autocomplete="off">
    <header><h2>Horaires et agenda</h2></header>
    <p class="hint">Heures d'ouverture de chaque jour, par exemple « 08:30-12:00, 13:30-18:30 ». Laissez vide un jour sans consultation. Elles grisent l'agenda en dehors des heures et limitent les créneaux proposés aux patients qui changent leur rendez-vous en ligne.</p>
    <div class="hours">${WEEK.map((d) => html`<label class="hours-row"><span>${cap(DAYS[d])}</span><input name="h${d}" value="${ag.horaires[d] || ""}" placeholder="Fermé" aria-label="Horaires du ${DAYS[d]}"></label>`)}</div>
    <fieldset style="margin-top:16px"><legend>Affichage de l'agenda</legend>
      <div class="fgrid c3">
        <label class="f">Début de journée<input type="time" name="debut" value="${ag.debut}" step="1800"></label>
        <label class="f">Fin de journée<input type="time" name="fin" value="${ag.fin}" step="1800"></label>
        <label class="f">Pas de la grille<select name="pas" data-type="number">${[5, 10, 15, 30].map((n) => html`<option value="${n}"${sel(ag.pas, n)}>${n} minutes</option>`)}</select></label>
      </div>
    </fieldset>
    <div class="row end"><button class="btn primary">Enregistrer</button></div>
  </form>`;
};
A["save-horaires"] = async (form) => {
  const d = readForm(form);
  const st = getSettings(app.vault);
  const horaires = {};
  for (const wd of WEEK) {
    const h = normHours(d["h" + wd]);
    if (h == null) { toast(`Horaires du ${DAYS[wd]} illisibles. Exemple : 08:30-12:00, 13:30-18:30`, "err", 5000); form.elements["h" + wd].focus(); return; }
    horaires[wd] = h;
  }
  if (!d.debut || !d.fin || d.fin <= d.debut) { toast("La fin de journée doit être après le début.", "err"); return; }
  await saveSettings({ agenda: { ...st.agenda, debut: d.debut, fin: d.fin, pas: d.pas || 15, horaires } });
};

// ---------------------------------------------------------------- Prestations
SECTION_RENDER.prestations = (st) => html`<div class="card flush">
  <header><h2>Prestations et tarifs</h2><button class="btn sm primary" data-act="svc-edit">${icon("plus")} Ajouter</button></header>
  <p class="hint" style="padding:0 18px">Durée proposée dans l'agenda, prix facturé et code Tarif 590 imprimé sur les factures destinées aux assurances complémentaires.</p>
  <div class="tbl-wrap"><table class="tbl cards">
    <thead><tr><th>Prestation</th><th class="hide-m">Activité</th><th class="num hide-m">Durée</th><th class="hide-m">Code 590</th><th class="num">Prix</th></tr></thead>
    <tbody>${st.prestations.map((s) => html`<tr class="click" data-act="svc-edit" data-id="${s.id}">
      <td><b>${s.nom}</b>${!s.code && Number(s.prix) > 0 ? html` <span class="pill" style="--c:#b7791f">code 590 à compléter</span>` : ""}</td>
      <td class="hide-m">${uniChip(s.univers)}</td>
      <td class="num hide-m">${s.duree} min</td>
      <td class="hide-m">${s.code || html`<span class="faint">–</span>`}</td>
      <td class="num">${Number(s.prix) > 0 ? chf(s.prix) : "Offert"}</td></tr>`)}</tbody>
  </table></div></div>`;
A["svc-edit"] = (el) => {
  const st = getSettings(app.vault);
  const s = el.dataset.id ? st.prestations.find((x) => x.id === el.dataset.id) : null;
  return formModal({
    title: s ? "Modifier la prestation" : "Nouvelle prestation",
    body: html`
      <label class="f">Nom (dans l'agenda)<input name="nom" required value="${s ? s.nom : ""}"></label>
      <label class="f">Texte sur la facture<input name="libelle" value="${s ? s.libelle || "" : ""}" placeholder="Laisser vide : même texte que le nom"></label>
      <div class="fgrid">
        <label class="f">Activité<select name="univers">${Object.entries(UNIVERS).map(([k, u]) => html`<option value="${k}"${sel(s ? s.univers : "homeo", k)}>${u.nom}</option>`)}</select></label>
        <label class="f">Code Tarif 590<input name="code" value="${s ? s.code || "" : ""}" inputmode="numeric"></label>
        <label class="f">Durée (minutes)<input name="duree" type="number" min="5" max="480" step="5" required data-type="number" value="${s ? s.duree : 60}"></label>
        <label class="f">Prix (CHF, 0 = offert)<input name="prix" inputmode="decimal" required data-type="number" value="${s ? s.prix : ""}"></label>
      </div>`,
    extra: s ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onSubmit: async (d, form, close, val) => {
      let list = st.prestations.slice();
      if (val === "del") {
        if (!(await confirmBox(`Supprimer « ${s.nom} » ? Les rendez-vous déjà pris gardent leur horaire.`, { danger: true, ok: "Supprimer" }))) return false;
        list = list.filter((x) => x.id !== s.id);
      } else {
        if (!(d.prix >= 0) || !(d.duree >= 5)) { toast("Durée ou prix invalide.", "err"); return false; }
        const rec = { nom: d.nom, libelle: d.libelle, univers: d.univers, code: d.code, duree: Math.round(d.duree), prix: round2(d.prix) };
        if (s) list = list.map((x) => (x.id === s.id ? { ...x, ...rec } : x));
        else { let id = slug(d.nom); while (list.some((x) => x.id === id)) id += "-2"; list.push({ id, ...rec }); }
      }
      await saveSettings({ prestations: list }, val === "del" ? "Prestation supprimée" : "Prestation enregistrée");
      return true;
    },
  });
};

// ---------------------------------------------------------------- Facturation
function ibanHint(v) {
  const i = cleanIban(v);
  if (!i) return "Nécessaire pour imprimer la QR-facture au bas des factures.";
  if (!ibanValid(i)) return "IBAN non valable : vérifiez les chiffres.";
  return isQrIban(i) ? "QR-IBAN : les factures portent une référence QR, la banque rapproche les paiements automatiquement." : "IBAN valable : les factures portent une référence créancier (SCOR).";
}
SECTION_RENDER.facturation = (st) => {
  const f = st.facturation;
  return html`<form class="card" data-submit="save-facturation" data-guard id="fact-form" autocomplete="off">
    <header><h2>Facturation</h2><button type="button" class="btn sm" data-act="inv-demo">${icon("eye")} Facture exemple</button></header>
    <fieldset><legend>Compte pour la QR-facture</legend>
      <label class="f">IBAN ou QR-IBAN<input name="iban" value="${formatIban(f.iban)}" data-input="iban-check" spellcheck="false" autocapitalize="characters" placeholder="CH00 0000 0000 0000 0000 0"></label>
      <p class="hint" data-iban>${ibanHint(f.iban)}</p>
      <label class="f">Titulaire du compte<input name="titulaire" value="${f.titulaire}"></label>
      <div class="fgrid c3"><label class="f span2">Rue<input name="rue" value="${f.rue}"></label><label class="f">N°<input name="no" value="${f.no}"></label></div>
      <div class="fgrid c3"><label class="f">NPA<input name="npa" value="${f.npa}" inputmode="numeric"></label><label class="f">Localité<input name="localite" value="${f.localite}"></label><label class="f">Pays<input name="pays" value="${f.pays}" maxlength="2" autocapitalize="characters"></label></div>
    </fieldset>
    <fieldset><legend>Tarif 590 (assurances complémentaires)</legend>
      <div class="fgrid">
        <label class="f">N° RCC<input name="rcc" value="${f.rcc}" placeholder="ex. A123456" autocapitalize="characters"></label>
        <label class="f">GLN<input name="gln" value="${f.gln}" inputmode="numeric" placeholder="13 chiffres"></label>
      </div>
      <label class="check"><input type="checkbox" name="tarif590"${chk(f.tarif590)}> Nouvelles factures au format Tarif 590 par défaut</label>
      <p class="hint">Les codes de chaque prestation se règlent dans « Prestations et tarifs ».</p>
    </fieldset>
    <fieldset><legend>Paiement</legend>
      <div class="fgrid">
        <label class="f">Délai de paiement<select name="delai" data-type="number">${[10, 15, 20, 30, 45, 60].map((n) => html`<option value="${n}"${sel(f.delai, n)}>${n} jours</option>`)}</select></label>
        <label class="f">Annulation à moins de 24 h<select name="tardifPct" data-type="number">${[0, 50, 100].map((n) => html`<option value="${n}"${sel(f.tardifPct, n)}>${n === 0 ? "Non facturée" : n + " % du tarif"}</option>`)}</select></label>
      </div>
      <label class="f">Texte sous le total<textarea name="texte" rows="2">${f.texte}</textarea></label>
    </fieldset>
    <div class="row end"><button class="btn primary">Enregistrer</button></div>
  </form>`;
};
A["iban-check"] = (el) => { const p = document.querySelector("[data-iban]"); if (p) p.textContent = ibanHint(el.value); };
async function saveFacturation(form, quiet = false) {
  const d = readForm(form);
  const st = getSettings(app.vault);
  const iban = cleanIban(d.iban);
  if (iban && !ibanValid(iban)) { toast("IBAN non valable.", "err"); return false; }
  const gln = String(d.gln || "").replace(/\D/g, "");
  if (gln && !glnValid(gln)) { toast("GLN non valable (13 chiffres).", "err"); return false; }
  const rcc = String(d.rcc || "").toUpperCase().replace(/[\s.]/g, "");
  if (rcc && !/^[A-Z]\d{6}$/.test(rcc)) { toast("N° RCC : une lettre suivie de 6 chiffres (ex. A123456).", "err"); return false; }
  await saveSettings({ facturation: { ...st.facturation, ...d, iban, gln, rcc, pays: String(d.pays || "CH").toUpperCase(), tarif590: !!d.tarif590 } }, quiet ? "" : "Enregistré");
  return true;
}
A["save-facturation"] = (form) => saveFacturation(form);
A["inv-demo"] = () => {
  const form = document.getElementById("fact-form");
  const make = (form ? saveFacturation(form, true) : Promise.resolve(true)).then((ok) => {
    if (!ok) throw new Error("Corrigez d'abord les informations.");
    const st = getSettings(app.vault);
    const svcs = st.prestations.filter((s) => Number(s.prix) > 0).slice(0, 2);
    const d = today();
    const inv = {
      t: "invoice", type: st.facturation.tarif590 ? "590" : "simple", motif: "maladie", numero: d.slice(0, 4) + "-000", date: d,
      delai: st.facturation.delai, echeance: addDays(d, Number(st.facturation.delai) || 30), paiements: [],
      lignes: svcs.map((s, i) => ({ date: addDays(d, -7 * (svcs.length - i)), code: s.code || "", libelle: s.libelle || s.nom, qte: 1, prix: Number(s.prix) })),
      patientSnap: { prenom: "Marie", nom: "Exemple", naissance: "1985-04-12", sexe: "F", rue: "Avenue de l'Exemple", no: "12", npa: "1000", localite: "Lausanne", pays: "CH", assurance: "Assurance Exemple", numeroAssure: "123.456.789" },
    };
    return invoicePdf(inv, st, null);
  });
  return openBlob(make, "facture-exemple.pdf");
};

// ---------------------------------------------------------------- Calendrier du Mac
SECTION_RENDER.calendrier = () => {
  const v = app.vault;
  const conn = getConn();
  const owner = app.isOwner();
  if (!conn) {
    return html`<div class="card">
      <header><h2>Calendrier du Mac</h2></header>
      <p>Reliez le calendrier iCloud de votre Mac : chaque rendez-vous créé ou modifié ici y apparaît aussitôt (Mac, iPhone, iPad), et vos autres engagements s'affichent dans l'agenda.</p>
      <ol class="howto">
        <li>Sur le Mac, dans l'app Calendrier, créez si possible un calendrier iCloud nommé « HOMEOMED » pour les rendez-vous des patients.</li>
        <li>Sur <b>account.apple.com</b>, ouvrez « Connexion et sécurité » › « Mots de passe pour les apps » et créez un mot de passe nommé « HOMEOMED ».</li>
        <li>Cliquez sur « Relier » et saisissez votre identifiant Apple et ce mot de passe pour app.</li>
      </ol>
      ${owner ? html`<button class="btn primary" data-act="cal-connect">${icon("link")} Relier le calendrier</button>` : html`<p class="muted">Seule la praticienne peut relier son calendrier.</p>`}
    </div>`;
  }
  const appts = v.all("appt").filter((a) => a.start >= addDays(today(), -1));
  const errs = appts.filter((a) => calState(a) === "error");
  const pend = appts.filter((a) => calState(a) === "pending").length;
  const shared = conn.t === "calconn";
  return html`<div class="card">
    <header><h2>Calendrier du Mac</h2>${errs.length ? html`<span class="pill" style="--c:var(--err)">${errs.length} erreur${errs.length > 1 ? "s" : ""}</span>` : pend ? html`<span class="pill" style="--c:var(--warn)">${pend} en attente</span>` : html`<span class="pill" style="--c:var(--ok)">À jour</span>`}</header>
    <dl class="kv">
      <dt>Compte</dt><dd>${conn.user}</dd>
      <dt>Rendez-vous ajoutés dans</dt><dd><i class="dot" style="--c:${conn.target ? conn.target.color : "#8a9096"};display:inline-block"></i> ${conn.target ? conn.target.name : "–"}</dd>
      <dt>Affichés dans l'agenda</dt><dd>${(conn.show || []).length ? conn.show.map((c) => c.name).join(", ") : "Aucun autre calendrier"}</dd>
      ${app.users.length > 1 ? html`<dt>Équipe</dt><dd>${shared ? "Connexion utilisée aussi par l'équipe" : "Connexion personnelle (les rendez-vous créés par l'équipe sont envoyés dès que vous ouvrez l'espace admin)"}</dd>` : ""}
    </dl>
    ${errs.length ? html`<div class="note err" style="margin:12px 0">${icon("alert")}<span>${errs.length} rendez-vous n'ont pas pu être envoyés (${(errs[0].cal || {}).err || "erreur"}). Si le mot de passe pour app a été supprimé, reliez à nouveau le calendrier.</span></div>` : ""}
    <div class="row" style="margin-top:12px">
      <button class="btn" data-act="cal-retry">${icon("sync")} Renvoyer maintenant</button>
      ${owner ? html`<button class="btn" data-act="cal-connect">${icon("edit")} Modifier</button><span class="grow"></span><button class="btn ghost t-err" data-act="cal-off">Déconnecter</button>` : ""}
    </div>
  </div>
  ${owner ? html`<div class="card">
    <header><h2>Calendriers abonnés</h2><button class="btn sm" data-act="feed-add">${icon("plus")} Ajouter</button></header>
    <p class="hint">Adresses « webcal:// » ou « https://….ics » d'autres calendriers à afficher dans l'agenda (lecture seule). Leurs événements comptent aussi comme occupés pour les créneaux proposés sur le site.</p>
    ${(conn.feeds || []).length ? html`<ul class="list">${conn.feeds.map((f, i) => html`<li class="li"><i class="dot" style="--c:${f.color || "#8a9096"}"></i><div class="grow"><div class="t">${f.name}</div><div class="s ellipsis">${f.url}</div></div><button class="ib" data-act="feed-del" data-i="${i}" aria-label="Retirer">${icon("trash")}</button></li>`)}</ul>` : ""}
  </div>` : ""}
  ${srvCalCard(L.status)}`;
};

// ---------------------------------------------------------------- Accès du serveur au calendrier
// Le serveur lit le calendrier même quand l'espace admin est fermé : créneaux libres pour
// les patients qui changent d'horaire et pour les appels découverte du site, qu'il inscrit
// aussitôt dans le calendrier des rendez-vous.
const srvCalPayload = (c) => ({
  user: c.user, pass: c.pass,
  calendars: [...new Set([...(c.show || []).map((x) => x.url), c.target && c.target.url].filter(Boolean))],
  target: c.target ? c.target.url : "", feeds: (c.feeds || []).map((f) => f.url), privacy: c.privacy || "full",
});
function srvCalCard(S) {
  const c = getConn();
  if (!app.isOwner() || !c) return "";
  const on = !!(S && S.caldav);
  const cd = on ? S.caldav : null;
  const n = (k, one, many) => `${k} ${k > 1 ? many : one}`;
  return html`<div class="card">
    <header><h2>Réservations du site</h2>${S && !S.error ? (on ? html`<span class="pill" style="--c:var(--ok)">Activé</span>` : html`<span class="pill" style="--c:var(--warn)">À activer</span>`) : ""}</header>
    <p class="small">Les appels découverte réservés sur le site (TDAH, coaching en sommeil) s'inscrivent aussitôt dans le calendrier « ${c.target ? c.target.name : "–"} », et le site ne propose que des heures libres : rendez-vous de l'agenda, de OneDoc et autres engagements des calendriers affichés et abonnés. Les patients qui changent d'horaire en ligne voient aussi ces heures à jour.</p>
    <p class="hint">Si vos rendez-vous OneDoc arrivent dans un calendrier iCloud, cochez-le dans « Calendriers affichés » (Modifier) ; sinon, ajoutez son lien d'abonnement dans « Calendriers abonnés ». Le serveur garde votre mot de passe pour app et ne garde que les heures occupées, sans les titres. Vous pouvez retirer cet accès à tout moment, ou supprimer le mot de passe pour app sur account.apple.com.</p>
    ${cd ? html`<p class="small muted">Lus par le serveur : ${n(cd.calendars, "calendrier", "calendriers")}${cd.feeds ? ` et ${n(cd.feeds, "calendrier abonné", "calendriers abonnés")}` : ""}${S.calls ? ` · ${n(S.calls, "appel réservé", "appels réservés")} sur le site à venir` : ""}.</p>` : ""}
    ${S && S.error ? html`<p class="small t-err">État du serveur illisible : ${S.error}</p>` : ""}
    <div class="row">${!S ? html`<span class="muted small">Chargement…</span>` : on ? html`<button class="btn" data-act="srv-cal" data-on="1">${icon("sync")} Mettre à jour</button><span class="grow"></span><button class="btn ghost t-err" data-act="srv-cal" data-on="0">Retirer l'accès</button>` : html`<button class="btn primary" data-act="srv-cal" data-on="1">Autoriser le serveur</button>`}</div>
  </div>`;
}
// Calendriers modifiés dans l'espace admin : la copie gardée par le serveur suit.
async function syncSrvCal() {
  if (!app.isOwner() || !navigator.onLine) return;
  try {
    const s = L.status && !L.status.error ? L.status : await notifyApi.status();
    const c = getConn();
    if (!s || !s.caldav || !c) return;
    await notifyApi.secrets({ caldav: srvCalPayload(c) });
    L.status = null;
  } catch { /* renvoyé au prochain « Mettre à jour » */ }
}
A["cal-retry"] = () => { clearCalCache(); reconcile(); toast("Envoi en cours…", "info"); };
A["cal-off"] = async () => {
  if (!(await confirmBox("Déconnecter le calendrier du Mac ? Les rendez-vous déjà envoyés y restent ; les prochains n'y seront plus ajoutés.", { danger: true, ok: "Déconnecter" }))) return;
  if (app.isOwner()) {
    try { const s = L.status || (await notifyApi.status()); if (s && s.caldav) await notifyApi.secrets({ caldav: null }); } catch { /* déjà retiré */ }
    L.status = null;
  }
  const v = app.vault;
  for (const p of v.all("calpriv")) await v.remove(p.id);
  if (v.get("calconn")) await v.remove("calconn");
  clearCalCache();
  toast("Calendrier déconnecté");
};
A["cal-connect"] = async () => {
  const prev = getConn();
  const res = await formModal({
    title: "Relier le calendrier (iCloud)",
    submit: "Rechercher mes calendriers",
    body: html`
      <p class="small">Utilisez un <b>mot de passe pour app</b> créé sur account.apple.com (« Connexion et sécurité » › « Mots de passe pour les apps »), pas le mot de passe habituel de l'identifiant Apple.</p>
      <label class="f">Identifiant Apple<input name="user" type="email" required autocomplete="off" value="${prev ? prev.user : ""}"></label>
      <label class="f">Mot de passe pour app<input name="pass" type="password" autocomplete="off" ${prev ? "" : "required"} placeholder="${prev ? "Inchangé" : "xxxx-xxxx-xxxx-xxxx"}"></label>
      <details class="small"><summary>Autre serveur que iCloud</summary><label class="f" style="margin-top:8px">Adresse du serveur CalDAV<input name="server" value="${(prev && prev.server) || "https://caldav.icloud.com"}"></label></details>`,
    onSubmit: async (d) => {
      const pass = d.pass || (prev && prev.user === d.user ? prev.pass : "");
      if (!pass) { toast("Saisissez le mot de passe pour app.", "err"); return false; }
      if (!navigator.onLine) { toast("Connexion internet nécessaire.", "err"); return false; }
      try {
        const info = await discover({ server: d.server || "https://caldav.icloud.com", user: d.user, pass });
        if (!info.calendars.length) { toast("Aucun calendrier trouvé sur ce compte.", "err"); return false; }
        return { user: d.user, pass, server: d.server || "https://caldav.icloud.com", info };
      } catch (e) { toast(calErrorText(e), "err", 7000); return false; }
    },
  });
  if (res && res.info) await chooseCalendars(res, prev);
};
function chooseCalendars(res, prev) {
  const cals = res.info.calendars;
  const writable = cals.filter((c) => !c.readOnly);
  if (!writable.length) { toast("Aucun calendrier modifiable sur ce compte.", "err"); return; }
  const target = (prev && prev.target && writable.find((c) => c.url === prev.target.url)) || writable.find((c) => /homeomed|cabinet|patient/i.test(c.name)) || writable[0];
  const shown = new Set(prev && prev.show ? prev.show.map((c) => c.url) : cals.map((c) => c.url));
  return formModal({
    title: "Choisir les calendriers",
    body: html`
      <p class="f" style="margin-bottom:6px">Calendrier où ajouter les rendez-vous</p>
      <div class="checks col">${writable.map((c) => html`<label class="check"><input type="radio" name="target" value="${c.url}"${chk(c.url === target.url)}><span><i class="dot" style="--c:${c.color};display:inline-block"></i> ${c.name}</span></label>`)}</div>
      <p class="f" style="margin:14px 0 6px">Calendriers affichés dans l'agenda</p>
      <div class="checks col">${cals.map((c) => html`<label class="check"><input type="checkbox" name="show" value="${c.url}" data-type="list"${chk(shown.has(c.url))}><span><i class="dot" style="--c:${c.color};display:inline-block"></i> ${c.name}</span></label>`)}</div>
      ${app.users.length > 1 ? html`<label class="check" style="margin-top:12px"><input type="checkbox" name="shared"${chk(prev && prev.t === "calconn")}> Utiliser cette connexion aussi pour l'équipe : les rendez-vous qu'elle crée arrivent aussitôt sur le Mac.</label>` : ""}
      <p class="hint">Le mot de passe pour app est chiffré avec vos données : le serveur ne peut pas le lire.</p>`,
    onSubmit: async (d) => {
      const t = cals.find((c) => c.url === d.target);
      if (!t) { toast("Choisissez le calendrier des rendez-vous.", "err"); return false; }
      const pick = ({ url, name, color }) => ({ url, name, color });
      const rec = { user: res.user, pass: res.pass, server: res.server, target: pick(t), show: cals.filter((c) => (d.show || []).includes(c.url)).map(pick), feeds: (prev && prev.feeds) || [], enabled: true, at: Date.now() };
      const v = app.vault;
      if (d.shared) {
        await v.put({ ...rec, t: "calconn", id: "calconn" });
        for (const p of v.all("calpriv")) await v.remove(p.id);
      } else {
        const p = v.all("calpriv")[0];
        await v.put({ ...(p || {}), ...rec, t: "calpriv" });
        if (v.get("calconn")) await v.remove("calconn");
      }
      clearCalCache();
      reconcile();
      syncSrvCal();
      toast("Calendrier relié : les rendez-vous y sont envoyés.");
      return true;
    },
  });
}
async function saveConn(patch) {
  const c = getConn();
  if (c) await app.vault.put({ ...c, ...patch });
  clearCalCache();
  if (patch.feeds) syncSrvCal();
}
A["feed-add"] = () => formModal({
  title: "Ajouter un calendrier abonné",
  body: html`<label class="f">Nom<input name="name" required placeholder="ex. Vacances scolaires"></label>
    <label class="f">Adresse<input name="url" required placeholder="webcal://… ou https://….ics" spellcheck="false" autocapitalize="none"></label>`,
  onSubmit: async (d) => {
    const url = d.url.replace(/^webcal:/i, "https:");
    if (!/^https:\/\/[^\s]+$/i.test(url)) { toast("Adresse invalide.", "err"); return false; }
    const c = getConn();
    const colors = ["#8a9096", "#7a5c2e", "#365f7a", "#5E4FA2"];
    await saveConn({ feeds: [...(c.feeds || []), { name: d.name, url, color: colors[(c.feeds || []).length % colors.length] }] });
    return true;
  },
});
A["feed-del"] = async (el) => { const c = getConn(); await saveConn({ feeds: (c.feeds || []).filter((_, i) => i !== +el.dataset.i) }); };

// ---------------------------------------------------------------- E-mails automatiques
const TPL_VARS = "{prenom} {nom} {date} {jour} {heure} {fin} {lieu} {adresse} {prestation} {details} {changer} {telephone} {email} {site} {signature}";
SECTION_RENDER.emails = (st) => {
  const m = mailSettings(st);
  const owner = app.isOwner();
  const S = L.status;
  const smtpOk = !!(S && S.smtp);
  const ns = notifyState();
  const physical = st.lieux.filter((l) => l.rue);
  return html`
    <div class="card">
      <header><h2>E-mails automatiques aux patients</h2>${m.on ? html`<span class="pill" style="--c:var(--ok)">Activés</span>` : html`<span class="pill">Désactivés</span>`}</header>
      <p>Chaque patient qui a une adresse e-mail reçoit une confirmation à la prise de rendez-vous, un rappel 24 h avant, un message si le rendez-vous est déplacé ou annulé, et un lien pour changer lui-même son horaire jusqu'à ${m.delaiH} h avant, si un créneau est libre. Vous êtes prévenue à chaque changement. Les personnes qui réservent un appel découverte sur le site reçoivent aussi la confirmation et le rappel.</p>
      <p class="hint">Pour ces envois, le serveur garde seulement, pour les rendez-vous à venir : prénom, nom, e-mail, horaire, lieu et prestation (jamais de données médicales). Elles sont effacées 2 jours après le rendez-vous. Un rendez-vous peut être exclu des e-mails depuis sa fiche.</p>
      ${S && S.error ? html`<div class="note err">${icon("alert")}<span>État du serveur indisponible : ${S.error}</span></div>` : ""}
      <dl class="kv">
        <dt>Serveur d'envoi</dt><dd>${!S ? "…" : smtpOk ? html`${icon("check")} ${S.smtp.from || S.smtp.user} <span class="faint">(${S.smtp.host})</span>` : html`<span class="t-err">Pas encore réglé</span>`}</dd>
        ${m.on && S && !S.error ? html`<dt>Rendez-vous suivis</dt><dd>${S.upcoming} à venir</dd>
          <dt>Dernier passage</dt><dd>${S.lastCron ? new Date(S.lastCron).toLocaleString("fr-CH", { dateStyle: "short", timeStyle: "short" }) : "pas encore"}</dd>` : ""}
        ${ns.error ? html`<dt>Synchronisation</dt><dd class="t-err">${ns.error}</dd>` : ""}
      </dl>
      ${S && (S.errors || []).length ? html`<details class="small" style="margin-top:8px"><summary>Derniers incidents (${S.errors.length})</summary><ul class="plain">${S.errors.map((e) => html`<li>${new Date(e.t).toLocaleString("fr-CH", { dateStyle: "short", timeStyle: "short" })} · ${e.kind} · ${e.err}</li>`)}</ul></details>` : ""}
      <div class="row" style="margin-top:14px">
        ${m.on ? html`<button class="btn" data-act="mail-toggle" data-on="0">Désactiver</button><button class="btn ghost" data-act="mail-sync">${icon("sync")} Synchroniser maintenant</button>`
          : owner ? html`<button class="btn primary" data-act="mail-toggle" data-on="1"${smtpOk ? "" : html` disabled title="Réglez d'abord le serveur d'envoi"`}>Activer les e-mails automatiques</button>` : html`<p class="muted small">Seule la praticienne peut activer les e-mails.</p>`}
        <button class="btn ghost" data-act="mail-refresh">Actualiser l'état</button>
      </div>
    </div>

    ${owner ? html`<form class="card" data-submit="save-smtp" data-guard autocomplete="off">
      <header><h2>Serveur d'envoi (votre boîte e-mail)</h2></header>
      <p class="hint">Les e-mails partent de votre propre adresse, avec les réglages SMTP de votre fournisseur. Le mot de passe est gardé sur le serveur et n'est jamais réaffiché.</p>
      <label class="f">Fournisseur<select data-change="smtp-preset" name="preset">
        <option value="">Choisir pour préremplir…</option>
        ${SMTP_PRESETS.map((p, i) => html`<option value="${i}">${p.nom}</option>`)}
      </select></label>
      <div class="fgrid">
        <label class="f">Serveur SMTP<input name="host" required value="${(S && S.smtp && S.smtp.host) || ""}" placeholder="ex. mail.infomaniak.com" spellcheck="false" autocapitalize="none"></label>
        <label class="f">Port<select name="port" data-type="number">${[465, 587].map((n) => html`<option value="${n}"${sel((S && S.smtp && S.smtp.port) || 465, n)}>${n}${n === 465 ? " (SSL)" : " (STARTTLS)"}</option>`)}</select></label>
        <label class="f">Identifiant<input name="user" required value="${(S && S.smtp && S.smtp.user) || ""}" autocomplete="off" spellcheck="false" autocapitalize="none" placeholder="souvent l'adresse e-mail"></label>
        <label class="f">Mot de passe<input name="pass" type="password" autocomplete="new-password" placeholder="${smtpOk ? "Inchangé" : ""}"${smtpOk ? "" : " required"}></label>
        <label class="f span2">Adresse d'expédition<input name="from" type="email" value="${(S && S.smtp && S.smtp.from) || st.cabinet.email}"></label>
      </div>
      <div class="row">
        <button class="btn primary">Enregistrer</button>
        ${smtpOk ? html`<button type="button" class="btn" data-act="smtp-test">${icon("mail")} Envoyer un e-mail de test</button><span class="grow"></span><button type="button" class="btn ghost t-err" data-act="smtp-del">Supprimer</button>` : ""}
      </div>
    </form>` : ""}

    <form class="card" data-submit="save-mail" data-guard autocomplete="off">
      <header><h2>Réglages</h2></header>
      <fieldset><legend>E-mails envoyés</legend>
        ${Object.entries(MAIL_KINDS).map(([k, x]) => html`<label class="check"><input type="checkbox" name="k_${k}"${chk(m.enabled[k])}> ${x.nom}</label>`)}
      </fieldset>
      <fieldset><legend>Changement d'horaire par le patient</legend>
        <label class="check"><input type="checkbox" name="reschedOn"${chk(m.reschedOn)}> Proposer un lien pour choisir un autre horaire libre</label>
        <div class="fgrid">
          <label class="f">Jusqu'à<select name="delaiH" data-type="number">${[12, 24, 48, 72].map((n) => html`<option value="${n}"${sel(m.delaiH, n)}>${n} h avant le rendez-vous</option>`)}</select></label>
          <label class="f">Nombre de changements<select name="maxChanges" data-type="number">${[1, 2, 3].map((n) => html`<option value="${n}"${sel(m.maxChanges, n)}>${n} au plus par rendez-vous</option>`)}</select></label>
          <label class="f">Créneaux proposés toutes les<select name="pas" data-type="number">${[15, 30, 60].map((n) => html`<option value="${n}"${sel(m.pas, n)}>${n} minutes</option>`)}</select></label>
          <label class="f">Sur une période de<select name="fenetre" data-type="number">${[14, 21, 28, 42, 60].map((n) => html`<option value="${n}"${sel(m.fenetre, n)}>${n} jours</option>`)}</select></label>
        </div>
        ${physical.length > 1 ? html`<p class="f" style="margin-bottom:4px">Lieu de travail selon le jour</p>
          <p class="hint">Un rendez-vous au cabinet ne peut être déplacé que sur un jour où vous y travaillez (rien de coché : tous les jours ouverts).</p>
          <div class="lieux-jours">${WEEK.filter((d) => st.agenda.horaires[d]).map((d) => html`<div><b>${cap(DAYS[d])}</b>${physical.map((l) => html`<label class="check"><input type="checkbox" name="lj_${d}" value="${l.id}" data-type="list"${chk((m.lieuxJour[d] || []).includes(l.id))}> ${l.nom}</label>`)}</div>`)}</div>
          <p class="hint">Un lieu tenu une seule semaine du mois (Fribourg : le 2e jeudi, toujours entre le 8 et le 14) prend toute la journée cette semaine-là. Horaires propres au lieu : laissez vide pour ceux de l'agenda.</p>
          <div class="fgrid">${physical.map((l) => html`<label class="f">${l.nom}<select name="lm_${l.id}"><option value="">Chaque semaine</option>${[[1, "1re semaine du mois (du 1er au 7)"], [2, "2e semaine du mois (du 8 au 14)"], [3, "3e semaine du mois (du 15 au 21)"], [4, "4e semaine du mois (du 22 au 28)"]].map(([n, t]) => html`<option value="${n}"${sel((m.lieuxMois[l.id] || []).join(), String(n))}>${t}</option>`)}</select></label>
            <label class="f">Horaires à ${l.localite || l.nom}<input name="lh_${l.id}" value="${m.lieuxHeures[l.id] || ""}" placeholder="Ceux de l'agenda" spellcheck="false"></label>`)}</div>` : ""}
        <p class="hint">Les jours fériés vaudois et fribourgeois, vos absences dans l'agenda et les événements de votre calendrier ne sont jamais proposés.</p>
      </fieldset>
      <fieldset><legend>Adresses</legend>
        <div class="fgrid">
          <label class="f">Nom de l'expéditeur<input name="fromName" value="${m.fromName}" placeholder="${st.cabinet.praticienne} – ${st.cabinet.nom}"></label>
          <label class="f">Réponses des patients à<input name="replyTo" type="email" value="${m.replyTo}" placeholder="${st.cabinet.email}"></label>
          <label class="f">Alertes de changement à<input name="notifyEmail" type="email" value="${m.notifyEmail}" placeholder="${st.cabinet.email}"></label>
          <label class="f">Adresse du site (liens)<input name="siteUrl" value="${m.siteUrl}" placeholder="${location.origin}" spellcheck="false" autocapitalize="none"></label>
        </div>
      </fieldset>
      <div class="row end"><button class="btn primary">Enregistrer</button></div>
    </form>

    <div class="card">
      <header><h2>Textes des e-mails</h2></header>
      <p class="hint">Champs remplis automatiquement : ${TPL_VARS}.</p>
      <ul class="list">${Object.entries(MAIL_KINDS).map(([k, x]) => html`<li class="li">
        <div class="grow"><div class="t">${x.nom}</div><div class="s">${m.templates[k] ? "Texte personnalisé" : "Texte proposé"}</div></div>
        <button class="btn xs" data-act="tpl-preview" data-k="${k}">${icon("eye")}<span class="hide-m">Aperçu</span></button>
        <button class="btn xs" data-act="tpl-edit" data-k="${k}">${icon("edit")}<span class="hide-m">Modifier</span></button></li>`)}</ul>
    </div>

    ${srvCalCard(S)}`;
};

const SMTP_PRESETS = [
  { nom: "Infomaniak", host: "mail.infomaniak.com", port: 465 },
  { nom: "Hostpoint", host: "asmtp.mail.hostpoint.ch", port: 465 },
  { nom: "Swisscom / Bluewin", host: "smtpauths.bluewin.ch", port: 465 },
  { nom: "Gmail / Google Workspace (mot de passe d'application)", host: "smtp.gmail.com", port: 465 },
  { nom: "Outlook / Microsoft 365", host: "smtp.office365.com", port: 587 },
  { nom: "iCloud (mot de passe pour app)", host: "smtp.mail.me.com", port: 587 },
];
A["smtp-preset"] = (el) => {
  const p = SMTP_PRESETS[+el.value];
  if (!p) return;
  const f = el.form;
  f.elements.host.value = p.host;
  f.elements.port.value = String(p.port);
  if (!f.elements.user.value) f.elements.user.value = f.elements.from.value || "";
};
A["save-smtp"] = async (form) => {
  const d = readForm(form);
  try {
    await notifyApi.secrets({ smtp: { host: d.host, port: d.port, user: d.user, pass: d.pass || "", from: d.from } });
    toast("Serveur d'envoi enregistré");
    L.status = null;
    app.refresh();
  } catch (e) { toast(e.code === "bad_host" ? "Adresse du serveur invalide." : e.code === "missing" ? "Identifiant et mot de passe nécessaires." : errorText(e), "err"); }
};
A["smtp-del"] = async () => {
  if (!(await confirmBox("Supprimer les réglages du serveur d'envoi ? Les e-mails automatiques ne pourront plus partir.", { danger: true, ok: "Supprimer" }))) return;
  await notifyApi.secrets({ smtp: null });
  L.status = null;
  app.refresh();
};
A["smtp-test"] = async () => {
  const st = getSettings(app.vault);
  const m = mailSettings(st);
  const to = await formModal({
    title: "E-mail de test", submit: "Envoyer",
    body: html`<label class="f">Envoyer à<input name="to" type="email" required value="${m.notifyEmail || st.cabinet.email}"></label>
      <label class="f">Modèle<select name="kind">${["confirm", "remind", "change", "cancel"].map((k) => html`<option value="${k}">${MAIL_KINDS[k].nom}</option>`)}</select></label>`,
    onSubmit: async (d) => {
      try {
        await notifyApi.test(d.to, d.kind);
        toast(`E-mail de test envoyé à ${d.to}`);
        return true;
      } catch (e) { toast(e.code === "send_failed" ? `Envoi refusé par le serveur : ${e.detail || "vérifiez les réglages"}` : errorText(e), "err", 8000); return false; }
    },
  });
  return to;
};
A["mail-toggle"] = async (el) => {
  const st = getSettings(app.vault);
  const on = el.dataset.on === "1";
  const mail = { ...(st.mail || {}) };
  if (on) {
    if (!(await confirmBox("Activer les e-mails automatiques ? Les rappels partiront pour tous les rendez-vous à venir des patients qui ont une adresse e-mail ; les confirmations, pour les rendez-vous pris à partir de maintenant.", { ok: "Activer" }))) return;
    Object.assign(mail, { on: true, since: Date.now() });
    delete mail.off;
  } else {
    if (!(await confirmBox("Désactiver les e-mails automatiques ? Plus aucun e-mail ne partira et le serveur effacera les rendez-vous qu'il gardait.", { danger: true, ok: "Désactiver" }))) return;
    Object.assign(mail, { on: false, off: Date.now().toString(36) });
  }
  await saveSettings({ mail }, on ? "E-mails automatiques activés" : "E-mails automatiques désactivés");
  await runNotify({ force: true });
  L.status = null;
  app.refresh();
};
A["mail-sync"] = async () => {
  await runNotify({ force: true });
  const ns = notifyState();
  if (ns.error) toast(`Synchronisation impossible : ${ns.error}`, "err");
  else toast(`Synchronisé${ns.result ? ` · ${ns.result.sent || 0} e-mail(s) envoyé(s)` : ""}`);
  L.status = null;
  app.refresh();
};
A["mail-refresh"] = () => { L.status = null; app.refresh(); };
A["save-mail"] = async (form) => {
  const d = readForm(form);
  const st = getSettings(app.vault);
  const enabled = {};
  for (const k of Object.keys(MAIL_KINDS)) enabled[k] = !!d["k_" + k];
  const lieuxJour = {};
  for (const wd of WEEK) if (d["lj_" + wd]) lieuxJour[wd] = d["lj_" + wd];
  const lieuxMois = {}, lieuxHeures = {};
  for (const l of st.lieux.filter((x) => x.rue)) {
    if (Number(d["lm_" + l.id])) lieuxMois[l.id] = [Number(d["lm_" + l.id])];
    const h = String(d["lh_" + l.id] || "").trim();
    if (!h) continue;
    if (!/^\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d(\s*,\s*\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d)*$/.test(h)) { toast(`Horaires à ${l.localite || l.nom} : format 09:00-12:00, 13:30-18:00`, "err"); return; }
    lieuxHeures[l.id] = h;
  }
  let siteUrl = String(d.siteUrl || "").trim().replace(/\/+$/, "");
  if (siteUrl && !/^https:\/\/[a-z0-9.-]+$/i.test(siteUrl)) { toast("Adresse du site : https://… sans chemin (ex. https://homeomed.ch).", "err"); return; }
  await saveSettings({ mail: { ...(st.mail || {}), enabled, reschedOn: !!d.reschedOn, delaiH: d.delaiH, maxChanges: d.maxChanges, pas: d.pas, fenetre: d.fenetre, lieuxJour, lieuxMois, lieuxHeures, fromName: d.fromName, replyTo: d.replyTo, notifyEmail: d.notifyEmail, siteUrl } });
};
A["tpl-edit"] = (el) => {
  const k = el.dataset.k;
  const st = getSettings(app.vault);
  const m = mailSettings(st);
  const cur = m.templates[k];
  let def = null;
  const showPreview = async (d) => {
    const cfg = notifyConfig(st);
    cfg.templates = { ...cfg.templates, [k]: { sujet: d.sujet, texte: d.texte } };
    return notifyApi.preview(k, cfg);
  };
  return formModal({
    title: MAIL_KINDS[k].nom, wide: true,
    body: html`
      <label class="f">Objet<input name="sujet" value="${cur ? cur.sujet : ""}" placeholder="Texte proposé"></label>
      <label class="f">Message<textarea name="texte" rows="11" placeholder="Laisser vide pour garder le texte proposé">${cur ? cur.texte : ""}</textarea></label>
      <p class="hint">Champs : ${TPL_VARS}${k === "notify" ? " {ancien} {calendrier}" : ""}. {details} = date, heure, prestation et lieu ; {changer} = le lien pour changer d'horaire (ou la consigne de prévenir 24 h avant).</p>
      <div class="tpl-prev" data-prev hidden></div>`,
    extra: html`<button class="btn ghost" value="prev">${icon("eye")}<span class="hide-m">Aperçu</span></button>${cur ? html`<button class="btn ghost" value="reset">Texte proposé</button>` : ""}`,
    onOpen: async (d) => {
      // Texte proposé par le serveur : sert de point de départ.
      try {
        const r = await notifyApi.preview(k, { ...notifyConfig(st), templates: {} });
        def = r && r.raw;
        const form = d.querySelector("form");
        if (def && !cur) { form.elements.sujet.value = def.sujet; form.elements.texte.value = def.texte; }
      } catch { /* hors ligne */ }
    },
    onSubmit: async (d, form, close, val) => {
      if (val === "prev") {
        try {
          const r = await showPreview(d);
          const box = form.querySelector("[data-prev]");
          box.hidden = false;
          box.innerHTML = String(html`<p class="small muted" style="margin:0 0 6px">Objet : <b>${r.subject}</b></p><pre>${r.text}</pre>`);
          box.scrollIntoView({ block: "nearest", behavior: "smooth" });
        } catch (e) { toast(errorText(e), "err"); }
        return false;
      }
      const templates = { ...(st.mail && st.mail.templates) };
      const same = def && d.sujet === def.sujet && d.texte.replace(/\r/g, "") === def.texte;
      if (val === "reset" || same || (!d.sujet && !d.texte)) delete templates[k];
      else templates[k] = { sujet: d.sujet, texte: d.texte };
      await saveSettings({ mail: { ...(st.mail || {}), templates } }, "Texte enregistré");
      return true;
    },
  });
};
A["tpl-preview"] = async (el) => {
  const k = el.dataset.k;
  try {
    const r = await notifyApi.preview(k, notifyConfig(getSettings(app.vault)));
    modal({ title: `Aperçu – ${MAIL_KINDS[k].court}`, wide: true, body: html`<p class="small muted">Objet : <b>${r.subject}</b></p><iframe class="mail-frame" sandbox="" title="Aperçu de l'e-mail" srcdoc="${r.html}"></iframe>` });
  } catch (e) { toast(errorText(e), "err"); }
};
A["srv-cal"] = async (el) => {
  if (el.dataset.on === "0") {
    await notifyApi.secrets({ caldav: null });
    toast("Accès retiré");
  } else {
    const c = getConn();
    if (!c) return;
    const already = !!(L.status && L.status.caldav);
    if (!already && !(await confirmBox(`Autoriser le serveur à lire votre calendrier (heures occupées) et à inscrire dans « ${c.target ? c.target.name : "votre calendrier"} » les appels découverte réservés sur le site ? Il gardera votre mot de passe pour app.`, { ok: "Autoriser" }))) return;
    try {
      await notifyApi.secrets({ caldav: srvCalPayload(c) });
      toast(already ? "Accès mis à jour" : "Accès autorisé : les réservations du site arrivent dans votre calendrier.");
    } catch (e) { toast(errorText(e), "err"); }
  }
  L.status = null;
  app.refresh();
};

// ---------------------------------------------------------------- SMS automatiques
const SMS_VARS = "{prenom} {nom} {date} {jour} {heure} {fin} {lieu} {adresse} {praticienne} {cabinet} {telephone} {site} {lien}";
const nbFr = (n) => String(Math.round(n * 100) / 100).replace(".", ",");
SECTION_RENDER.sms = (st) => {
  const s = smsSettings(st);
  const owner = app.isOwner();
  const S = L.status;
  const acc = !!(S && S.sms);
  const cr = L.credits;
  const ns = notifyState();
  return html`
    <div class="card">
      <header><h2>SMS automatiques aux patients</h2>${s.on ? html`<span class="pill" style="--c:var(--ok)">Activés</span>` : html`<span class="pill">Désactivés</span>`}</header>
      <p>Chaque patient qui a un numéro de portable dans sa fiche reçoit un SMS de confirmation à la prise de rendez-vous et un SMS de rappel 24 h avant. Pour un enfant, le SMS part au portable du représentant. Un rendez-vous peut être exclu des SMS depuis sa fiche.</p>
      <p class="hint">Les SMS partent par ASPSMS, un service suisse, sur un crédit prépayé : de 9 à 16 centimes par SMS selon l'opérateur du patient. Le serveur garde en plus le numéro de portable, avec les mêmes règles que pour les e-mails (effacé 2 jours après le rendez-vous). Le texte ne cite jamais la prestation, car un SMS s'affiche sur l'écran verrouillé. Les patients ne peuvent pas répondre à ces SMS.</p>
      ${S && S.error ? html`<div class="note err">${icon("alert")}<span>État du serveur indisponible : ${S.error}</span></div>` : ""}
      <dl class="kv">
        <dt>Compte ASPSMS</dt><dd>${!S ? "…" : acc ? html`${icon("check")} Userkey ${S.sms.user}` : html`<span class="t-err">Pas encore réglé</span>`}</dd>
        ${acc && owner ? html`<dt>Crédit restant</dt><dd>${!cr ? "…" : cr.credits != null ? `${nbFr(cr.credits)} crédits` : html`<span class="t-err">${cr.error || "inconnu"}</span>`}</dd>` : ""}
        ${S && !S.error ? html`<dt>Envoyés ce mois-ci</dt><dd>${S.smsMonth || 0} SMS</dd>` : ""}
        ${ns.error ? html`<dt>Synchronisation</dt><dd class="t-err">${ns.error}</dd>` : ""}
      </dl>
      <div class="row" style="margin-top:14px">
        ${s.on ? html`<button class="btn" data-act="sms-toggle" data-on="0">Désactiver</button><button class="btn ghost" data-act="mail-sync">${icon("sync")} Synchroniser maintenant</button>`
          : owner ? html`<button class="btn primary" data-act="sms-toggle" data-on="1"${acc ? "" : html` disabled title="Réglez d'abord le compte ASPSMS"`}>Activer les SMS automatiques</button>` : html`<p class="muted small">Seule la praticienne peut activer les SMS.</p>`}
        <button class="btn ghost" data-act="sms-refresh">Actualiser l'état</button>
      </div>
    </div>

    ${owner ? html`<form class="card" data-submit="save-sms-account" data-guard autocomplete="off">
      <header><h2>Compte ASPSMS</h2></header>
      <ol class="small" style="margin:0 0 12px;padding-left:20px">
        <li>Créez un compte sur aspsms.com et achetez un premier crédit.</li>
        <li>Dans votre compte ASPSMS, copiez votre Userkey.</li>
        <li>Collez ici la Userkey et votre mot de passe ASPSMS. Ils sont vérifiés auprès d'ASPSMS, puis gardés sur le serveur et jamais réaffichés.</li>
      </ol>
      <div class="fgrid">
        <label class="f">Userkey<input name="user" autocomplete="off" spellcheck="false" autocapitalize="none" placeholder="${acc ? "Inchangée" : ""}"${acc ? "" : " required"}></label>
        <label class="f">Mot de passe ASPSMS<input name="pass" type="password" autocomplete="new-password" placeholder="${acc ? "Inchangé" : ""}"${acc ? "" : " required"}></label>
      </div>
      <div class="row">
        <button class="btn primary">Enregistrer</button>
        ${acc ? html`<button type="button" class="btn" data-act="sms-test">${icon("sms")} Envoyer un SMS de test</button><span class="grow"></span><button type="button" class="btn ghost t-err" data-act="sms-del">Supprimer</button>` : ""}
      </div>
    </form>` : ""}

    <form class="card" data-submit="save-sms" data-guard autocomplete="off">
      <header><h2>Réglages</h2></header>
      <fieldset><legend>SMS envoyés</legend>
        ${Object.entries(SMS_KINDS).map(([k, x]) => html`<label class="check"><input type="checkbox" name="k_${k}"${chk(s.enabled[k])}> ${x.nom}</label>`)}
      </fieldset>
      <div class="fgrid">
        <label class="f">Nom de l'expéditeur<input name="from" maxlength="11" value="${s.from}" placeholder="${smsSender(st.cabinet.nom)}" spellcheck="false"></label>
      </div>
      <p class="hint">Le nom affiché à la place d'un numéro : 11 lettres ou chiffres au plus, sans accent.</p>
      <div class="row end"><button class="btn primary">Enregistrer</button></div>
    </form>

    <div class="card">
      <header><h2>Textes des SMS</h2></header>
      <p class="hint">Un SMS contient 160 caractères ; au-delà, il compte pour deux (ou plus). Les accents rares sont remplacés (ê → e, ç → c) pour que le SMS s'affiche sur tous les téléphones.</p>
      <ul class="list">${Object.entries(SMS_KINDS).map(([k, x]) => html`<li class="li">
        <div class="grow"><div class="t">${x.nom}</div><div class="s">${s.templates[k] ? "Texte personnalisé" : "Texte proposé"}</div></div>
        <button class="btn xs" data-act="sms-tpl" data-k="${k}">${icon("edit")}<span class="hide-m">Modifier</span></button></li>`)}</ul>
    </div>`;
};
A["sms-refresh"] = () => { L.status = null; L.credits = null; app.refresh(); };
A["save-sms-account"] = async (form) => {
  const d = readForm(form);
  try {
    await notifyApi.secrets({ sms: { user: String(d.user || "").trim(), pass: d.pass || "" } });
    toast("Compte ASPSMS enregistré");
    L.status = null; L.credits = null;
    app.refresh();
  } catch (e) {
    toast(e.code === "sms_refused" ? `ASPSMS refuse ces identifiants : ${String(e.detail || "vérifiez la Userkey et le mot de passe").replace(/^SMS refusé : /, "")}.` : e.code === "missing" ? "Userkey et mot de passe nécessaires." : errorText(e), "err", 8000);
  }
};
A["sms-del"] = async () => {
  if (!(await confirmBox("Supprimer le compte ASPSMS de l'espace admin ? Les SMS automatiques ne pourront plus partir.", { danger: true, ok: "Supprimer" }))) return;
  await notifyApi.secrets({ sms: null });
  L.status = null; L.credits = null;
  app.refresh();
};
A["sms-test"] = async () => {
  const st = getSettings(app.vault);
  return formModal({
    title: "SMS de test", submit: "Envoyer",
    body: html`<label class="f">Envoyer au portable<input name="to" type="tel" required value="${mobileE164(st.cabinet.tel) ? st.cabinet.tel : ""}" placeholder="079 123 45 67"></label>
      <label class="f">Modèle<select name="kind">${Object.entries(SMS_KINDS).map(([k, x]) => html`<option value="${k}">${x.nom}</option>`)}</select></label>
      <p class="hint">Un SMS de test est facturé comme un SMS normal.</p>`,
    onSubmit: async (d) => {
      if (!mobileE164(d.to)) { toast("Numéro de portable invalide (ex. 079 123 45 67 ou +33 6 12 34 56 78).", "err"); return false; }
      try {
        await notifyApi.smsTest(d.to, d.kind, notifyConfig(getSettings(app.vault)));
        toast(`SMS de test envoyé au ${d.to}`);
        L.credits = null; L.status = null;
        app.refresh();
        return true;
      } catch (e) { toast(e.code === "send_failed" ? `Envoi refusé : ${String(e.detail || "vérifiez le compte ASPSMS").replace(/^SMS refusé : /, "")}.` : e.code === "bad_phone" ? "Numéro de portable invalide." : errorText(e), "err", 8000); return false; }
    },
  });
};
A["sms-toggle"] = async (el) => {
  const st = getSettings(app.vault);
  const on = el.dataset.on === "1";
  const sms = { ...(st.sms || {}) };
  if (on) {
    if (!(await confirmBox("Activer les SMS automatiques ? Les rappels partiront pour tous les rendez-vous à venir des patients qui ont un portable ; les confirmations, pour les rendez-vous pris à partir de maintenant.", { ok: "Activer" }))) return;
    Object.assign(sms, { on: true, since: Date.now() });
    delete sms.off;
  } else {
    if (!(await confirmBox("Désactiver les SMS automatiques ? Plus aucun SMS ne partira.", { danger: true, ok: "Désactiver" }))) return;
    Object.assign(sms, { on: false, off: Date.now().toString(36) });
  }
  await saveSettings({ sms }, on ? "SMS automatiques activés" : "SMS automatiques désactivés");
  await runNotify({ force: true });
  L.status = null;
  app.refresh();
};
A["save-sms"] = async (form) => {
  const d = readForm(form);
  const st = getSettings(app.vault);
  const enabled = {};
  for (const k of Object.keys(SMS_KINDS)) enabled[k] = !!d["k_" + k];
  const raw = String(d.from || "").trim();
  const from = raw ? smsSender(raw, "") : "";
  await saveSettings({ sms: { ...(st.sms || {}), enabled, from } });
  if (raw && from !== raw) toast(`Nom de l'expéditeur : « ${from || smsSender(st.cabinet.nom)} » (11 lettres ou chiffres au plus, sans accent).`, "info", 6000);
};
A["sms-tpl"] = (el) => {
  const k = el.dataset.k;
  const st = getSettings(app.vault);
  const s = smsSettings(st);
  const cur = s.templates[k] || "";
  let def = "", timer = 0;
  // Aperçu rempli par le serveur (comme le SMS réel), mis à jour pendant la saisie.
  const preview = async (form) => {
    try {
      const cfg = notifyConfig(st);
      cfg.smsTemplates = { ...cfg.smsTemplates, [k]: form.elements.texte.value };
      const r = await notifyApi.smsPreview(k, cfg);
      const box = form.querySelector("[data-prev]");
      box.hidden = false;
      box.innerHTML = String(html`<p class="small muted" style="margin:0 0 6px">Exemple · de ${r.from} · ${r.parts > 1 ? html`<b class="t-err">${r.parts} SMS</b>` : "1 SMS"} (${r.chars} caractères sur 160)</p><pre>${r.text}</pre>`);
    } catch { /* hors ligne */ }
  };
  return formModal({
    title: SMS_KINDS[k].nom, wide: true,
    body: html`
      <label class="f">Message<textarea name="texte" rows="4" maxlength="640" placeholder="Laisser vide pour garder le texte proposé">${cur}</textarea></label>
      <p class="hint">Champs : ${SMS_VARS}. {jour} = « demain » ou « le mardi 12.01 » ; {lien} = le lien pour changer d'horaire (s'il est activé dans les e-mails ; rallonge le SMS).</p>
      <div class="tpl-prev" data-prev hidden></div>`,
    extra: cur ? html`<button class="btn ghost" value="reset">Texte proposé</button>` : "",
    onOpen: async (d) => {
      const form = d.querySelector("form");
      form.elements.texte.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => preview(form), 500); });
      try {
        const r = await notifyApi.smsPreview(k, { ...notifyConfig(st), smsTemplates: {} });
        def = (r && r.raw) || "";
        if (def && !cur) form.elements.texte.value = def;
      } catch { /* hors ligne */ }
      preview(form);
    },
    onSubmit: async (d, form, close, val) => {
      clearTimeout(timer);
      const templates = { ...(st.sms && st.sms.templates) };
      const t = String(d.texte || "").replace(/\r/g, "").trim();
      if (val === "reset" || !t || t === def) delete templates[k];
      else templates[k] = t;
      await saveSettings({ sms: { ...(st.sms || {}), templates } }, "Texte enregistré");
      return true;
    },
  });
};

// ---------------------------------------------------------------- Équipe
SECTION_RENDER.equipe = () => {
  const U = L.users;
  const list = U && U.users ? U.users : app.users;
  return html`<div class="card">
    <header><h2>Équipe</h2><button class="btn sm primary" data-act="user-new">${icon("plus")} Donner un accès</button></header>
    ${U && U.error ? html`<div class="note err">${icon("alert")}<span>${U.error}</span></div>` : ""}
    <ul class="list">${list.map((u) => html`<li class="li">
      <span class="av">${(u.name || u.id).split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
      <div class="grow"><div class="t">${u.name} <span class="faint small">· ${u.id}</span></div>
        <div class="s">${ROLES[u.role] || u.role}${u.disabled ? " · suspendu" : u.mustChange ? " · invitation en attente" : ""}</div></div>
      ${u.role !== "owner" ? html`<button class="btn xs" data-act="user-menu" data-id="${u.id}">${icon("more")}<span class="hide-m">Gérer</span></button>` : html`<span class="pill">Vous</span>`}
    </li>`)}</ul>
    <p class="hint" style="margin-top:12px">Chaque personne a son propre identifiant et mot de passe. L'accès « gestion » ne peut pas lire les dossiers médicaux : ils sont chiffrés avec une clé qu'il ne reçoit pas.</p>
  </div>`;
};
A["user-new"] = () => formModal({
  title: "Donner un accès",
  body: html`
    <label class="f">Nom<input name="name" required placeholder="Prénom Nom"></label>
    <label class="f">Identifiant de connexion<input name="id" required pattern="[a-z0-9][a-z0-9_\\-]{1,31}" autocapitalize="none" spellcheck="false" placeholder="ex. zakari"></label>
    <fieldset class="plain"><legend class="f">Accès</legend>
      <label class="check"><input type="radio" name="role" value="full" checked> <span><b>Accès complet</b><br><small class="muted">Agenda, patients, factures et dossiers médicaux.</small></span></label>
      <label class="check"><input type="radio" name="role" value="gestion"> <span><b>Gestion</b><br><small class="muted">Agenda, patients, factures – sans les dossiers médicaux.</small></span></label>
    </fieldset>`,
  submit: "Créer l'accès",
  onSubmit: async (d) => {
    const id = String(d.id || "").toLowerCase().trim();
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id)) { toast("Identifiant : lettres minuscules, chiffres, - ou _.", "err"); return false; }
    if ((L.users && L.users.users ? L.users.users : app.users).some((u) => u.id === id)) { toast("Cet identifiant existe déjà.", "err"); return false; }
    const code = await invite(id, d.name, d.role);
    showCode(id, d.name, code);
    return true;
  },
});
async function invite(id, name, role) {
  const code = C.humanCode(4, 5);
  const cr = await C.newCreds(code);
  const slots = { main: await C.wrap(cr.kek, app.raw.main, "main"), user: await C.wrap(cr.kek, C.randomBytes(32), "user") };
  if (role === "full") slots.med = await C.wrap(cr.kek, app.raw.med, "med");
  await api.usersSave({ id, name, role, salt: cr.salt, iter: cr.iter, token: cr.token, slots });
  L.users = null;
  app.refresh();
  return code;
}
function showCode(id, name, code) {
  const url = location.origin + "/admin/";
  modal({
    title: "Accès créé",
    body: html`<p>Transmettez ces informations à <b>${name}</b> (de vive voix ou par message séparé) :</p>
      <dl class="kv"><dt>Adresse</dt><dd>${url}</dd><dt>Identifiant</dt><dd><b>${id}</b></dd><dt>Code temporaire</dt><dd><b class="num code">${code}</b></dd></dl>
      <p class="hint" style="margin-top:10px">À la première connexion, il choisira son propre mot de passe ; le code ne servira plus ensuite. Ce code ne sera plus affiché.</p>`,
    actions: html`<button type="button" class="btn" data-copy>${icon("copy")} Copier</button><span class="grow"></span><button type="button" class="btn primary" data-close>Terminé</button>`,
    onOpen: (d) => d.querySelector("[data-copy]").addEventListener("click", () => copyText(`Espace admin HOMEOMED\n${url}\nIdentifiant : ${id}\nCode temporaire : ${code}`)),
  });
}
A["user-menu"] = (el) => {
  const users = L.users && L.users.users ? L.users.users : app.users;
  const u = users.find((x) => x.id === el.dataset.id);
  if (!u) return;
  modal({
    title: u.name, cls: "sheet",
    body: html`<div class="menu-list">
      <button type="button" data-close data-m="code">${icon("key")}<span>Nouveau code d'accès (mot de passe oublié)</span></button>
      <button type="button" data-close data-m="role">${icon("user")}<span>Passer en ${u.role === "full" ? "« gestion » (sans dossiers médicaux)" : "« accès complet »"}</span></button>
      <button type="button" data-close data-m="disable">${icon("lock")}<span>${u.disabled ? "Réactiver l'accès" : "Suspendre l'accès"}</span></button>
      <button type="button" data-close data-m="delete" class="t-err">${icon("trash")}<span>Supprimer l'accès</span></button>
    </div>`,
    onOpen: (d) => d.addEventListener("click", (e) => {
      const b = e.target.closest("[data-m]");
      if (b) setTimeout(() => userAction(b.dataset.m, u).catch((err) => toast(errorText(err), "err")), 30);
    }),
  });
};
async function userAction(m, u) {
  if (m === "code" || m === "role") {
    const role = m === "role" ? (u.role === "full" ? "gestion" : "full") : u.role;
    const msg = m === "role"
      ? `${role === "gestion" ? "Retirer l'accès aux dossiers médicaux" : "Donner l'accès aux dossiers médicaux"} pour ${u.name} ? Un nouveau code temporaire sera créé ; son mot de passe actuel ne fonctionnera plus.`
      : `Créer un nouveau code d'accès pour ${u.name} ? Son mot de passe actuel ne fonctionnera plus.`;
    if (!(await confirmBox(msg, { ok: "Continuer" }))) return;
    const code = await invite(u.id, u.name, role);
    showCode(u.id, u.name, code);
  }
  if (m === "disable") { await api.usersDisable(u.id, !u.disabled); toast(u.disabled ? "Accès réactivé" : "Accès suspendu"); }
  if (m === "delete") {
    if (!(await confirmBox(`Supprimer l'accès de ${u.name} ? Ses fiches restent dans le dossier.`, { danger: true, ok: "Supprimer" }))) return;
    await api.usersDelete(u.id);
    toast("Accès supprimé");
  }
  L.users = null;
  app.refresh();
}

// ---------------------------------------------------------------- Sécurité
SECTION_RENDER.securite = () => {
  const p = app.prefs();
  return html`
    <form class="card" data-submit="save-pw" data-guard autocomplete="on">
      <header><h2>Mot de passe</h2></header>
      <input type="hidden" name="username" value="${app.user.id}" autocomplete="username">
      <label class="f">Mot de passe actuel<input name="old" type="password" required autocomplete="current-password"></label>
      <div class="fgrid">
        <label class="f">Nouveau mot de passe<input name="pw" type="password" required minlength="10" autocomplete="new-password"></label>
        <label class="f">Confirmer<input name="pw2" type="password" required minlength="10" autocomplete="new-password"></label>
      </div>
      <p class="hint">Au moins 10 caractères. Une phrase facile à retenir est idéale.</p>
      <div class="row end"><button class="btn primary">Changer le mot de passe</button></div>
    </form>
    <div class="card">
      <header><h2>Verrouillage automatique</h2></header>
      <label class="f">Verrouiller après<select data-change="lock-min">${[5, 10, 15, 30, 60].map((n) => html`<option value="${n}"${sel(p.lockMinutes || 10, n)}>${n} minutes sans activité</option>`)}</select></label>
      <p class="hint">Sur cet appareil et vos autres appareils. Le mot de passe est alors redemandé.</p>
    </div>
    ${app.isOwner() ? html`<div class="card">
      <header><h2>Clé de secours</h2></header>
      <p class="small">La clé de secours remise à l'installation permet de choisir un nouveau mot de passe si vous l'oubliez. Si vous l'avez perdue, créez-en une nouvelle : l'ancienne ne fonctionnera plus.</p>
      <button class="btn" data-act="new-recovery">${icon("key")} Créer une nouvelle clé de secours</button>
    </div>` : ""}
    <div class="card">
      <header><h2>Cet appareil</h2></header>
      <p class="small">Les données sont gardées chiffrées sur cet appareil pour fonctionner hors connexion. Sur un ordinateur partagé ou avant de vendre un appareil, effacez-les (elles restent sur le serveur et vos autres appareils).</p>
      <button class="btn ghost t-err" data-act="wipe">${icon("trash")} Effacer les données de cet appareil</button>
    </div>`;
};
A["lock-min"] = async (el) => { await app.vault.put({ ...app.prefs(), lockMinutes: +el.value }); toast("Enregistré"); };
A["save-pw"] = async (form) => {
  const d = readForm(form);
  if (d.pw.length < 10) return toast("Au moins 10 caractères.", "err");
  if (d.pw !== d.pw2) return toast("Les deux mots de passe ne sont pas identiques.", "err");
  const acc = await getAccount(app.user.id).catch(() => null);
  if (!acc || !acc.salt) return toast("Reconnectez-vous en ligne puis réessayez.", "err");
  try {
    const { kek } = await C.derive(d.old, acc.salt, acc.iter);
    await C.unwrap(kek, acc.slots.main, "main");
  } catch { toast("Mot de passe actuel incorrect.", "err"); return; }
  try {
    await changePassword(app.user, app.raw, d.pw);
    form.reset();
    toast("Mot de passe changé. Utilisez-le désormais sur tous vos appareils.", "ok", 5000);
  } catch (e) { toast(errorText(e), "err"); }
};
A["new-recovery"] = async () => {
  const key = C.humanCode(6, 5);
  const ok = await formModal({
    title: "Nouvelle clé de secours",
    submit: "Enregistrer cette clé",
    body: html`<p>Notez cette clé sur papier et rangez-la en lieu sûr, hors de l'ordinateur :</p>
      <div class="reckey">${key}</div>
      <label class="check"><input type="checkbox" name="ok" required> J'ai noté la nouvelle clé. L'ancienne ne fonctionnera plus.</label>`,
    onSubmit: async () => {
      const rec = await C.newCreds(C.normCode(key), C.ITER_RECOVERY);
      const slots = {};
      for (const n of ["main", "med", "user"]) slots[n] = await C.wrap(rec.kek, app.raw[n], n);
      await api.recoverySave({ salt: rec.salt, iter: rec.iter, token: rec.token, slots });
      return true;
    },
  });
  if (ok) toast("Nouvelle clé de secours enregistrée");
};
A.wipe = async () => {
  if (!(await confirmBox("Effacer les données de l'espace admin enregistrées sur cet appareil ? Vous serez déconnectée ; les données restent sur le serveur.", { danger: true, ok: "Effacer" }))) return;
  location.href = "/admin/?wipe=1";
};

// ---------------------------------------------------------------- Sauvegarde
SECTION_RENDER.sauvegarde = () => {
  const last = app.prefs().lastBackup;
  return html`
    <div class="card">
      <header><h2>Sauvegarde complète</h2></header>
      <p class="small">Un fichier chiffré avec toutes les données (patients, agenda, factures, dossiers médicaux, réglages), protégé par un mot de passe de votre choix. À garder par exemple sur une clé USB ou un disque externe, une fois par mois.</p>
      <p class="small muted">${last ? `Dernière sauvegarde depuis cet appareil : ${fmtDate(new Date(last).toISOString().slice(0, 10))}.` : "Aucune sauvegarde faite depuis cet appareil."}</p>
      <div class="row"><button class="btn primary" data-act="backup">${icon("download")} Télécharger une sauvegarde</button><button class="btn" data-act="restore">${icon("upload")} Restaurer…</button></div>
    </div>
    <div class="card">
      <header><h2>Liste des patients</h2></header>
      <p class="small">Tableau (Excel, Numbers) avec les coordonnées des patients, sans données médicales.</p>
      <button class="btn" data-act="patients-csv">${icon("download")} Exporter la liste</button>
    </div>`;
};
const BK = "homeomed-sauvegarde";
A.backup = () => formModal({
  title: "Télécharger une sauvegarde",
  submit: "Créer la sauvegarde",
  body: html`
    <label class="f">Mot de passe de la sauvegarde<input name="pw" type="password" required minlength="10" autocomplete="new-password"></label>
    <label class="f">Confirmer<input name="pw2" type="password" required minlength="10" autocomplete="new-password"></label>
    <label class="check"><input type="checkbox" name="files" checked> Inclure les documents et justificatifs (fichier plus lourd)</label>
    <p class="hint">Sans ce mot de passe, la sauvegarde est illisible : notez-le avec votre clé de secours.</p>`,
  onSubmit: async (d, form) => {
    if (d.pw !== d.pw2) { toast("Les deux mots de passe ne sont pas identiques.", "err"); return false; }
    const v = app.vault;
    const records = [];
    for (const m of v.types.values()) for (const r of m.values()) if (!String(r.id).startsWith("u.")) records.push(r);
    const files = {};
    if (d.files) {
      const ids = [...new Set(records.map((r) => r.fileId).filter(Boolean))];
      let n = 0, missing = 0;
      for (const id of ids) {
        try { files[id] = C.b64e(await v.getFile(id)); } catch { missing++; }
        n++;
        if (n % 5 === 0) form.querySelector('button[value="ok"]').textContent = `Documents ${n}/${ids.length}…`;
      }
      if (missing) toast(`${missing} document(s) introuvable(s) : sauvegarde faite sans eux.`, "info", 5000);
    }
    const cr = await C.newCreds(d.pw);
    const box = await C.sealJSON(cr.kek, { records, files, by: app.user.id, at: Date.now() }, BK);
    const out = JSON.stringify({ format: BK, v: 1, created: new Date().toISOString(), salt: cr.salt, iter: cr.iter, iv: box.iv, ct: box.ct, counts: { fiches: records.length, documents: Object.keys(files).length } });
    downloadBlob(new Blob([out], { type: "application/octet-stream" }), `${BK}-${today()}.hmbk`);
    await v.put({ ...app.prefs(), lastBackup: Date.now() });
    toast("Sauvegarde téléchargée");
    return true;
  },
});
A.restore = () => formModal({
  title: "Restaurer une sauvegarde",
  submit: "Lire la sauvegarde",
  body: html`
    <label class="f">Fichier de sauvegarde (.hmbk)<input type="file" name="file" required accept=".hmbk,application/octet-stream"></label>
    <label class="f">Mot de passe de la sauvegarde<input name="pw" type="password" required autocomplete="off"></label>
    <label class="check"><input type="checkbox" name="overwrite"> Remplacer aussi les fiches qui existent déjà (sinon, seules les fiches manquantes sont recréées)</label>`,
  onSubmit: async (d, form) => {
    const file = form.querySelector("input[type=file]").files[0];
    if (!file) return false;
    let data;
    try {
      const j = JSON.parse(await file.text());
      if (j.format !== BK) throw new Error("format");
      const { kek } = await C.derive(d.pw, j.salt, j.iter);
      data = await C.openJSON(kek, { iv: j.iv, ct: j.ct }, BK);
    } catch { toast("Fichier ou mot de passe incorrect.", "err"); return false; }
    const v = app.vault;
    const recs = (data.records || []).filter((r) => r && r.id && r.t && (d.overwrite || !v.get(r.id)) && (!r.id.startsWith("m.") || app.canMed()) && !r.id.startsWith("u."));
    if (!(await confirmBox(`Sauvegarde du ${fmtDate(new Date(data.at).toISOString().slice(0, 10))} : ${recs.length} fiche(s) à ${d.overwrite ? "recréer ou remplacer" : "recréer"}. Continuer ?`, { ok: "Restaurer" }))) return false;
    for (let i = 0; i < recs.length; i += 200) await v.putMany(recs.slice(i, i + 200).map(({ _u, _by, ...r }) => r));
    let nf = 0;
    for (const [id, b64] of Object.entries(data.files || {})) {
      if (!recs.some((r) => r.fileId === id)) continue;
      try { await v.putFile(id, C.b64d(b64)); nf++; } catch { /* suivant */ }
    }
    toast(`Restauration terminée : ${recs.length} fiche(s), ${nf} document(s)`, "ok", 5000);
    return true;
  },
});
A["patients-csv"] = () => {
  const list = app.vault.all("patient").sort((a, b) => ((a.nom || "") + a.prenom < (b.nom || "") + b.prenom ? -1 : 1));
  const csv = toCSV(list, [
    { h: "Nom", v: (p) => p.nom }, { h: "Prénom", v: (p) => p.prenom }, { h: "Naissance", v: (p) => p.naissance },
    { h: "Téléphone", v: (p) => phoneNat(p.tel) }, { h: "E-mail", v: (p) => p.email },
    { h: "Rue", v: (p) => [p.adresse && p.adresse.rue, p.adresse && p.adresse.no].filter(Boolean).join(" ") },
    { h: "NPA", v: (p) => p.adresse && p.adresse.npa }, { h: "Localité", v: (p) => p.adresse && p.adresse.localite },
    { h: "Représentant légal", v: (p) => p.representant && p.representant.nom }, { h: "Tél. représentant", v: (p) => phoneNat(p.representant && p.representant.tel) },
    { h: "Assurance", v: (p) => p.assurance }, { h: "Archivé", v: (p) => (p.archive ? "oui" : "") },
  ]);
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `patients-${today()}.csv`);
};

// ---------------------------------------------------------------- Journal
const EVENTS = {
  login: "Connexion", login_failed: "Mot de passe erroné", password_changed: "Mot de passe changé", password_reset_with_recovery_key: "Mot de passe réinitialisé (clé de secours)",
  recovery_key_renewed: "Nouvelle clé de secours", recovery_login: "Utilisation de la clé de secours", setup: "Installation", user_saved: "Accès créé ou renouvelé",
  user_disabled: "Accès suspendu", user_enabled: "Accès réactivé", user_deleted: "Accès supprimé",
};
function device(ua = "") {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return [os, br].filter(Boolean).join(" · ") || "Appareil inconnu";
}
SECTION_RENDER.journal = () => {
  const J = L.audit;
  return html`<div class="card flush">
    <header><h2>Journal des connexions</h2><button class="btn xs" data-act="audit-refresh">${icon("sync")} Actualiser</button></header>
    <p class="hint" style="padding:0 18px">Connexions et changements d'accès des deux derniers mois. Une tentative inconnue répétée doit vous alerter.</p>
    ${!J ? html`<p class="muted" style="padding:0 18px 16px">Chargement…</p>` : J.error ? html`<div class="note err" style="margin:0 18px 16px">${J.error}</div>`
      : (J.items || []).length ? html`<div class="tbl-wrap"><table class="tbl cards">
        <thead><tr><th>Date</th><th>Événement</th><th>Utilisateur</th><th class="hide-m">Appareil</th></tr></thead>
        <tbody>${J.items.map((x) => html`<tr${x.ev === "login_failed" ? html` class="warn-row"` : ""}>
          <td class="nowrap small">${new Date(x.t).toLocaleString("fr-CH", { dateStyle: "short", timeStyle: "short" })}</td>
          <td>${EVENTS[x.ev] || x.ev}${x.target ? ` (${x.target})` : ""}</td>
          <td>${x.user === "_recovery" ? "clé de secours" : x.user}</td>
          <td class="hide-m small muted">${device(x.ua)}</td></tr>`)}</tbody></table></div>` : emptyState("Aucun événement.")}
  </div>`;
};
A["audit-refresh"] = () => { L.audit = null; app.refresh(); };

