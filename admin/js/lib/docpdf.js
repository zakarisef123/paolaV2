// Documents PDF : facture (Tarif 590 ou simple) avec QR-facture, quittance, rappel, prescription.
import { PDF, wrapText } from "./pdf.js";
import { drawQrBill, invoiceReference, ibanValid } from "./qrbill.js";
import { fmtDate, timeOf } from "../dates.js";

const DEEP = "#114774", GREY = "#555555", LINE = "#C9D3DD", SOFT = "#F2F6FA";
const money = (n) => {
  const [i, d] = (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).split(".");
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, "’") + "." + d;
};
const d10 = (s) => (s ? fmtDate(s.slice(0, 10), { short: true }) : "");
const SEXE = { F: "féminin", M: "masculin", X: "autre" };
const MOTIF = { maladie: "Maladie", accident: "Accident", maternite: "Maternité", prevention: "Prévention" };

function header(pdf, em, cab) {
  pdf.text(20, 22, cab.nom || "HOMEOMED", { size: 17, bold: true, color: DEEP });
  let y = 29;
  pdf.text(20, y, cab.praticienne || "", { size: 10, bold: true }); y += 4.4;
  if (cab.titre) { pdf.text(20, y, cab.titre, { size: 9, color: GREY }); y += 4.2; }
  if (em.rue) { pdf.text(20, y, `${em.rue} ${em.no || ""}, ${em.npa || ""} ${em.localite || ""}`.replace(/\s+/g, " "), { size: 9, color: GREY }); y += 4.2; }
  const contact = [cab.tel && "Tél. " + cab.tel, cab.email, cab.site].filter(Boolean).join(" · ");
  if (contact) { pdf.text(20, y, contact, { size: 9, color: GREY }); y += 4.2; }
  const ids = [em.rcc && "N° RCC " + em.rcc, em.gln && "GLN " + em.gln].filter(Boolean).join(" · ");
  if (ids) { pdf.text(20, y, ids, { size: 9, color: GREY }); y += 4.2; }
  return y;
}

function addressBlock(pdf, lines, y = 52) {
  for (const l of lines.filter(Boolean)) { pdf.text(118, y, l, { size: 10.5 }); y += 4.8; }
}

function footer(pdf, cab, y = 286) {
  if (cab.mention) pdf.text(105, y, cab.mention, { size: 8, align: "center", color: GREY });
}

// Coordonnées figées au moment de l'émission (les factures émises ne changent plus).
export function invoiceContext(inv, st, patient) {
  const em = inv.emetteur || { ...st.facturation };
  const cab = inv.cabinet || { ...st.cabinet };
  const p = inv.patientSnap || snapPatient(patient);
  const deb = inv.debiteur || debtorOf(p);
  return { em, cab, p, deb };
}
export function snapPatient(p) {
  if (!p) return {};
  const a = p.adresse || {};
  return {
    prenom: p.prenom || "", nom: p.nom || "", naissance: p.naissance || "", sexe: p.sexe || "",
    rue: a.rue || "", no: a.no || "", npa: a.npa || "", localite: a.localite || "", pays: a.pays || "CH",
    avs: p.avs || "", assurance: p.assurance || "", numeroAssure: p.numeroAssure || "",
    representant: p.representant && p.representant.nom ? { nom: p.representant.nom, lien: p.representant.lien || "" } : null,
  };
}
export function debtorOf(p) {
  const name = p.representant && p.representant.nom ? p.representant.nom : `${p.prenom || ""} ${p.nom || ""}`.trim();
  return { name, street: p.rue || "", no: p.no || "", npa: p.npa || "", city: p.localite || "", country: (p.pays || "CH").toUpperCase().slice(0, 2) };
}
const debtorComplete = (d) => !!(d && d.name && d.npa && d.city);

export function qrData(inv, ctx, amount) {
  const { em, deb } = ctx;
  if (!ibanValid(em.iban)) return null;
  return {
    iban: em.iban,
    creditor: { name: em.titulaire || ctx.cab.praticienne, street: em.rue, no: em.no, npa: em.npa, city: em.localite, country: em.pays || "CH" },
    amount, currency: "CHF",
    debtor: debtorComplete(deb) ? deb : null,
    reference: inv.reference || invoiceReference(em.iban, inv.numero),
    message: `Facture ${inv.numero || ""}`.trim(),
  };
}

// ---------------------------------------------------------------- Facture / quittance / rappel
export function invoicePdf(inv, st, patient, kind = "facture", extra = {}) {
  const ctx = invoiceContext(inv, st, patient);
  const { em, cab, p, deb } = ctx;
  const is590 = inv.type !== "simple";
  const lines = inv.lignes || [];
  const total = lines.reduce((s, l) => s + (Number(l.qte) || 0) * (Number(l.prix) || 0), 0);
  const paid = (inv.paiements || []).reduce((s, x) => s + (Number(x.montant) || 0), 0);
  const solde = Math.round((total - paid) * 100) / 100;
  const titles = { facture: `Facture n° ${inv.numero || "(brouillon)"}`, quittance: `Quittance – facture n° ${inv.numero}`, rappel: `${extra.niveau > 1 ? extra.niveau + "e rappel" : "Rappel"} – facture n° ${inv.numero}` };
  const pdf = new PDF({ title: titles[kind], author: cab.praticienne });

  header(pdf, em, cab);
  addressBlock(pdf, [deb.name, [deb.street, deb.no].filter(Boolean).join(" "), `${deb.npa || ""} ${deb.city || ""}`.trim(), deb.country && deb.country !== "CH" ? deb.country : ""]);
  if (!inv.numero) pdf.text(190, 22, "BROUILLON", { size: 12, bold: true, color: "#B91C1C", align: "right" });

  let y = 86;
  pdf.text(20, y, titles[kind], { size: 14, bold: true, color: DEEP });
  y += 8;
  // Bloc d'informations sur deux colonnes
  const left = [
    ["Date", d10(kind === "rappel" ? extra.date : inv.date)],
    kind === "facture" && inv.echeance ? ["Échéance", d10(inv.echeance)] : null,
    kind === "rappel" ? ["Facture du", d10(inv.date)] : null,
    is590 ? ["Tarif", "590 – Médecine complémentaire"] : null,
    is590 ? ["Loi", "LCA (assurance complémentaire)"] : null,
    is590 ? ["Motif", MOTIF[inv.motif || "maladie"]] : null,
  ].filter(Boolean);
  const right = [
    ["Patient·e", `${p.prenom || ""} ${p.nom || ""}`.trim()],
    p.naissance ? ["Date de naissance", d10(p.naissance) + (p.sexe && SEXE[p.sexe] ? ` (${SEXE[p.sexe]})` : "")] : null,
    p.representant ? ["Représentant·e", p.representant.nom] : null,
    p.assurance ? ["Assurance", p.assurance] : null,
    p.numeroAssure ? ["N° d'assuré·e", p.numeroAssure] : null,
    p.avs ? ["N° AVS", p.avs] : null,
  ].filter(Boolean);
  const rows = Math.max(left.length, right.length);
  for (let i = 0; i < rows; i++) {
    if (left[i]) { pdf.text(20, y, left[i][0], { size: 8.5, color: GREY }); pdf.text(48, y, left[i][1], { size: 9 }); }
    if (right[i]) { pdf.text(108, y, right[i][0], { size: 8.5, color: GREY }); pdf.text(140, y, right[i][1], { size: 9 }); }
    y += 4.6;
  }
  y += 4;

  if (kind === "rappel") {
    y = pdf.para(20, y, extra.texte || "Sauf erreur de notre part, la facture ci-dessous n'a pas encore été réglée. Nous vous remercions de bien vouloir procéder au paiement du solde dans les meilleurs délais. Si le paiement a été effectué entre-temps, merci de ne pas tenir compte de ce rappel.", { size: 9.5, width: 170, lh: 4.4 });
    y += 4;
  }

  // Tableau des prestations
  const C = is590
    ? { date: 20, tarif: 40, code: 51, txt: 64, txtW: 76, qte: 152, prix: 172, mt: 190 }
    : { date: 20, txt: 42, txtW: 102, qte: 152, prix: 172, mt: 190 };
  const head = () => {
    pdf.rect(18, y - 4.2, 174, 6.4, { fill: SOFT });
    pdf.text(C.date, y, "Date", { size: 8, bold: true, color: DEEP });
    if (is590) { pdf.text(C.tarif, y, "Tarif", { size: 8, bold: true, color: DEEP }); pdf.text(C.code, y, "Code", { size: 8, bold: true, color: DEEP }); }
    pdf.text(C.txt, y, "Prestation", { size: 8, bold: true, color: DEEP });
    pdf.text(C.qte, y, "Qté", { size: 8, bold: true, color: DEEP, align: "right" });
    pdf.text(C.prix, y, "Prix", { size: 8, bold: true, color: DEEP, align: "right" });
    pdf.text(C.mt, y, "Montant", { size: 8, bold: true, color: DEEP, align: "right" });
    y += 6.5;
  };
  const hasQr = kind !== "quittance" && solde > 0 && !!qrData(inv, ctx, solde);
  const limit = hasQr ? 178 : 268;
  head();
  for (const l of lines) {
    const tl = wrapText(l.libelle || "", 9, C.txtW);
    const h = Math.max(1, tl.length) * 4.2 + 1.6;
    if (y + h > limit && y > 140) { pdf.addPage(); header(pdf, em, cab); y = 70; pdf.text(20, y - 8, titles[kind] + " (suite)", { size: 11, bold: true, color: DEEP }); head(); }
    pdf.text(C.date, y, d10(l.date), { size: 9 });
    if (is590) { pdf.text(C.tarif, y, "590", { size: 9 }); pdf.text(C.code, y, l.code || "", { size: 9 }); }
    tl.forEach((t, i) => pdf.text(C.txt, y + i * 4.2, t, { size: 9 }));
    pdf.text(C.qte, y, String(Number(l.qte) || 0), { size: 9, align: "right" });
    pdf.text(C.prix, y, money(l.prix), { size: 9, align: "right" });
    pdf.text(C.mt, y, money((Number(l.qte) || 0) * (Number(l.prix) || 0)), { size: 9, align: "right" });
    y += h;
    pdf.line(20, y - 3, 190, y - 3, { color: "#E3E8EE", width: 0.15 });
  }
  y += 1;
  pdf.line(120, y - 2.4, 190, y - 2.4, { color: DEEP, width: 0.35 });
  y += 2;
  pdf.text(120, y, "Total CHF", { size: 10, bold: true });
  pdf.text(190, y, money(total), { size: 10, bold: true, align: "right" });
  y += 5.5;
  if (paid > 0 && kind !== "quittance") {
    pdf.text(120, y, "Déjà payé", { size: 9, color: GREY }); pdf.text(190, y, "– " + money(paid), { size: 9, align: "right", color: GREY }); y += 5;
    pdf.text(120, y, "Solde dû CHF", { size: 10, bold: true }); pdf.text(190, y, money(solde), { size: 10, bold: true, align: "right" }); y += 6;
  }
  if (kind === "quittance") {
    y += 2;
    pdf.text(20, y, "Paiements reçus", { size: 10, bold: true, color: DEEP }); y += 5.5;
    const MODES = { especes: "espèces", twint: "TWINT", virement: "virement", carte: "carte", autre: "autre" };
    for (const x of inv.paiements || []) {
      pdf.text(20, y, `${d10(x.date)} – ${MODES[x.mode] || x.mode || ""}`, { size: 9 });
      pdf.text(190, y, money(x.montant), { size: 9, align: "right" });
      y += 4.6;
    }
    y += 3;
    const ok = solde <= 0.004;
    pdf.text(20, y, ok ? `Facture entièrement acquittée${(inv.paiements || []).length ? " le " + d10(inv.paiements[inv.paiements.length - 1].date) : ""}.` : `Solde restant dû : CHF ${money(solde)}`, { size: 10, bold: true, color: ok ? "#1F7F77" : "#B91C1C" });
    y += 9;
    pdf.text(20, y, `${em.localite || ""}, le ${d10(extra.date || new Date().toISOString())}`, { size: 9 }); y += 12;
    pdf.text(20, y, cab.praticienne || "", { size: 9 });
  }
  y += 4;
  if (inv.remarques && kind !== "rappel") y = pdf.para(20, y, inv.remarques, { size: 9, width: 170, lh: 4.2, color: GREY }) + 2;
  if (kind === "facture" && solde > 0) {
    const txt = hasQr ? (em.texte || "Merci de régler ce montant au moyen de la QR-facture ci-dessous.") : (ibanValid(em.iban) ? "" : "Coordonnées de paiement : voir avec le cabinet.");
    if (txt) y = pdf.para(20, y, txt, { size: 9, width: 170, lh: 4.2 }) + 1;
  }
  if (is590 && kind !== "rappel") pdf.para(20, y + 1, "Document à transmettre à votre assurance complémentaire. Le remboursement dépend de votre contrat.", { size: 8, width: 170, lh: 3.8, color: GREY });

  if (hasQr) {
    let onNew = false;
    if (y > 186 || pdf.pageCount > 1) {
      footer(pdf, cab);
      pdf.addPage();
      header(pdf, em, cab);
      pdf.text(20, 86, `${titles[kind]} – bulletin de versement`, { size: 12, bold: true, color: DEEP });
      onNew = true;
    }
    footer(pdf, cab, 186);
    drawQrBill(pdf, qrData(inv, ctx, solde));
  } else footer(pdf, cab);
  return pdf.toBlob();
}

// ---------------------------------------------------------------- Prescription
export function prescriptionPdf(cons, patient, st) {
  const cab = st.cabinet, em = st.facturation;
  const pdf = new PDF({ title: "Prescription", author: cab.praticienne });
  header(pdf, em, cab);
  let y = 80;
  pdf.text(20, y, "Prescription", { size: 15, bold: true, color: DEEP });
  y += 9;
  pdf.text(20, y, "Pour", { size: 9, color: GREY });
  pdf.text(40, y, `${patient.prenom || ""} ${patient.nom || ""}`.trim() + (patient.naissance ? ` (né·e le ${d10(patient.naissance)})` : ""), { size: 10, bold: true });
  y += 5.5;
  pdf.text(20, y, "Date", { size: 9, color: GREY });
  pdf.text(40, y, d10(cons.date), { size: 10 });
  y += 11;
  for (const rx of cons.prescriptions || []) {
    if (!rx.remede) continue;
    if (y > 260) { footer(pdf, cab); pdf.addPage(); header(pdf, em, cab); y = 80; }
    pdf.rect(20, y - 4.5, 1.2, 6, { fill: "#1F7F77" });
    pdf.text(25, y, `${rx.remede}${rx.puissance ? " " + rx.puissance : ""}`, { size: 11, bold: true });
    y += 5.2;
    const details = [rx.forme, rx.posologie, rx.duree && "pendant " + rx.duree].filter(Boolean).join(" – ");
    if (details) y = pdf.para(25, y, details, { size: 9.5, width: 160, lh: 4.4 });
    y += 5;
  }
  if (cons.conseils) {
    y += 2;
    pdf.text(20, y, "Conseils", { size: 10, bold: true, color: DEEP });
    y = pdf.para(20, y + 5.5, cons.conseils, { size: 9.5, width: 170, lh: 4.4 }) + 4;
  }
  y = Math.max(y + 10, 230);
  pdf.text(120, y, `${em.localite || ""}, le ${d10(cons.date)}`, { size: 9.5 });
  pdf.text(120, y + 14, cab.praticienne || "", { size: 9.5 });
  if (cab.titre) pdf.text(120, y + 18.5, cab.titre, { size: 8.5, color: GREY });
  footer(pdf, cab);
  return pdf.toBlob();
}

export { money as pdfMoney, timeOf };
