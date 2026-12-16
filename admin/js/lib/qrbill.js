// QR-facture suisse (norme SIX, version 2.3 : adresses structurées « S »).
import qrcode from "./qrcode.js";

// Encodage UTF-8 exigé par la norme.
qrcode.stringToBytes = (s) => Array.from(new TextEncoder().encode(s));

export const cleanIban = (s) => String(s || "").replace(/\s+/g, "").toUpperCase();
export const formatIban = (s) => cleanIban(s).replace(/(.{4})/g, "$1 ").trim();

export function ibanValid(iban) {
  const s = cleanIban(iban);
  if (!/^(CH|LI)\d{2}[0-9A-Z]{17}$/.test(s)) return false;
  let mod = 0;
  for (const ch of s.slice(4) + s.slice(0, 4)) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of v) mod = (mod * 10 + +d) % 97;
  }
  return mod === 1;
}
export function isQrIban(iban) {
  const iid = +cleanIban(iban).slice(4, 9);
  return iid >= 30000 && iid <= 31999;
}

// Référence QR (27 chiffres, clé modulo 10 récursif).
const T = [0, 9, 4, 6, 8, 2, 7, 1, 3, 5];
export function mod10(digits) { let c = 0; for (const d of String(digits)) c = T[(c + +d) % 10]; return (10 - c) % 10; }
export function qrrReference(n) { const base = String(n).replace(/\D/g, "").padStart(26, "0").slice(-26); return base + mod10(base); }
export const formatQrr = (r) => r.replace(/^(\d{2})(\d{5})(\d{5})(\d{5})(\d{5})(\d{5})$/, "$1 $2 $3 $4 $5 $6");

// Référence créancier ISO 11649 (RF…).
export function scorReference(base) {
  const b = String(base).toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 21);
  const conv = (s) => [...s].map((ch) => (/\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55))).join("");
  let mod = 0;
  for (const d of conv(b + "RF00")) mod = (mod * 10 + +d) % 97;
  return "RF" + String(98 - mod).padStart(2, "0") + b;
}
export function scorValid(ref) {
  const r = String(ref).replace(/\s/g, "").toUpperCase();
  if (!/^RF\d{2}[0-9A-Z]{1,21}$/.test(r)) return false;
  const conv = (s) => [...s].map((ch) => (/\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55))).join("");
  let mod = 0;
  for (const d of conv(r.slice(4) + r.slice(0, 4))) mod = (mod * 10 + +d) % 97;
  return mod === 1;
}
export const formatScor = (r) => r.replace(/(.{4})/g, "$1 ").trim();

// Référence d'une facture selon le type de compte.
export function invoiceReference(iban, numero) {
  const digits = String(numero || "").replace(/\D/g, "");
  if (isQrIban(iban)) return { type: "QRR", ref: qrrReference(digits) };
  if (digits) return { type: "SCOR", ref: scorReference(digits) };
  return { type: "NON", ref: "" };
}
export const formatRef = (r) => (!r || !r.ref ? "" : r.type === "QRR" ? formatQrr(r.ref) : formatScor(r.ref));

// Caractères autorisés (latin) ; le reste est translittéré.
const clean = (s, max) => String(s || "").replace(/[\r\n\t]+/g, " ")
  .replace(/[^\x20-\x7E\xA0-\xFFŒœŠšŽžŸ€]/g, (c) => c.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E]/g, "") || ".")
  .trim().slice(0, max);
const amountStr = (n) => (n == null || n === "" ? "" : (Math.round(Number(n) * 100) / 100).toFixed(2));

export function qrPayload(b) {
  const addr = (a) => (a && a.name ? ["S", clean(a.name, 70), clean(a.street, 70), clean(a.no, 16), clean(a.npa, 16), clean(a.city, 35), clean(a.country || "CH", 2).toUpperCase()] : ["", "", "", "", "", "", ""]);
  const lines = [
    "SPC", "0200", "1", cleanIban(b.iban), ...addr(b.creditor),
    "", "", "", "", "", "", "",
    amountStr(b.amount), b.currency || "CHF", ...addr(b.debtor),
    b.reference ? b.reference.type : "NON", b.reference ? String(b.reference.ref || "").replace(/\s/g, "") : "",
    clean(b.message, 140), "EPD",
  ];
  if (b.billInfo) lines.push(clean(b.billInfo, 140));
  return lines.join("\n");
}

export function qrMatrix(text) {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  return { n, dark: (r, c) => qr.isDark(r, c) };
}

const fmtAmount = (n) => {
  const [i, d] = (Math.round(Number(n) * 100) / 100).toFixed(2).split(".");
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + "." + d;
};
const addrLines = (a) => (a && a.name ? [a.name, [a.street, a.no].filter(Boolean).join(" "), [a.country && a.country !== "CH" ? a.country + "-" : "", a.npa, " ", a.city].join("").trim()].filter(Boolean) : []);

function corners(pdf, x, y, w, h) {
  const l = 3, o = { width: 0.26 };
  pdf.line(x, y, x + l, y, o); pdf.line(x, y, x, y + l, o);
  pdf.line(x + w - l, y, x + w, y, o); pdf.line(x + w, y, x + w, y + l, o);
  pdf.line(x, y + h - l, x, y + h, o); pdf.line(x, y + h, x + l, y + h, o);
  pdf.line(x + w, y + h - l, x + w, y + h, o); pdf.line(x + w - l, y + h, x + w, y + h, o);
}

// Dessine le récépissé + la section paiement (210 × 105 mm) en bas de la page courante.
export function drawQrBill(pdf, b) {
  const y0 = 297 - 105;
  const payload = qrPayload(b);
  const ref = b.reference && b.reference.ref ? formatRef(b.reference) : "";
  const cred = [formatIban(b.iban), ...addrLines(b.creditor)];
  const debt = addrLines(b.debtor);

  pdf.text(105, y0 - 1.6, "À détacher avant le versement", { size: 7, align: "center", color: "#555555" });
  pdf.line(0, y0, 210, y0, { width: 0.2, dash: [1, 1] });
  pdf.line(62, y0, 62, 297, { width: 0.2, dash: [1, 1] });

  // ----- Récépissé -----
  pdf.text(5, y0 + 9, "Récépissé", { size: 11, bold: true });
  let y = y0 + 15;
  const rh = (t) => { pdf.text(5, y, t, { size: 6, bold: true }); y += 3.2; };
  const rv = (t) => { pdf.text(5, y, t, { size: 8 }); y += 3.5; };
  rh("Compte / Payable à"); cred.forEach(rv); y += 2.6;
  if (ref) { rh("Référence"); rv(ref); y += 2.6; }
  if (debt.length) { rh("Payable par"); debt.forEach(rv); }
  else { rh("Payable par (nom/adresse)"); corners(pdf, 5, y - 1, 52, 20); }
  pdf.text(5, y0 + 70, "Monnaie", { size: 6, bold: true });
  pdf.text(18, y0 + 70, "Montant", { size: 6, bold: true });
  pdf.text(5, y0 + 74, b.currency || "CHF", { size: 8 });
  if (b.amount != null && b.amount !== "") pdf.text(18, y0 + 74, fmtAmount(b.amount), { size: 8 });
  else corners(pdf, 27, y0 + 69, 30, 10);
  pdf.text(57, y0 + 84, "Point de dépôt", { size: 6, bold: true, align: "right" });

  // ----- Section paiement -----
  pdf.text(67, y0 + 9, "Section paiement", { size: 11, bold: true });
  const m = qrMatrix(payload);
  const size = 46, x0 = 67, q0 = y0 + 17, cell = size / m.n;
  const rects = [];
  for (let r = 0; r < m.n; r++) {
    let c = 0;
    while (c < m.n) {
      if (m.dark(r, c)) {
        let e = c;
        while (e + 1 < m.n && m.dark(r, e + 1)) e++;
        rects.push([x0 + c * cell, q0 + r * cell, (e - c + 1) * cell + 0.01, cell + 0.01]);
        c = e + 1;
      } else c++;
    }
  }
  pdf.rects(rects);
  const cx = x0 + size / 2, cy = q0 + size / 2;
  pdf.rect(cx - 3.5, cy - 3.5, 7, 7, { fill: "#FFFFFF" });
  pdf.rect(cx - 3, cy - 3, 6, 6, { fill: "#000000" });
  const arm = 3.75, th = 1.125;
  pdf.rect(cx - th / 2, cy - arm / 2, th, arm, { fill: "#FFFFFF" });
  pdf.rect(cx - arm / 2, cy - th / 2, arm, th, { fill: "#FFFFFF" });

  pdf.text(67, y0 + 70, "Monnaie", { size: 8, bold: true });
  pdf.text(80, y0 + 70, "Montant", { size: 8, bold: true });
  pdf.text(67, y0 + 75, b.currency || "CHF", { size: 10 });
  if (b.amount != null && b.amount !== "") pdf.text(80, y0 + 75, fmtAmount(b.amount), { size: 10 });
  else corners(pdf, 78, y0 + 72, 40, 15);

  y = y0 + 9;
  const ph = (t) => { pdf.text(118, y, t, { size: 8, bold: true }); y += 3.9; };
  const pv = (t) => { pdf.text(118, y, t, { size: 10 }); y += 4.2; };
  ph("Compte / Payable à"); cred.forEach(pv); y += 2.4;
  if (ref) { ph("Référence"); pv(ref); y += 2.4; }
  if (b.message) {
    ph("Informations supplémentaires");
    for (const l of wrapSimple(b.message, 48)) pv(l);
    y += 2.4;
  }
  if (debt.length) { ph("Payable par"); debt.forEach(pv); }
  else { ph("Payable par (nom/adresse)"); corners(pdf, 118, y - 1.5, 65, 25); }
  return payload;
}

function wrapSimple(s, n) {
  const out = []; let cur = "";
  for (const w of String(s).split(/\s+/)) {
    if ((cur + " " + w).trim().length > n && cur) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  return out.slice(0, 3);
}
