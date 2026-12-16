// Petits outils d'interface : gabarits HTML sûrs, icônes, fenêtres, messages, formats.

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ESC[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s == null ? "" : s));
const val = (v) => (v == null || v === false ? "" : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join("") : esc(v));
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += val(vals[i]) + strings[i + 1];
  return new Raw(out);
}
export const attr = (cond, name, value = "") => (cond ? raw(` ${name}${value !== "" ? `="${esc(value)}"` : ""}`) : "");
export const sel = (a, b) => (String(a) === String(b) ? raw(" selected") : "");
export const chk = (c) => (c ? raw(" checked") : "");

// ---------- Icônes (traits simples, 24×24) ----------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.8a3.3 3.3 0 0 1 0 6.4M18.5 14.8c1.7.7 2.8 2.4 3 5.2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.2 4-6.5 8-6.5s7.2 2.3 8 6.5"/>',
  invoice: '<path d="M6 2.5h9l4 4V21a.5.5 0 0 1-.8.4L16 20l-2 1.5-2-1.5-2 1.5L8 20l-2.2 1.4A.5.5 0 0 1 5 21V3.5a1 1 0 0 1 1-1z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  chart: '<path d="M3 21h18"/><rect x="5" y="11" width="3" height="7"/><rect x="10.5" y="6" width="3" height="12"/><rect x="16" y="13" width="3" height="5"/>',
  tasks: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m7.5 12.5 3 3 6-7"/>',
  msg: '<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.5-4.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3.5V8h4.5M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20.5V16h-4.5"/>',
  cloudoff: '<path d="M3 3l18 18"/><path d="M8.5 7.6A6 6 0 0 1 17.8 10H18a4 4 0 0 1 2.8 6.9M16.5 18H7a5 5 0 0 1-1.6-9.7"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  phone: '<path d="M5 3.5h3l1.5 4.5-2 1.3a12 12 0 0 0 7.2 7.2l1.3-2 4.5 1.5v3a2 2 0 0 1-2 2A17.5 17.5 0 0 1 3 5.5a2 2 0 0 1 2-2z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6 8.5 7 8.5-7"/>',
  wa: '<path d="M4 20.5l1.2-4A8.5 8.5 0 1 1 8.6 19.6z"/><path d="M9.2 8.4c.3-.6.6-.6.9-.6h.6c.2 0 .4.1.5.4l.8 1.9c.1.2 0 .5-.1.6l-.5.6c-.1.2-.2.4 0 .6.7 1.2 1.6 2 2.8 2.6.2.1.4.1.6-.1l.6-.7c.2-.2.4-.2.6-.1l1.8.9c.2.1.4.3.3.5-.1.9-.8 1.7-1.7 1.8-2.4.3-6.4-2.6-7-5.4-.2-1.1-.2-2.2.8-3z"/>',
  sms: '<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1z"/><path d="M8 10h.01M12 10h.01M16 10h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  file: '<path d="M6 2.5h8l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4a1.5 1.5 0 0 1 1-1.5z"/><path d="M14 2.5V8h5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="3.5" y="9" width="17" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 13a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1l1-13M9 7V4h6v3"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  leaf: '<path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15"/><path d="M5 19 13 11"/>',
  heart: '<path d="M12 20s-7.5-4.6-9-9.5C2 6.8 4.6 4 7.6 4c2 0 3.4 1.1 4.4 2.6C13 5.1 14.4 4 16.4 4c3 0 5.6 2.8 4.6 6.5-1.5 4.9-9 9.5-9 9.5z"/>',
  alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5h.01"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v9A1.5 1.5 0 0 0 5 15.5h3.5"/>',
  money: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>',
  share: '<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M5 12v7.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V12"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  key: '<circle cx="8" cy="15" r="4.5"/><path d="m11.2 11.8 8.8-8.8M16.5 6.5l2.5 2.5M14 9l2 2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
};
export const icon = (name, cls = "") => raw(`<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[name] || P.info}</svg>`);

// ---------- Formats suisses ----------
const nf2 = new Intl.NumberFormat("de-CH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
// Arrondi commercial symétrique (0.5 → 1, -0.5 → -1), sans « -0 ».
const half = (x) => Math.sign(x) * Math.round(Math.abs(x)) + 0;
export const round2 = (n) => { const x = Number(n) || 0; return Math.sign(x) * Math.round(Math.abs(x) * 100 + Number.EPSILON * 100) / 100 + 0; };
export const money = (n) => nf2.format(round2(n));
export const chf = (n) => "CHF " + money(n);
export const chf0 = (n) => "CHF " + nf0.format(half(Number(n) || 0));
export const num = (n) => nf0.format(Number(n) || 0);
export const pct = (n) => (Number.isFinite(n) ? Math.round(n) + " %" : "–");

// ---------- Fenêtres ----------
let modalStack = [];
export function modal({ title, body, wide = false, actions, onOpen, cls = "" }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "modal" + (wide ? " wide" : "") + (cls ? " " + cls : "");
    d.innerHTML = String(html`
      <form method="dialog" class="m-box" novalidate>
        <header class="m-head"><h2>${title}</h2><button type="button" class="ib m-x" data-close aria-label="Fermer">${icon("x")}</button></header>
        <div class="m-body">${body}</div>
        ${actions ? html`<footer class="m-foot">${actions}</footer>` : ""}
      </form>`);
    document.body.appendChild(d);
    modalStack.push(d);
    let result;
    const close = (v) => { result = v; d.close(); };
    d.addEventListener("close", () => {
      modalStack = modalStack.filter((x) => x !== d);
      d.remove();
      resolve(result);
    });
    d.addEventListener("cancel", (e) => { if (d.dataset.busy) e.preventDefault(); });
    d.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) { e.preventDefault(); close(undefined); }
    });
    const form = d.querySelector("form");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const btn = e.submitter;
      const v = btn && btn.value;
      if (d._onSubmit) {
        Promise.resolve(d._onSubmit(v, form, close)).catch((err) => toast(err.message || String(err), "err"));
      } else close(v);
    });
    d.showModal();
    const first = d.querySelector("[autofocus], .m-body input:not([type=hidden]):not([type=checkbox]), .m-body select, .m-body textarea");
    if (first && !matchMedia("(pointer: coarse)").matches) first.focus();
    if (onOpen) onOpen(d, close);
  });
}

// Fenêtre de formulaire : onSubmit(data, form, close) renvoie true pour fermer.
export function formModal({ title, body, submit = "Enregistrer", danger, extra = "", wide, onSubmit, onOpen }) {
  return modal({
    title, body, wide,
    actions: html`${extra}<span class="grow"></span><button type="button" class="btn ghost" data-close>Annuler</button><button class="btn ${danger ? "danger" : "primary"}" value="ok">${submit}</button>`,
    onOpen: (d, close) => {
      d._onSubmit = async (v, form) => {
        if (v !== "ok" && v !== undefined && v !== "") {
          const r = await onSubmit(readForm(form), form, close, v);
          if (r) close(r);
          return;
        }
        if (!form.reportValidity()) return;
        const btn = form.querySelector('button[value="ok"]');
        btn.disabled = true;
        d.dataset.busy = "1";
        try {
          const r = await onSubmit(readForm(form), form, close, v);
          if (r) close(r);
        } finally {
          btn.disabled = false;
          delete d.dataset.busy;
        }
      };
      if (onOpen) onOpen(d, close);
    },
  });
}

export function confirmBox(text, { title = "Confirmer", ok = "Confirmer", danger = false } = {}) {
  return modal({
    title, body: html`<p class="lead">${text}</p>`,
    actions: html`<span class="grow"></span><button type="button" class="btn ghost" data-close>Annuler</button><button class="btn ${danger ? "danger" : "primary"}" value="ok" autofocus>${ok}</button>`,
  }).then((v) => v === "ok");
}

export function closeAllModals() { for (const d of [...modalStack]) d.close(); }

// Lit un formulaire : data-type="number" | "bool" | "json".
export function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled || el.matches(":disabled")) continue;
    const t = el.dataset.type;
    if (el.type === "checkbox") {
      if (t === "list") { (out[el.name] = out[el.name] || []); if (el.checked) out[el.name].push(el.value); }
      else out[el.name] = el.checked;
      continue;
    }
    if (el.type === "radio") { if (el.checked) out[el.name] = el.value; continue; }
    if (el.tagName === "SELECT" && el.multiple) { out[el.name] = [...el.selectedOptions].map((o) => o.value); continue; }
    let v = el.value;
    if (t === "number") v = v === "" ? null : Number(String(v).replace(",", ".").replace(/[’' ]/g, ""));
    else if (typeof v === "string") v = v.trim();
    out[el.name] = v;
  }
  return out;
}

// ---------- Messages ----------
export function toast(text, kind = "ok", ms = 3200) {
  let box = document.getElementById("toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; box.setAttribute("role", "status"); document.body.appendChild(box); }
  const t = document.createElement("div");
  t.className = "toast " + kind;
  t.textContent = text;
  box.appendChild(t);
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 300); }, ms);
}

export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Ouvre un PDF (ou une image) : nouvel onglet sur ordinateur, feuille de partage
// (aperçu, impression, enregistrement) sur téléphone. « src » peut être une promesse :
// la fenêtre est ouverte tout de suite, pendant le clic, pour ne pas être bloquée.
export async function openBlob(src, name) {
  const mobile = matchMedia("(pointer: coarse)").matches && !!navigator.canShare;
  const w = mobile ? null : window.open("", "_blank");
  let blob;
  try { blob = await src; } catch (e) { if (w) w.close(); throw e; }
  if (mobile) return shareFile(blob, name);
  if (!w) { downloadBlob(blob, name); return "downloaded"; }
  const url = URL.createObjectURL(blob);
  w.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 300000);
  return "opened";
}

// Partage (iPhone / Android / Mac : Mail, WhatsApp…) avec repli sur le téléchargement.
// Renvoie "shared", "cancelled" ou "downloaded".
export async function shareFile(blob, name, text) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name, text }); return "shared"; }
    catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
  }
  downloadBlob(blob, name);
  return "downloaded";
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Copié"); }
  catch { toast("Copie impossible", "err"); }
}

export const initials = (name) => String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");

export function emptyState(text, action = "") {
  return html`<div class="empty"><p>${text}</p>${action}</div>`;
}
