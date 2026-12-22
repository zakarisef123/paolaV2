// Lecture de tableaux Excel (.xlsx), Numbers exporté en .xlsx, ou CSV, dans le navigateur.
// Rien n'est envoyé : le fichier est lu sur l'appareil. Renvoie [{ name, rows: [[cellule…]…] }].

// --- ZIP (le format .xlsx est un ZIP de fichiers XML) ---
async function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Ce fichier n'est pas un classeur Excel (.xlsx) lisible.");
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map();
  const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nl));
    files.set(name, { method, csize, off });
    p += 46 + nl + el + cl;
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
    const data = buf.subarray(start, start + f.csize);
    if (f.method === 0) return dec.decode(data);
    if (f.method !== 8) throw new Error("Compression non prise en charge.");
    const ds = new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")));
    return dec.decode(new Uint8Array(await ds.arrayBuffer()));
  };
}

const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
const kids = (el, tag) => [...el.getElementsByTagName(tag)];
const colIndex = (ref) => { let n = 0; for (const c of ref.replace(/\d+$/, "")) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };

// Formats de cellule qui sont des dates (Excel stocke les dates comme des nombres de jours).
const DATE_FMT_IDS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
export function excelDate(n) {
  const d = new Date(Math.round((Number(n) - 25569) * 86400000));
  return isNaN(d) ? "" : d.toISOString().slice(0, 10);
}

async function readXlsx(buf) {
  const get = await unzip(buf);
  const shared = [];
  const ss = await get("xl/sharedStrings.xml");
  if (ss) for (const si of kids(xml(ss), "si")) shared.push(kids(si, "t").map((t) => t.textContent).join(""));
  // Styles : quelles cellules sont des dates
  const dateStyles = new Set();
  const st = await get("xl/styles.xml");
  if (st) {
    const doc = xml(st);
    const custom = new Map(kids(doc, "numFmt").map((f) => [+f.getAttribute("numFmtId"), f.getAttribute("formatCode") || ""]));
    const xfs = doc.getElementsByTagName("cellXfs")[0];
    if (xfs) kids(xfs, "xf").forEach((xf, i) => {
      const id = +xf.getAttribute("numFmtId");
      const code = custom.get(id) || "";
      if (DATE_FMT_IDS.has(id) || (/[dy]/i.test(code.replace(/\[[^\]]*\]|"[^"]*"/g, "")) && !/^[#0.,% ]+$/.test(code))) dateStyles.add(i);
    });
  }
  const wb = xml(await get("xl/workbook.xml"));
  const rels = xml((await get("xl/_rels/workbook.xml.rels")) || "<r/>");
  const target = new Map(kids(rels, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target")]));
  const out = [];
  for (const sh of kids(wb, "sheet")) {
    const rid = sh.getAttribute("r:id") || sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    let path = target.get(rid) || "";
    path = path.startsWith("/") ? path.slice(1) : "xl/" + path.replace(/^\.\//, "");
    const text = await get(path);
    if (!text) continue;
    const rows = [];
    for (const r of kids(xml(text), "row")) {
      const row = [];
      for (const c of kids(r, "c")) {
        const t = c.getAttribute("t"), s = +(c.getAttribute("s") || 0);
        const v = c.getElementsByTagName("v")[0];
        let val = "";
        if (t === "s") val = shared[+(v && v.textContent)] || "";
        else if (t === "inlineStr") val = kids(c, "t").map((x) => x.textContent).join("");
        else if (t === "b") val = v && v.textContent === "1" ? "VRAI" : "FAUX";
        else if (v) { val = v.textContent; if (t !== "str" && t !== "e" && dateStyles.has(s) && val !== "" && !isNaN(val)) val = excelDate(val); else if (t !== "str" && t !== "e" && val !== "" && !isNaN(val)) val = Number(val); }
        row[colIndex(c.getAttribute("r") || "A")] = val;
      }
      rows.push(Array.from(row, (x) => (x == null ? "" : x)));
    }
    out.push({ name: sh.getAttribute("name") || "Feuille", rows });
  }
  return out;
}

// CSV : séparateur « ; », « , » ou tabulation, détecté sur la première ligne.
export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/)[0] || "";
  const sep = [";", "\t", ","].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.replace(/^'(?=[=+\-@])/, "")));
}

export async function readSheets(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x50 && buf[1] === 0x4b) return readXlsx(buf);
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw new Error("Ancien format Excel (.xls) : dans Excel, faites « Enregistrer sous » → Classeur Excel (.xlsx), puis réessayez.");
  return [{ name: file.name.replace(/\.[^.]+$/, ""), rows: parseCSV(new TextDecoder().decode(buf)) }];
}

// --- Écriture d'un petit classeur .xlsx (modèle à remplir) : texte seulement, sans compression ---
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const [name, text] of files) {
    const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true);
    parts.push(new Uint8Array(h.buffer), nb, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nb);
    off += 30 + nb.length + data.length;
  }
  const size = central.reduce((s, x) => s + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
const xesc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const colName = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
// sheets : [{ name, rows: [[texte…]…], widths?: [n…] }] — la 1re ligne est en gras.
export function writeXlsx(sheets) {
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${ns}><sheets>${sheets.map((s, i) => `<sheet name="${xesc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE8F4"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`],
  ];
  sheets.forEach((s, si) => {
    const cols = s.widths ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => `<c r="${colName(ci)}${ri + 1}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${xesc(v)}</t></is></c>`).join("")}</row>`).join("");
    files.push([`xl/worksheets/sheet${si + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${ns}>${cols}<sheetData>${rows}</sheetData></worksheet>`]);
  });
  return zip(files);
}
