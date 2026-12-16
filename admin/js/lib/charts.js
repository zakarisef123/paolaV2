// Graphiques SVG légers : colonnes et courbes, dessinés à la largeur réelle de l'écran,
// avec infobulles (souris, toucher, clavier) et vue tableau pour l'accessibilité.
import { html, esc } from "../ui.js";

const specs = new Map();
let seq = 0;
const nf = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

// Graduations « rondes » : 1, 2, 2.5, 5 × 10^n.
function niceStep(x) {
  if (x <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x) return m * p;
  return 10 * p;
}
function scale(min, max, n = 4) {
  if (max <= min) max = min + 1;
  const step = niceStep((max - min) / n);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const list = [];
  for (let t = lo; t <= hi + step / 2; t += step) list.push(Math.round(t * 100) / 100);
  return { lo, hi, list };
}
const compact = (n) => (Math.abs(n) >= 10000 ? nf.format(n / 1000) + "k" : nf.format(n));

// Colonne : coin arrondi (4 px) côté donnée, carré sur la ligne de base.
function colPath(x, y, w, h, r = 4) {
  r = Math.max(0, Math.min(r, w / 2, h));
  const b = y + h;
  return `M${x},${b}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${b}Z`;
}

/**
 * chart({ type: "columns" | "line", title, labels, series: [{ name, color, values }],
 *         height, fmt(v), tick(v), yMin, yMax, refs: [{ v, label }] })
 * Renvoie un emplacement ; le dessin est fait par mountCharts(root) après l'affichage.
 */
export function chart(spec) {
  const id = "ch" + ++seq;
  specs.set(id, spec);
  if (specs.size > 60) specs.delete(specs.keys().next().value);
  const multi = spec.series.length > 1;
  const fmt = spec.fmt || ((v) => nf.format(v));
  return html`<figure class="chart-fig">
    <div class="chart-box" data-chart="${id}" style="height:${spec.height || 220}px" role="img" aria-label="${spec.title || ""}"></div>
    ${multi ? html`<figcaption class="legend">${spec.series.map((s) => html`<span><i style="--c:${s.color}"></i>${s.name}</span>`)}</figcaption>` : ""}
    <details class="tview"><summary>Voir les données</summary>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th></th>${spec.series.map((s) => html`<th class="num">${s.name}</th>`)}</tr></thead>
      <tbody>${spec.labels.map((l, i) => html`<tr><td>${spec.longLabels ? spec.longLabels[i] : l}</td>${spec.series.map((s) => html`<td class="num">${s.values[i] == null ? "–" : fmt(s.values[i])}</td>`)}</tr>`)}</tbody></table></div>
    </details>
  </figure>`;
}

let ro = null;
export function mountCharts(root) {
  const boxes = root.querySelectorAll("[data-chart]");
  if (!boxes.length) return;
  ensureTip();
  if (!ro && typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const box = e.target;
        if (!box.isConnected) { ro.unobserve(box); continue; }
        const w = Math.round(e.contentRect.width);
        if (w && w !== +box.dataset.w) draw(box);
      }
    });
  }
  for (const box of boxes) { draw(box); if (ro) ro.observe(box); }
}

function draw(box) {
  const spec = specs.get(box.dataset.chart);
  const W = Math.round(box.clientWidth);
  if (!spec || !W) return;
  box.dataset.w = W;
  const H = spec.height || 220;
  box.innerHTML = spec.type === "line" ? line(spec, W, H) : columns(spec, W, H);
}

function frame(spec, W, H, lo, hi, list) {
  const tick = spec.tick || compact;
  const padL = Math.max(30, ...list.map((t) => String(tick(t)).length * 6.6 + 10)), padR = 12, padT = 14, padB = 26;
  const ph = H - padT - padB, pw = W - padL - padR;
  const y = (v) => padT + ph - ((v - lo) / (hi - lo)) * ph;
  let g = "";
  for (const t of list) g += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text x="${padL - 7}" y="${(y(t) + 3.5).toFixed(1)}" text-anchor="end">${esc(tick(t))}</text>`;
  return { padL, padR, padT, padB, ph, pw, y, g };
}

// Libellés de l'axe horizontal : on en saute si la place manque.
function xLabels(labels, x0, band, H) {
  const every = Math.max(1, Math.ceil(labels.reduce((m, l) => Math.max(m, String(l).length), 0) * 6.4 / band));
  let g = "";
  labels.forEach((l, i) => { if (i % every === 0) g += `<text x="${(x0 + band * i + band / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`; });
  return g;
}

function refLines(spec, f, W) {
  let g = "";
  for (const r of spec.refs || []) {
    const yy = f.y(r.v).toFixed(1);
    g += `<line class="ref" x1="${f.padL}" x2="${W - f.padR}" y1="${yy}" y2="${yy}"/><text class="ref-t" x="${W - f.padR - 2}" y="${(+yy - 4).toFixed(1)}" text-anchor="end">${esc(r.label)}</text>`;
  }
  return g;
}

function tipText(spec, i) {
  const fmt = spec.fmt || ((v) => nf.format(v));
  const head = spec.longLabels ? spec.longLabels[i] : spec.labels[i];
  return [head, ...spec.series.map((s) => `${spec.series.length > 1 || s.name ? s.name + " : " : ""}${s.values[i] == null ? "–" : fmt(s.values[i])}`)].join("\n");
}

function columns(spec, W, H) {
  const vals = spec.series.flatMap((s) => s.values.map((v) => v || 0));
  const { lo, hi, list } = scale(Math.min(0, ...vals), Math.max(spec.yMax || 0, ...vals, 1));
  const f = frame(spec, W, H, lo, hi, list);
  const n = spec.labels.length, k = spec.series.length, gap = 2;
  const band = f.pw / Math.max(1, n);
  const bw = Math.max(3, Math.min(24, (band * 0.72 - gap * (k - 1)) / k));
  const gw = bw * k + gap * (k - 1);
  let g = f.g;
  const base = f.y(0);
  spec.labels.forEach((_, i) => {
    const x0 = f.padL + band * i + (band - gw) / 2;
    spec.series.forEach((s, j) => {
      const v = s.values[i] || 0;
      if (v > 0) { const yv = f.y(v); g += `<path d="${colPath(x0 + j * (bw + gap), yv, bw, base - yv)}" fill="${s.color}"/>`; }
    });
  });
  g += `<line class="axis" x1="${f.padL}" x2="${W - f.padR}" y1="${base.toFixed(1)}" y2="${base.toFixed(1)}"/>`;
  g += refLines(spec, f, W);
  g += xLabels(spec.labels, f.padL, band, H);
  spec.labels.forEach((_, i) => { g += `<rect class="hit" x="${(f.padL + band * i).toFixed(1)}" y="${f.padT}" width="${band.toFixed(1)}" height="${f.ph}" tabindex="0" data-tip="${esc(tipText(spec, i))}"/>`; });
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${g}</svg>`;
}

function line(spec, W, H) {
  const vals = spec.series.flatMap((s) => s.values.filter((v) => v != null));
  const { lo, hi, list } = scale(spec.yMin != null ? Math.min(spec.yMin, ...vals) : Math.min(...vals), spec.yMax != null ? Math.max(spec.yMax, ...vals) : Math.max(...vals));
  const f = frame(spec, W, H, lo, hi, list);
  const n = spec.labels.length;
  const band = f.pw / Math.max(1, n);
  const x = (i) => f.padL + band * i + band / 2;
  let g = f.g + refLines(spec, f, W);
  g += `<line class="xh" x1="0" x2="0" y1="${f.padT}" y2="${f.padT + f.ph}" visibility="hidden"/>`;
  for (const s of spec.series) {
    let d = "", pen = false;
    s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${f.y(v).toFixed(1)}`; pen = true; });
    g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    s.values.forEach((v, i) => { if (v != null && n <= 40) g += `<circle cx="${x(i).toFixed(1)}" cy="${f.y(v).toFixed(1)}" r="4" fill="${s.color}" stroke="#fff" stroke-width="2"/>`; });
    // Valeur de fin, seulement pour une série seule.
    const last = s.values.map((v, i) => [v, i]).filter(([v]) => v != null).pop();
    if (last && spec.series.length === 1 && spec.endLabel !== false) {
      const fmt = spec.fmt || ((v) => nf.format(v));
      const tx = Math.min(x(last[1]) + 7, W - 4);
      g += `<text class="end-t" x="${tx.toFixed(1)}" y="${(f.y(last[0]) - 8).toFixed(1)}" text-anchor="${tx > W - 40 ? "end" : "start"}">${esc(fmt(last[0]))}</text>`;
    }
  }
  g += xLabels(spec.labels, f.padL, band, H);
  spec.labels.forEach((_, i) => { g += `<rect class="hit" x="${(f.padL + band * i).toFixed(1)}" y="${f.padT}" width="${band.toFixed(1)}" height="${f.ph}" tabindex="0" data-x="${x(i).toFixed(1)}" data-tip="${esc(tipText(spec, i))}"/>`; });
  return `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${g}</svg>`;
}

// ---------- Infobulle partagée ----------
let tip = null;
function ensureTip() {
  if (tip) return;
  tip = document.createElement("div");
  tip.className = "ctip";
  tip.hidden = true;
  document.body.appendChild(tip);
  const show = (el, cx, cy) => {
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let left = cx + 14, top = cy - r.height - 10;
    if (left + r.width > innerWidth - 8) left = cx - r.width - 14;
    if (top < 8) top = cy + 16;
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = top + "px";
    const svg = el.closest("svg");
    const xh = svg && svg.querySelector(".xh");
    if (xh && el.dataset.x) { xh.setAttribute("x1", el.dataset.x); xh.setAttribute("x2", el.dataset.x); xh.setAttribute("visibility", "visible"); }
  };
  const hide = (el) => {
    tip.hidden = true;
    const svg = el && el.closest && el.closest("svg");
    const xh = svg && svg.querySelector(".xh");
    if (xh) xh.setAttribute("visibility", "hidden");
  };
  const onPointer = (e) => {
    const el = e.target.closest && e.target.closest(".chart [data-tip]");
    if (el) show(el, e.clientX, e.clientY); else if (!tip.hidden) hide(document.querySelector(".chart .xh[visibility=visible]"));
  };
  document.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("pointerdown", onPointer, { passive: true });
  document.addEventListener("focusin", (e) => {
    const el = e.target.closest && e.target.closest(".chart [data-tip]");
    if (!el) return;
    const r = el.getBoundingClientRect();
    show(el, r.left + r.width / 2, r.top + 20);
  });
  document.addEventListener("focusout", (e) => { if (e.target.closest && e.target.closest(".chart [data-tip]")) hide(e.target); });
  document.addEventListener("scroll", () => { if (!tip.hidden) hide(document.querySelector(".chart .xh[visibility=visible]")); }, { passive: true, capture: true });
}
