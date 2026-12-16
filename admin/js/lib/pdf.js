// Générateur PDF minimal (polices standard Helvetica, encodage WinAnsi).
// Coordonnées en millimètres depuis le coin supérieur gauche de la page.

// Largeurs des glyphes Helvetica / Helvetica-Bold (octets 32 à 255, 1/1000 em).
const W_H = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const W_HB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

const MM = 72 / 25.4;
const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e,
  0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
const SUBST = { 0x202f: 0x20, 0x2009: 0x20, 0x200a: 0x20, 0x2002: 0x20, 0x2003: 0x20, 0x2011: 0x2d, 0x2010: 0x2d, 0x2212: 0x2d, 0x2264: 0x3c, 0x2265: 0x3e, 0x2192: 0x3e };

export function toWinAnsi(str) {
  const out = [];
  for (const ch of String(str == null ? "" : str).normalize("NFC")) {
    const c = ch.codePointAt(0);
    if (c === 10 || c === 13 || c === 9) { out.push(32); continue; }
    if (c >= 32 && c < 127) out.push(c);
    else if (c >= 160 && c <= 255) out.push(c);
    else if (CP1252[c]) out.push(CP1252[c]);
    else if (SUBST[c]) out.push(SUBST[c]);
    else {
      const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const b = base.codePointAt(0);
      out.push(b >= 32 && b < 127 ? b : 63);
    }
  }
  return out;
}

export function textWidth(str, size, bold = false) {
  const W = bold ? W_HB : W_H;
  let w = 0;
  for (const b of toWinAnsi(str)) w += W[b - 32] || 556;
  return (w / 1000) * size / MM; // en mm
}

export function wrapText(str, size, maxW, bold = false) {
  const lines = [];
  for (const para of String(str == null ? "" : str).split(/\r?\n/)) {
    const words = para.split(/ +/);
    let cur = "";
    for (const w of words) {
      const t = cur ? cur + " " + w : w;
      if (textWidth(t, size, bold) <= maxW || !cur) {
        if (!cur && textWidth(w, size, bold) > maxW) {
          let part = "";
          for (const ch of w) { if (textWidth(part + ch, size, bold) > maxW && part) { lines.push(part); part = ch; } else part += ch; }
          cur = part;
        } else cur = t;
      } else { lines.push(cur); cur = w; }
    }
    lines.push(cur);
  }
  return lines;
}

const hex = (bytes) => bytes.map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
const f = (n) => (Math.round(n * 1000) / 1000).toString();
function rgb(c) {
  if (!c) return [0, 0, 0];
  if (Array.isArray(c)) return c;
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c);
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [0, 0, 0];
}

export class PDF {
  constructor({ title = "", author = "" } = {}) {
    this.pages = [];
    this.title = title;
    this.author = author;
    this.W = 210; this.H = 297;
    this.addPage();
  }
  addPage() { this.cur = []; this.pages.push(this.cur); return this; }
  get pageCount() { return this.pages.length; }
  _x(mm) { return mm * MM; }
  _y(mm) { return (this.H - mm) * MM; }
  _op(s) { this.cur.push(s); }

  text(x, y, str, o = {}) {
    const size = o.size || 10, bold = !!o.bold;
    const bytes = toWinAnsi(str);
    let xx = x;
    if (o.align === "right") xx = x - textWidth(str, size, bold);
    else if (o.align === "center") xx = x - textWidth(str, size, bold) / 2;
    const [r, g, b] = rgb(o.color);
    const font = o.font || (bold ? "F2" : o.italic ? "F3" : "F1");
    this._op(`BT ${f(r)} ${f(g)} ${f(b)} rg /${font} ${f(size)} Tf ${f(this._x(xx))} ${f(this._y(y))} Td <${hex(bytes)}> Tj ET`);
    return this;
  }
  // Texte sur plusieurs lignes ; renvoie la position y sous le bloc.
  para(x, y, str, o = {}) {
    const size = o.size || 10, lh = o.lh || size * 0.42;
    const lines = wrapText(str, size, o.width || 170, o.bold);
    lines.forEach((l, i) => this.text(x, y + i * lh, l, o));
    return y + lines.length * lh;
  }
  line(x1, y1, x2, y2, o = {}) {
    const [r, g, b] = rgb(o.color);
    const dash = o.dash ? `[${o.dash.map((d) => f(d * MM)).join(" ")}] 0 d` : "[] 0 d";
    this._op(`q ${f(r)} ${f(g)} ${f(b)} RG ${f((o.width || 0.2) * MM)} w ${dash} ${f(this._x(x1))} ${f(this._y(y1))} m ${f(this._x(x2))} ${f(this._y(y2))} l S Q`);
    return this;
  }
  rect(x, y, w, h, o = {}) {
    const ops = ["q"];
    if (o.fill) { const [r, g, b] = rgb(o.fill); ops.push(`${f(r)} ${f(g)} ${f(b)} rg`); }
    if (o.stroke) { const [r, g, b] = rgb(o.stroke); ops.push(`${f(r)} ${f(g)} ${f(b)} RG ${f((o.width || 0.2) * MM)} w`); }
    ops.push(`${f(this._x(x))} ${f(this._y(y + h))} ${f(w * MM)} ${f(h * MM)} re ${o.fill && o.stroke ? "B" : o.fill ? "f" : "S"} Q`);
    this._op(ops.join(" "));
    return this;
  }
  // Ensemble de rectangles pleins (modules d'un code QR) en une seule opération.
  rects(list, color = "#000000") {
    const [r, g, b] = rgb(color);
    const parts = list.map(([x, y, w, h]) => `${f(this._x(x))} ${f(this._y(y + h))} ${f(w * MM)} ${f(h * MM)} re`);
    this._op(`q ${f(r)} ${f(g)} ${f(b)} rg ${parts.join(" ")} f Q`);
    return this;
  }

  toBytes() {
    const objs = [];
    const add = (s) => { objs.push(s); return objs.length; };
    const catalog = add(null), pagesObj = add(null);
    const fonts = {
      F1: add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
      F2: add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"),
      F3: add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>"),
      F4: add("<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>"),
    };
    const fontDict = Object.entries(fonts).map(([k, v]) => `/${k} ${v} 0 R`).join(" ");
    const kids = [];
    for (const ops of this.pages) {
      const content = ops.join("\n");
      const c = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${f(this.W * MM)} ${f(this.H * MM)}] /Resources << /Font << ${fontDict} >> >> /Contents ${c} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, "0");
    const date = `D:${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    const info = add(`<< /Producer <${hex(toWinAnsi("HOMEOMED espace admin"))}> /Title <${hex(toWinAnsi(this.title))}> /Author <${hex(toWinAnsi(this.author))}> /CreationDate (${date}) >>`);
    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const o of offs) out += String(o).padStart(10, "0") + " 00000 n \n";
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
  toBlob() { return new Blob([this.toBytes()], { type: "application/pdf" }); }
}
