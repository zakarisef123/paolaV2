// Données de référence et règles métier du cabinet.
import { today, addDays, daysBetween, toDate, fmtDate, timeOf, DAYS, minutesBetween } from "./dates.js";
import { round2 } from "./ui.js";

export const UNIVERS = {
  homeo: { nom: "Homéopathie", court: "Homéo", c: "#1F7F77", bg: "#E2F3F1" },
  coaching: { nom: "Coaching parental TDAH", court: "Coaching", c: "#2C6CB5", bg: "#E8F0FA" },
  tcci: { nom: "Coaching en sommeil", court: "Sommeil", c: "#5E4FA2", bg: "#EFEBFA" },
  urgence: { nom: "Urgence", court: "Urgence", c: "#B8431C", bg: "#FCEDE6" },
  autre: { nom: "Autre", court: "Autre", c: "#4B5563", bg: "#EEF0F2" },
};
export const uni = (k) => UNIVERS[k] || UNIVERS.autre;

export const STATUTS = {
  prevu: { nom: "Prévu", c: "#1C75BB" },
  confirme: { nom: "Confirmé", c: "#1F7F77" },
  termine: { nom: "Effectué", c: "#2e7d32" },
  absent: { nom: "Absent", c: "#B8431C" },
  annule: { nom: "Annulé", c: "#6b6f73" },
  tardif: { nom: "Annulé < 24 h", c: "#B8431C" },
};
export const isCancelled = (a) => a.statut === "annule" || a.statut === "tardif";

export const BLOCS = {
  admin: { nom: "Administratif", c: "#6b6f73" },
  formation: { nom: "Formation", c: "#7a5c2e" },
  conge: { nom: "Congé / absence", c: "#9a3412" },
  perso: { nom: "Personnel", c: "#4b5563" },
  supervision: { nom: "Supervision / intervision", c: "#365f7a" },
};

export const MODES = { especes: "Espèces", twint: "TWINT", virement: "Virement / QR-facture", carte: "Carte", autre: "Autre" };

export const DEPENSES = {
  loyer: "Loyer cabinet", formation: "Formation continue", cotisations: "Cotisations (ASCA, RME, associations)", assurances: "Assurances (RC pro…)",
  remedes: "Remèdes et matériel", fournitures: "Fournitures de bureau", informatique: "Informatique et logiciels", telecom: "Téléphone et internet",
  deplacements: "Déplacements", publicite: "Site web et communication", banque: "Frais bancaires", autre: "Autre",
};

export const SOURCES = ["Site internet", "OneDoc", "Bouche-à-oreille", "Médecin / thérapeute", "Réseaux sociaux", "Centre ITS", "Autre"];

export const BARKLEY = [
  "Comprendre avant d'agir",
  "Poser le cadre",
  "Restaurer la relation parent-enfant",
  "Miser sur le feed-back positif",
  "Donner des consignes claires et efficaces",
  "Mettre en place un tableau de motivation",
  "Aider l'enfant à retrouver son calme",
  "Traverser les crises",
  "Gérer les situations sensibles : école, écrans, prises de risques",
  "Consolider et maintenir les progrès",
];
export const TCCI = [
  "Bilan : comprendre votre insomnie et ce qui l'entretient",
  "Le fonctionnement du sommeil et votre fenêtre de sommeil",
  "Ajuster la fenêtre et réassocier le lit au sommeil",
  "Relâcher les tensions",
  "Les pensées autour du sommeil et les ruminations",
  "Ajustements et consolidation",
  "Bilan et prévention des rechutes",
];
export const PROGRAMMES = {
  barkley: { nom: "Coaching parental TDAH (programme Barkley)", steps: BARKLEY, bonus: "Séance de suivi bonus à 6 mois", bonusMois: 6, univers: "coaching" },
  tcci: { nom: "Coaching en sommeil (adultes)", steps: TCCI, bonus: "Séance de suivi bonus à 3 mois", bonusMois: 3, univers: "tcci" },
};

export const ISI_ITEMS = [
  "Difficulté à s'endormir",
  "Difficulté à rester endormi(e)",
  "Réveils trop précoces le matin",
  "Satisfaction à l'égard du sommeil actuel (0 = très satisfait, 4 = très insatisfait)",
  "Gêne du problème de sommeil dans le fonctionnement quotidien",
  "Visibilité pour l'entourage de l'atteinte à la qualité de vie",
  "Inquiétude / détresse liée au problème de sommeil",
];
export function isiBand(score) {
  if (score <= 7) return { nom: "Pas d'insomnie cliniquement significative", c: "#2e7d32" };
  if (score <= 14) return { nom: "Insomnie sub-clinique (légère)", c: "#b7791f" };
  if (score <= 21) return { nom: "Insomnie clinique modérée", c: "#c2410c" };
  return { nom: "Insomnie clinique sévère", c: "#b91c1c" };
}

const tmin = (t) => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null);
// Agenda du sommeil : temps au lit, temps de sommeil, efficacité.
export function sleepCalc(e) {
  const bed = tmin(e.coucher), up = tmin(e.lever);
  if (bed == null || up == null) return null;
  const norm = (m) => (m < bed - 180 ? m + 1440 : m);
  const upN = up <= bed ? up + 1440 : up;
  const lights = e.extinction ? norm(tmin(e.extinction)) : bed;
  let wake = e.reveil ? tmin(e.reveil) : up;
  if (wake <= bed) wake += 1440;
  const tib = upN - bed;
  const tst = Math.max(0, Math.min(wake, upN) - lights - (Number(e.latence) || 0) - (Number(e.waso) || 0));
  return { tib, tst, se: tib > 0 ? (tst / tib) * 100 : 0 };
}
export function sleepWindowAdvice(entries) {
  const last = entries.slice(-7).map(sleepCalc).filter(Boolean);
  if (last.length < 5) return { text: "Il faut au moins 5 nuits notées pour une recommandation.", delta: 0, n: last.length };
  const se = last.reduce((s, x) => s + x.se, 0) / last.length;
  const tst = last.reduce((s, x) => s + x.tst, 0) / last.length;
  if (se >= 90) return { se, tst, delta: 15, n: last.length, text: "Efficacité ≥ 90 % : la fenêtre peut être élargie de 15 minutes." };
  if (se < 85) return { se, tst, delta: -15, n: last.length, text: "Efficacité < 85 % : la fenêtre peut être réduite de 15 minutes (sans descendre sous 5 h)." };
  return { se, tst, delta: 0, n: last.length, text: "Efficacité entre 85 et 90 % : fenêtre à maintenir." };
}

export const DEFAULT_SERVICES = [
  { id: "h-premiere", nom: "Homéopathie – 1re consultation", univers: "homeo", duree: 90, prix: 230, code: "", libelle: "Homéopathie – première consultation" },
  { id: "h-suivi-adulte", nom: "Homéopathie – suivi adulte", univers: "homeo", duree: 60, prix: 150, code: "", libelle: "Homéopathie – consultation de suivi" },
  { id: "h-suivi-enfant", nom: "Homéopathie – suivi enfant", univers: "homeo", duree: 45, prix: 100, code: "", libelle: "Homéopathie – consultation de suivi enfant" },
  { id: "h-urgence", nom: "Forfait urgence", univers: "urgence", duree: 30, prix: 150, code: "", libelle: "Homéopathie – forfait urgence" },
  { id: "c-decouverte", nom: "Coaching – appel découverte", univers: "coaching", duree: 15, prix: 0, code: "", libelle: "Coaching parental – appel découverte" },
  { id: "c-premiere", nom: "Coaching – 1re séance", univers: "coaching", duree: 75, prix: 160, code: "", libelle: "Coaching parental TDAH – première séance" },
  { id: "c-seance", nom: "Coaching – séance", univers: "coaching", duree: 60, prix: 130, code: "", libelle: "Coaching parental TDAH – séance" },
  { id: "c-bonus", nom: "Coaching – séance de suivi bonus à 6 mois", univers: "coaching", duree: 60, prix: 0, code: "", libelle: "Coaching parental – séance de suivi bonus à 6 mois" },
  { id: "t-decouverte", nom: "Coaching en sommeil – appel découverte", univers: "tcci", duree: 15, prix: 0, code: "", libelle: "Coaching en sommeil – appel découverte" },
  { id: "t-seance", nom: "Coaching en sommeil – séance", univers: "tcci", duree: 60, prix: 130, code: "", libelle: "Coaching en sommeil – séance" },
  { id: "t-bonus", nom: "Coaching en sommeil – séance de suivi bonus à 3 mois", univers: "tcci", duree: 30, prix: 0, code: "", libelle: "Coaching en sommeil – séance de suivi bonus à 3 mois" },
];

export const DEFAULT_TEMPLATES = [
  { id: "rappel", nom: "Rappel de rendez-vous", sujet: "Rappel de rendez-vous", texte: "Bonjour {prenom},\nJe vous rappelle votre rendez-vous {jour} à {heure} ({lieu}).\nEn cas d'empêchement, merci de me prévenir au moins 24 h à l'avance.\nPaola Orlando – HOMEOMED" },
  { id: "confirmation", nom: "Confirmation de rendez-vous", sujet: "Confirmation de rendez-vous", texte: "Bonjour {prenom},\nVotre rendez-vous est confirmé le {date} à {heure} ({lieu}{adresse}).\nPaola Orlando – HOMEOMED" },
  { id: "facture", nom: "Envoi de facture", sujet: "Facture {numero}", texte: "Bonjour {prenom},\nVous trouverez ci-joint la facture {numero} d'un montant de {montant}.\nAvec mes meilleures salutations,\nPaola Orlando – HOMEOMED" },
  { id: "relance", nom: "Rappel de paiement", sujet: "Rappel – facture {numero}", texte: "Bonjour {prenom},\nSauf erreur de ma part, la facture {numero} du {datefacture} ({solde}) n'est pas encore réglée. Je vous remercie de bien vouloir procéder au paiement.\nAvec mes meilleures salutations,\nPaola Orlando – HOMEOMED" },
  { id: "nouvelles", nom: "Prendre des nouvelles", sujet: "Des nouvelles", texte: "Bonjour {prenom},\nJe me permets de prendre de vos nouvelles depuis notre dernier rendez-vous. N'hésitez pas à me contacter si besoin.\nPaola Orlando – HOMEOMED" },
];

export function defaultSettings() {
  return {
    t: "settings", id: "settings",
    cabinet: {
      nom: "HOMEOMED", praticienne: "Paola Orlando", titre: "Homéopathe diplômée fédérale",
      tel: "+41 21 566 18 15", email: "secretariat@homeomed.ch", whatsapp: "+41 76 707 66 48", site: "homeomed.ch",
      mention: "Thérapeute reconnue ASCA · RME · Visana.",
    },
    lieux: [
      { id: "pully", nom: "Cabinet de Pully", complement: "", rue: "Place Neuve", no: "1", npa: "1009", localite: "Pully" },
      { id: "fribourg", nom: "Cabinet de Fribourg", complement: "Centre ITS", rue: "Rue de la Banque", no: "4", npa: "1700", localite: "Fribourg" },
      { id: "visio", nom: "Visioconférence" },
      { id: "telephone", nom: "Téléphone" },
    ],
    facturation: {
      rcc: "", gln: "", iban: "", titulaire: "Paola Orlando", rue: "Place Neuve", no: "1", npa: "1009", localite: "Pully", pays: "CH",
      delai: 30, tarif590: true, texte: "Merci de régler ce montant dans les 30 jours au moyen de la QR-facture ci-dessous.",
      tardifPct: 100,
    },
    prestations: DEFAULT_SERVICES,
    agenda: {
      debut: "07:00", fin: "20:00", pas: 15,
      // Pully : lun – ven (3 jeudis par mois) ; Fribourg : le 2e jeudi du mois, 09:00-12:00, 13:30-18:00.
      horaires: { 1: "09:00-12:00, 13:30-16:30", 2: "08:00-12:00, 13:30-19:00", 3: "08:00-12:30, 13:30-19:00", 4: "08:00-12:00, 13:30-19:00", 5: "08:00-13:00", 6: "", 0: "" },
    },
    modeles: DEFAULT_TEMPLATES,
  };
}

// Déc. 2026 : la « TCC-I » devient le « coaching en sommeil ». Les prestations déjà enregistrées
// sous l'ancien nom par défaut suivent (un nom modifié à la main est gardé tel quel).
const RENAMED = {
  "TCC-I – appel découverte": "Coaching en sommeil – appel découverte",
  "TCC-I – séance": "Coaching en sommeil – séance",
  "TCC-I – séance de suivi bonus à 3 mois": "Coaching en sommeil – séance de suivi bonus à 3 mois",
};
const renamedService = (p) => (p && (RENAMED[p.nom] || RENAMED[p.libelle]) ? { ...p, nom: RENAMED[p.nom] || p.nom, libelle: RENAMED[p.libelle] || p.libelle } : p);

export function getSettings(vault) {
  const d = defaultSettings();
  const s = vault.get("settings");
  if (!s) return d;
  return {
    ...d, ...s,
    cabinet: { ...d.cabinet, ...(s.cabinet || {}) },
    facturation: { ...d.facturation, ...(s.facturation || {}) },
    agenda: { ...d.agenda, ...(s.agenda || {}), horaires: { ...d.agenda.horaires, ...((s.agenda || {}).horaires || {}) } },
    lieux: s.lieux && s.lieux.length ? s.lieux : d.lieux,
    prestations: (s.prestations && s.prestations.length ? s.prestations : d.prestations).map(renamedService),
    modeles: s.modeles && s.modeles.length ? s.modeles : d.modeles,
  };
}
export const lieuOf = (st, id) => st.lieux.find((l) => l.id === id) || null;
export const lieuNom = (st, id) => (lieuOf(st, id) || {}).nom || "";
export const lieuAdresse = (l) => (l && l.rue ? `${l.complement ? l.complement + ", " : ""}${l.rue} ${l.no || ""}, ${l.npa || ""} ${l.localite || ""}`.replace(/\s+/g, " ").trim() : "");
export const serviceOf = (st, id) => st.prestations.find((p) => p.id === id) || null;

// ---------- Patients ----------
export const fullName = (p) => (p ? `${p.prenom || ""} ${p.nom || ""}`.trim() || "(sans nom)" : "Patient supprimé");
export const sortName = (p) => `${p.nom || ""} ${p.prenom || ""}`.toLowerCase();
export function phoneIntl(p) {
  let d = String(p || "").replace(/[^\d+]/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = "+" + d.slice(2);
  else if (d.startsWith("0")) d = "+41" + d.slice(1);
  else if (!d.startsWith("+")) d = "+" + d;
  return d;
}
export const fmtPhone = (p) => {
  const d = phoneIntl(p);
  const m = /^\+41(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(d);
  return m ? `+41 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p || "";
};
export const waLink = (phone, text = "") => `https://wa.me/${phoneIntl(phone).replace("+", "")}${text ? "?text=" + encodeURIComponent(text) : ""}`;
export const smsLink = (phone, text = "") => `sms:${phoneIntl(phone)}${text ? "?&body=" + encodeURIComponent(text) : ""}`;
export const mailLink = (email, subject = "", body = "") => `mailto:${email || ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
export const contactPhone = (p) => (p ? p.tel || (p.representant && p.representant.tel) || "" : "");
export const contactEmail = (p) => (p ? p.email || (p.representant && p.representant.email) || "" : "");

export function searchText(p) {
  return `${p.prenom || ""} ${p.nom || ""} ${p.tel || ""} ${(p.tel || "").replace(/\D/g, "")} ${p.email || ""} ${(p.representant && p.representant.nom) || ""} ${p.naissance || ""}`.toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "");
}
export const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

// ---------- Rendez-vous ----------
export function apptsOf(vault, patientId) {
  return vault.all("appt").filter((a) => a.patientId === patientId).sort((a, b) => (a.start < b.start ? -1 : 1));
}
export function nextAppt(vault, patientId, from = null) {
  const now = from || new Date().toISOString();
  const t = today();
  return apptsOf(vault, patientId).find((a) => a.start.slice(0, 10) >= t && !isCancelled(a) && a.statut !== "termine" && a.statut !== "absent") || null;
}
export function lastAppt(vault, patientId) {
  const t = today();
  const list = apptsOf(vault, patientId).filter((a) => a.start.slice(0, 10) <= t && (a.statut === "termine" || (!isCancelled(a) && a.statut !== "absent" && a.start.slice(0, 10) < t)));
  return list[list.length - 1] || null;
}
export const apptDuration = (a) => Math.max(5, minutesBetween(a.start, a.end));

// ---------- Factures ----------
export const lineTotal = (l) => round2((Number(l.qte) || 0) * (Number(l.prix) || 0));
export function invTotals(inv) {
  const total = round2((inv.lignes || []).reduce((s, l) => s + lineTotal(l), 0));
  const paid = round2((inv.paiements || []).reduce((s, p) => s + (Number(p.montant) || 0), 0));
  return { total, paid, solde: round2(total - paid) };
}
export const invDue = (inv, st) => (inv.date ? addDays(inv.date, Number(inv.delai != null ? inv.delai : (st && st.facturation.delai) || 30)) : "");
export function invStatus(inv) {
  if (inv.annulee) return "annulee";
  if (!inv.numero) return "brouillon";
  const { total, paid, solde } = invTotals(inv);
  if (solde <= 0.004) return "payee";
  if (inv.echeance && inv.echeance < today()) return "retard";
  if (paid > 0 && total > 0) return "partielle";
  return "emise";
}
export const INV_STATUTS = {
  brouillon: { nom: "Brouillon", c: "#6b6f73" },
  emise: { nom: "Émise", c: "#1C75BB" },
  partielle: { nom: "Partiellement payée", c: "#b7791f" },
  retard: { nom: "En retard", c: "#b91c1c" },
  payee: { nom: "Payée", c: "#2e7d32" },
  annulee: { nom: "Annulée", c: "#6b6f73" },
};
export function nextInvoiceNumber(vault, year) {
  let max = 0;
  for (const inv of vault.all("invoice")) {
    const m = /^(\d{4})-(\d+)$/.exec(inv.numero || "");
    if (m && m[1] === String(year)) max = Math.max(max, +m[2]);
  }
  return `${year}-${String(max + 1).padStart(3, "0")}`;
}
export function patientBalance(vault, patientId) {
  let due = 0;
  for (const inv of vault.all("invoice")) {
    if (inv.patientId !== patientId || inv.annulee || !inv.numero) continue;
    due += invTotals(inv).solde;
  }
  return round2(due);
}
export const invoicedApptIds = (vault) => {
  const s = new Set();
  for (const inv of vault.all("invoice")) if (!inv.annulee) for (const l of inv.lignes || []) if (l.apptId) s.add(l.apptId);
  return s;
};

// ---------- Paiements (vue « encaissements ») ----------
export function allPayments(vault) {
  const out = [];
  for (const inv of vault.all("invoice")) {
    if (inv.annulee) continue;
    for (const p of inv.paiements || []) out.push({ ...p, invoice: inv });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

// ---------- Modèles de messages ----------
export function fillTemplate(text, ctx) {
  return String(text || "").replace(/\{(\w+)\}/g, (m, k) => (ctx[k] != null ? ctx[k] : ""));
}
export function apptContext(st, a, p) {
  const l = lieuOf(st, a && a.lieu);
  const addr = lieuAdresse(l);
  return {
    prenom: (p && p.prenom) || "", nom: (p && p.nom) || "",
    date: a ? fmtDate(a.start, { dow: true }) : "", jour: a ? relDayText(a.start) : "", heure: a ? timeOf(a.start) : "",
    lieu: l ? l.nom : "", adresse: addr ? " – " + addr : "",
  };
}
function relDayText(s) {
  const n = daysBetween(today(), s.slice(0, 10));
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  return "le " + fmtDate(s, { dow: true, noYear: true });
}

// ---------- Divers ----------
export const weekdayName = (n) => DAYS[n];
export function parseHours(s) {
  // "08:30-12:00, 13:30-18:30" → [[510,720],[810,1110]]
  return String(s || "").split(",").map((x) => x.trim()).filter(Boolean).map((r) => {
    const [a, b] = r.split("-").map((t) => t.trim());
    return [tmin(a), tmin(b)];
  }).filter(([a, b]) => a != null && b != null && b > a);
}
export { toDate };
