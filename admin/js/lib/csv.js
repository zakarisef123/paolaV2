// Export CSV lisible par Excel / Numbers (séparateur « ; », UTF-8 avec BOM).
const risky = /^[=+\-@\t\r]/;
function cell(v) {
  if (v == null) return "";
  let s = typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v);
  // Protection contre l'injection de formules (sauf nombres négatifs).
  if (risky.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export function toCSV(rows, cols) {
  const lines = [cols.map((c) => cell(c.h)).join(";")];
  for (const r of rows) lines.push(cols.map((c) => cell(c.v(r))).join(";"));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
// Numéro suisse au format national (évite qu'Excel prenne « +41… » pour une formule).
export const phoneNat = (p) => String(p || "").replace(/^\s*(\+|00)41\s*/, "0");
