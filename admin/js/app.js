// Démarrage, connexion, verrouillage, navigation.
import * as C from "./crypto.js";
import { api, setAuth, errorText, ApiError } from "./api.js";
import { Vault, getAccount, listAccounts, saveAccount, wipeDevice } from "./db.js";
import { html, raw, icon, toast, modal, formModal, closeAllModals, initials, esc, confirmBox, debounce } from "./ui.js";
import { app } from "./state.js";
import { VIEWS, NAV, quickAdd, globalSearch } from "./views/index.js";
import { reconcile } from "./calsync.js";
import { scheduleNotify, resetNotify } from "./notify.js";
import { mountCharts } from "./lib/charts.js";

const $ = (s, r = document) => r.querySelector(s);
const root = $("#app");
let timers = [];
let lastActive = Date.now();
let hiddenAt = 0;
let renderPending = false;

const ROLE = { owner: "Praticienne", full: "Accès complet", gestion: "Gestion (sans dossiers médicaux)" };

// ---------------------------------------------------------------- Démarrage
async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" }).catch(() => {});
  window.addEventListener("online", () => { app.online = true; if (app.vault) app.vault.sync(); renderSync(); });
  window.addEventListener("offline", () => { app.online = false; renderSync(); });
  let status = null;
  try { status = await api.status(); } catch { status = null; }
  if (status && !status.initialized) return renderSetup();
  const accs = await listAccounts().catch(() => []);
  accs.sort((a, b) => (b.lastLogin || 0) - (a.lastLogin || 0));
  renderLogin({ user: accs[0] && accs[0].id, offline: !status });
}

function authShell(inner) {
  root.className = "auth-wrap";
  root.innerHTML = String(html`
    <div class="auth">
      <div class="auth-brand">
        <img src="/assets/img/favicon-192.png" alt="" width="44" height="44">
        <div><strong>HOMEOMED</strong><span>Espace admin</span></div>
      </div>
      ${inner}
      <p class="auth-fine">${icon("lock")} Données chiffrées de bout en bout sur vos appareils. Le serveur ne peut pas les lire.</p>
    </div>`);
}

function fieldErr(form, text) {
  const p = $(".form-err", form);
  p.textContent = text || "";
  p.hidden = !text;
}

async function unwrapAll(kek, slots) {
  const rawKeys = {}, keys = {};
  for (const n of ["main", "med", "user"]) {
    if (!slots[n]) continue;
    rawKeys[n] = await C.unwrap(kek, slots[n], n);
    keys[n] = await C.importDataKey(rawKeys[n]);
  }
  return { rawKeys, keys };
}

// ---------------------------------------------------------------- Installation
function renderSetup() {
  authShell(html`
    <form class="auth-card" id="setup" autocomplete="on" novalidate>
      <h1>Installation de l'espace admin</h1>
      <p class="muted">Cette étape ne se fait qu'une seule fois. Elle crée le compte de la praticienne.</p>
      <label class="f">Code d'installation<input name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"></label>
      <label class="f">Nom complet<input name="name" required value="Paola Orlando" autocomplete="name"></label>
      <label class="f">Identifiant de connexion<input name="user" required value="paola" autocomplete="username" autocapitalize="none" spellcheck="false" pattern="[a-z0-9][a-z0-9_\\-]{1,31}"></label>
      <label class="f">Mot de passe<input name="pw" type="password" required minlength="10" autocomplete="new-password"></label>
      <label class="f">Confirmer le mot de passe<input name="pw2" type="password" required minlength="10" autocomplete="new-password"></label>
      <p class="hint">Au moins 10 caractères. Une phrase facile à retenir est idéale (ex. : trois mots et un chiffre).</p>
      <p class="form-err" hidden></p>
      <button class="btn primary block">Continuer</button>
    </form>`);
  const form = $("#setup");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    const user = String(d.user || "").toLowerCase().trim();
    if (!d.code || !d.name || !user) return fieldErr(form, "Tous les champs sont obligatoires.");
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(user)) return fieldErr(form, "Identifiant : lettres minuscules, chiffres, - ou _ (2 caractères minimum).");
    if (String(d.pw).length < 10) return fieldErr(form, "Le mot de passe doit contenir au moins 10 caractères.");
    if (d.pw !== d.pw2) return fieldErr(form, "Les deux mots de passe ne sont pas identiques.");
    fieldErr(form, "");
    renderRecoveryStep({ code: d.code, name: String(d.name).trim(), user, pw: d.pw });
  });
}

function renderRecoveryStep(info) {
  const recoveryKey = C.humanCode(6, 5);
  authShell(html`
    <div class="auth-card">
      <h1>Votre clé de secours</h1>
      <p>Si vous oubliez votre mot de passe, cette clé est <b>le seul moyen</b> de retrouver l'accès aux données. Notez-la sur papier et rangez-la en lieu sûr.</p>
      <div class="reckey" id="reckey">${recoveryKey}</div>
      <div class="row gap">
        <button type="button" class="btn ghost" id="copy">${icon("copy")} Copier</button>
        <button type="button" class="btn ghost" id="print">${icon("print")} Imprimer</button>
      </div>
      <label class="check"><input type="checkbox" id="ok"> J'ai noté ma clé de secours en lieu sûr.</label>
      <p class="form-err" hidden></p>
      <button class="btn primary block" id="finish" disabled>Terminer l'installation</button>
      <button type="button" class="link" id="back">Retour</button>
    </div>`);
  const card = $(".auth-card");
  $("#copy").onclick = () => navigator.clipboard.writeText(recoveryKey).then(() => toast("Clé copiée"), () => toast("Copie impossible", "err"));
  $("#print").onclick = () => printRecovery(recoveryKey, info.name);
  $("#ok").onchange = (e) => { $("#finish").disabled = !e.target.checked; };
  $("#back").onclick = () => renderSetup();
  $("#finish").onclick = async () => {
    const btn = $("#finish");
    btn.disabled = true;
    btn.textContent = "Installation…";
    try {
      const rawKeys = { main: C.randomBytes(32), med: C.randomBytes(32), user: C.randomBytes(32) };
      const own = await C.newCreds(info.pw);
      const rec = await C.newCreds(C.normCode(recoveryKey), C.ITER_RECOVERY);
      const slots = {}, rslots = {};
      for (const n of ["main", "med", "user"]) { slots[n] = await C.wrap(own.kek, rawKeys[n], n); rslots[n] = await C.wrap(rec.kek, rawKeys[n], n); }
      await api.setup({
        code: info.code, user: { id: info.user, name: info.name },
        salt: own.salt, iter: own.iter, token: own.token, slots,
        recovery: { salt: rec.salt, iter: rec.iter, token: rec.token, slots: rslots },
      });
      toast("Espace admin installé");
      await loginWith(info.user, info.pw);
    } catch (e) {
      btn.disabled = false;
      btn.textContent = "Terminer l'installation";
      fieldErr(card, errorText(e));
      if (e instanceof ApiError && e.code === "bad_setup_code") setTimeout(() => renderSetup(), 2500);
    }
  };
}

function printRecovery(key, name) {
  const w = window.open("", "_blank", "noopener=no,width=600,height=500");
  if (!w) return toast("Autorisez les fenêtres pour imprimer", "err");
  w.document.write(`<!doctype html><meta charset="utf-8"><title>Clé de secours</title>
    <body style="font-family:Arial,sans-serif;padding:40px;color:#114774">
    <h2>HOMEOMED – Espace admin</h2><p>Clé de secours de ${esc(name)} – créée le ${new Date().toLocaleDateString("fr-CH")}</p>
    <p style="font:700 22px/1.6 monospace;letter-spacing:2px;border:2px solid #114774;padding:16px;text-align:center">${esc(key)}</p>
    <p>Elle permet de choisir un nouveau mot de passe en cas d'oubli. À conserver en lieu sûr, hors de l'ordinateur.</p></body>`);
  w.document.close();
  w.focus();
  w.print();
}

// ---------------------------------------------------------------- Connexion
function renderLogin({ user = "", msg = "", offline = false, locked = false } = {}) {
  authShell(html`
    <form class="auth-card" id="login" method="post" action="#" autocomplete="on" novalidate>
      <h1>${locked ? "Session verrouillée" : "Connexion"}</h1>
      ${msg ? html`<p class="note">${msg}</p>` : ""}
      ${offline ? html`<p class="note">${icon("cloudoff")} Hors ligne : connexion possible sur un appareil déjà utilisé.</p>` : ""}
      <label class="f">Identifiant<input name="username" id="username" required value="${user}" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
      <label class="f">Mot de passe<input name="password" id="password" type="password" required autocomplete="current-password"></label>
      <p class="form-err" hidden></p>
      <button class="btn primary block" id="go">Se connecter</button>
      <div class="row between">
        <button type="button" class="link" id="forgot">Mot de passe oublié ?</button>
        ${locked ? html`<button type="button" class="link" id="switch">Changer d'utilisateur</button>` : ""}
      </div>
    </form>`);
  const form = $("#login");
  (user ? $("#password") : $("#username")).focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const u = $("#username").value.trim().toLowerCase(), p = $("#password").value;
    if (!u || !p) return fieldErr(form, "Indiquez votre identifiant et votre mot de passe.");
    const btn = $("#go");
    btn.disabled = true;
    btn.textContent = "Vérification…";
    fieldErr(form, "");
    try {
      await loginWith(u, p);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Se connecter";
      fieldErr(form, err instanceof ApiError ? errorText(err) : err.message);
      $("#password").select();
    }
  });
  $("#forgot").onclick = () => forgotFlow();
  const sw = $("#switch");
  if (sw) sw.onclick = () => renderLogin({});
}

async function loginWith(userId, password) {
  const acc = await getAccount(userId).catch(() => null);
  let pre = null;
  try { pre = await api.prelogin(userId); } catch (e) { if (!(e instanceof ApiError && e.status === 0)) throw e; }
  let res;
  if (pre) {
    const { kek, token } = await C.derive(password, pre.salt, pre.iter);
    setAuth({ user: userId, token });
    let r;
    try { r = await api.login(); } catch (e) { setAuth(null); throw e; }
    const { rawKeys, keys } = await unwrapAll(kek, r.slots);
    await saveAccount({ id: userId, name: r.user.name, role: r.user.role, salt: r.salt || pre.salt, iter: r.iter || pre.iter, slots: r.slots, users: r.users, lastLogin: Date.now() });
    res = { user: r.user, users: r.users, rawKeys, keys };
  } else {
    if (!acc) throw new Error("Pas de connexion internet, et cet appareil n'a jamais été utilisé avec cet identifiant.");
    const { kek, token } = await C.derive(password, acc.salt, acc.iter);
    let un;
    try { un = await unwrapAll(kek, acc.slots); } catch { throw new Error("Identifiant ou mot de passe incorrect."); }
    setAuth({ user: userId, token });
    res = { user: { id: acc.id, name: acc.name, role: acc.role }, users: acc.users || [], ...un };
    toast("Mode hors ligne : les modifications seront envoyées au retour de la connexion.", "info", 5000);
  }
  if (res.user.mustChange) return renderMustChange(res, password);
  await startSession(res);
}

function renderMustChange(res, oldPw) {
  authShell(html`
    <form class="auth-card" id="mc" autocomplete="on" novalidate>
      <h1>Bienvenue ${res.user.name}</h1>
      <p>Choisissez maintenant votre mot de passe personnel. Le code reçu ne fonctionnera plus ensuite.</p>
      <input type="hidden" name="username" value="${res.user.id}" autocomplete="username">
      <label class="f">Nouveau mot de passe<input name="pw" type="password" minlength="10" required autocomplete="new-password"></label>
      <label class="f">Confirmer<input name="pw2" type="password" minlength="10" required autocomplete="new-password"></label>
      <p class="form-err" hidden></p>
      <button class="btn primary block">Enregistrer et continuer</button>
    </form>`);
  const form = $("#mc");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    if (String(d.pw).length < 10) return fieldErr(form, "Au moins 10 caractères.");
    if (d.pw !== d.pw2) return fieldErr(form, "Les deux mots de passe ne sont pas identiques.");
    if (d.pw === oldPw) return fieldErr(form, "Choisissez un mot de passe différent du code reçu.");
    try {
      await changePassword(res.user, res.rawKeys, d.pw);
      res.user.mustChange = false;
      toast("Mot de passe enregistré");
      await startSession(res);
    } catch (err) { fieldErr(form, errorText(err)); }
  });
}

export async function changePassword(user, rawKeys, newPw) {
  const cr = await C.newCreds(newPw);
  const slots = {};
  for (const n of Object.keys(rawKeys)) slots[n] = await C.wrap(cr.kek, rawKeys[n], n);
  await api.password({ salt: cr.salt, iter: cr.iter, token: cr.token, slots });
  setAuth({ user: user.id, token: cr.token });
  const acc = (await getAccount(user.id).catch(() => null)) || { id: user.id, name: user.name, role: user.role };
  await saveAccount({ ...acc, salt: cr.salt, iter: cr.iter, slots, lastLogin: Date.now() });
}

async function forgotFlow() {
  await formModal({
    title: "Mot de passe oublié",
    submit: "Réinitialiser",
    body: html`
      <p>Avec la <b>clé de secours</b> remise lors de l'installation, vous pouvez choisir un nouveau mot de passe pour le compte de la praticienne. Les données sont conservées.</p>
      <p class="muted small">Pour un autre utilisateur : demandez à la praticienne de vous renvoyer un code d'accès.</p>
      <label class="f">Clé de secours<input name="key" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX-…"></label>
      <label class="f">Nouveau mot de passe<input name="pw" type="password" minlength="10" required autocomplete="new-password"></label>
      <label class="f">Confirmer<input name="pw2" type="password" minlength="10" required autocomplete="new-password"></label>`,
    onSubmit: async (d) => {
      if (d.pw !== d.pw2) { toast("Les deux mots de passe ne sont pas identiques.", "err"); return false; }
      try {
        const pre = await api.prelogin("_recovery");
        const rd = await C.derive(C.normCode(d.key), pre.salt, pre.iter);
        setAuth({ user: "_recovery", token: rd.token });
        const r = await api.login();
        const { rawKeys } = await unwrapAll(rd.kek, r.slots);
        const cr = await C.newCreds(d.pw);
        const slots = {};
        for (const n of ["main", "med", "user"]) slots[n] = await C.wrap(cr.kek, rawKeys[n], n);
        const out = await api.recover({ salt: cr.salt, iter: cr.iter, token: cr.token, slots });
        setAuth(null);
        toast("Mot de passe réinitialisé");
        setTimeout(() => loginWith(out.user, d.pw).catch((e) => toast(errorText(e), "err")), 50);
        return true;
      } catch (e) {
        setAuth(null);
        toast(e instanceof ApiError && e.code === "unauthorized" ? "Clé de secours incorrecte." : errorText(e), "err", 5000);
        return false;
      }
    },
  });
}

// ---------------------------------------------------------------- Session
async function startSession(res) {
  app.user = res.user;
  app.users = res.users || [];
  app.raw = res.rawKeys;
  const vault = new Vault(res.user, res.keys);
  await vault.open();
  app.vault = vault;
  vault.onAuthLost = (e) => lock(e && e.status === 429 ? "Compte temporairement bloqué." : "Votre accès a changé ou a expiré. Reconnectez-vous.");
  vault.on((ev) => {
    if (ev.kind === "status") {
      renderSync();
      if (ev.status.state === "ok") { calSoon(); scheduleNotify(4000); }
    } else {
      scheduleRender(ev.types);
      const t = ev.types || new Set();
      if (["appt", "settings", "calconn", "calpriv", "patient"].some((x) => t.has(x))) calSoon();
      if (["appt", "patient", "settings"].some((x) => t.has(x))) scheduleNotify(3000);
    }
  });
  renderShell();
  window.addEventListener("hashchange", onRoute);
  onRoute();
  vault.sync();
  startTimers();
}

export function lock(msg = "") {
  const uid = app.user && app.user.id;
  for (const t of timers) clearInterval(t);
  timers = [];
  resetNotify();
  window.removeEventListener("hashchange", onRoute);
  closeAllModals();
  if (app.vault) app.vault.close();
  if (app.raw) for (const k of Object.values(app.raw)) k.fill(0);
  app.vault = null; app.raw = null; app.user = null;
  setAuth(null);
  renderLogin({ user: uid, msg, locked: true });
}

function startTimers() {
  lastActive = Date.now();
  const mark = () => { lastActive = Date.now(); };
  for (const ev of ["pointerdown", "keydown", "touchstart", "wheel"]) document.addEventListener(ev, mark, { passive: true });
  timers.push(setInterval(() => {
    if (!app.vault) return;
    const lim = lockMinutes() * 60000;
    if (Date.now() - lastActive > lim) lock("Verrouillée après une période d'inactivité.");
  }, 15000));
  timers.push(setInterval(() => { if (app.vault && !document.hidden && navigator.onLine) app.vault.sync(); }, 45000));
  timers.push(setInterval(() => { if (app.vault && navigator.onLine) scheduleNotify(0); }, 180000));
  document.addEventListener("visibilitychange", () => {
    if (!app.vault) return;
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > lockMinutes() * 60000) return lock("Verrouillée après une période d'inactivité.");
    lastActive = Date.now();
    app.vault.sync();
  });
}
const lockMinutes = () => Number(app.prefs().lockMinutes) || 10;
// Envoi au calendrier du Mac, regroupé quand plusieurs changements arrivent d'un coup.
let calTimer = 0;
function calSoon() { clearTimeout(calTimer); calTimer = setTimeout(() => { if (app.vault) reconcile(); }, 700); }

// ---------------------------------------------------------------- Coque
function renderShell() {
  root.className = "shell";
  const u = app.user;
  const nav = NAV.filter((n) => !n.owner || app.isOwner());
  root.innerHTML = String(html`
    <aside class="side">
      <a class="brand" href="#/today"><img src="/assets/img/favicon-192.png" alt="" width="34" height="34"><span><b>HOMEOMED</b><small>Espace admin</small></span></a>
      <nav class="nav" aria-label="Navigation principale">
        ${nav.map((n) => html`<a href="#/${n.id}" data-nav="${n.id}">${icon(n.icon)}<span>${n.label}</span><em class="badge" data-badge="${n.id}" hidden></em></a>`)}
      </nav>
      <div class="side-foot">
        <span class="av">${initials(u.name)}</span>
        <span class="me"><b>${u.name}</b><small>${ROLE[u.role] || ""}</small></span>
        <button class="ib" data-act="lock" title="Verrouiller" aria-label="Verrouiller">${icon("lock")}</button>
      </div>
    </aside>
    <div class="body">
      <header class="top">
        <h1 id="top-title">HOMEOMED</h1>
        <div class="gsearch">
          ${icon("search")}
          <input type="search" id="gsearch" placeholder="Rechercher un patient, une facture…" autocomplete="off" aria-label="Rechercher">
          <div class="gres" id="gres" hidden></div>
        </div>
        <button class="sync" id="sync" data-act="sync" type="button"></button>
        <button class="btn primary add" data-act="quick-add" type="button">${icon("plus")}<span>Nouveau</span></button>
      </header>
      <main id="view" tabindex="-1"></main>
    </div>
    <nav class="tabbar" aria-label="Navigation">
      ${NAV.filter((n) => n.tab).map((n) => html`<a href="#/${n.id}" data-nav="${n.id}">${icon(n.icon)}<span>${n.short || n.label}</span></a>`)}
      <button type="button" data-act="more">${icon("menu")}<span>Plus</span></button>
    </nav>`);
  renderSync();
  bindGlobal();
}

let bound = false;
function bindGlobal() {
  if (bound) return;
  bound = true;
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || !app.vault) return;
    const name = el.dataset.act;
    const view = currentView();
    const fn = (view && view.actions && view.actions[name]) || GLOBAL[name];
    if (fn) { e.preventDefault(); Promise.resolve(fn(el, e)).catch((err) => { console.error(err); toast(errorText(err), "err"); }); }
  });
  document.addEventListener("change", (e) => {
    const el = e.target.closest("[data-change]");
    if (!el || !app.vault) return;
    const view = currentView();
    const fn = view && view.actions && view.actions[el.dataset.change];
    if (fn) Promise.resolve(fn(el, e)).catch((err) => toast(errorText(err), "err"));
  });
  const onInput = debounce((el, e) => {
    const view = currentView();
    const fn = view && view.actions && view.actions[el.dataset.input];
    if (fn) fn(el, e);
  }, 180);
  document.addEventListener("input", (e) => {
    const el = e.target.closest("[data-input]");
    if (el && app.vault) onInput(el, e);
  });
  document.addEventListener("input", (e) => {
    const f = e.target.closest && e.target.closest("#view form[data-guard]");
    if (f) f.dataset.dirty = "1";
  });
  document.addEventListener("submit", (e) => {
    const form = e.target.closest("form[data-submit]");
    if (!form || !app.vault) return;
    e.preventDefault();
    delete form.dataset.dirty;
    const view = currentView();
    const fn = view && view.actions && view.actions[form.dataset.submit];
    if (fn) Promise.resolve(fn(form, e)).catch((err) => toast(errorText(err), "err"));
  });
  // Recherche globale
  const gs = () => $("#gsearch");
  document.addEventListener("input", (e) => { if (e.target.id === "gsearch") showSearch(e.target.value); });
  document.addEventListener("keydown", (e) => {
    if (e.target.id === "gsearch") {
      if (e.key === "Escape") { e.target.value = ""; showSearch(""); }
      if (e.key === "Enter") { const a = $("#gres a"); if (a) { a.click(); } }
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && app.vault) { e.preventDefault(); const g = gs(); if (g) g.focus(); }
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".gsearch")) { const r = $("#gres"); if (r) r.hidden = true; }
    if (e.target.closest("#gres a")) { const g = gs(); if (g) g.value = ""; showSearch(""); }
  });
}

function showSearch(q) {
  const box = $("#gres");
  if (!box) return;
  if (!q || q.trim().length < 2) { box.hidden = true; box.innerHTML = ""; return; }
  box.innerHTML = String(globalSearch(q));
  box.hidden = false;
}

const GLOBAL = {
  lock: () => lock(),
  sync: async () => { if (!navigator.onLine) return toast("Hors ligne : la synchronisation reprendra automatiquement.", "info"); await app.vault.sync(); if (app.vault && app.vault.status.state === "ok") toast("Synchronisé"); },
  "quick-add": () => quickAdd(),
  more: () => moreMenu(),
  nav: (el) => app.go(el.dataset.href),
};

function moreMenu() {
  const items = NAV.filter((n) => !n.tab && (!n.owner || app.isOwner()));
  modal({
    title: "Menu",
    cls: "sheet",
    body: html`<div class="menu-list">
      ${items.map((n) => html`<a href="#/${n.id}" data-close>${icon(n.icon)}<span>${n.label}</span></a>`)}
      <button type="button" data-close id="m-lock">${icon("lock")}<span>Verrouiller</span></button>
    </div>
    <p class="muted small center">${app.user.name} · ${ROLE[app.user.role] || ""}</p>`,
    onOpen: (d) => { d.querySelector("#m-lock").addEventListener("click", () => setTimeout(() => lock(), 10)); },
  });
}

function renderSync() {
  const el = $("#sync");
  if (!el || !app.vault) return;
  const s = app.vault.status;
  let cls = "ok", label = "Synchronisé", ic = "check";
  if (!navigator.onLine || s.state === "offline") { cls = "off"; label = s.pending ? `Hors ligne · ${s.pending} en attente` : "Hors ligne"; ic = "cloudoff"; }
  else if (s.state === "syncing") { cls = "busy"; label = "Synchronisation…"; ic = "sync"; }
  else if (s.state === "error") { cls = "err"; label = "Erreur de synchro"; ic = "alert"; }
  else if (s.pending) { cls = "busy"; label = `${s.pending} en attente`; ic = "sync"; }
  el.className = "sync " + cls;
  el.title = s.last ? `Dernière synchronisation : ${new Date(s.last).toLocaleTimeString("fr-CH")}` : "";
  el.innerHTML = String(html`${icon(ic)}<span>${label}</span>`);
}

// ---------------------------------------------------------------- Navigation
function parseHash() {
  const h = location.hash.replace(/^#\/?/, "");
  const [path, q] = h.split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || "today", args: parts.slice(1), q: new URLSearchParams(q || "") };
}
let route = parseHash();
function currentView() { return VIEWS[route.name] || VIEWS.today; }

function onRoute() {
  const prev = route.name;
  route = parseHash();
  if (!VIEWS[route.name]) route.name = "today";
  const v = currentView();
  if (v.ownerOnly && !app.isOwner()) { app.go("#/today"); return; }
  closeAllModals();
  render(prev !== route.name);
  const r = $("#gres"); if (r) r.hidden = true;
}

function scheduleRender(types) {
  if (renderPending) return;
  const v = currentView();
  if (v.deps && types && ![...types].some((t) => v.deps.includes(t))) return;
  renderPending = true;
  requestAnimationFrame(() => {
    renderPending = false;
    const main = $("#view");
    if (!main) return;
    const a = document.activeElement;
    if (a && main.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== "checkbox") {
      a.addEventListener("blur", () => scheduleRender(), { once: true });
      return;
    }
    // Formulaire en cours de saisie : l'écran sera redessiné après l'enregistrement.
    if (main.querySelector("form[data-guard][data-dirty]")) return;
    render(false);
  });
}

function render(scrollTop) {
  const main = $("#view");
  if (!main || !app.vault) return;
  const v = currentView();
  const y = main.scrollTop, wy = window.scrollY;
  let out;
  try { out = v.render(route.args, route.q); }
  catch (e) { console.error(e); out = html`<div class="card"><p>Erreur d'affichage : ${e.message}</p></div>`; }
  main.innerHTML = String(out);
  if (v.mount) try { v.mount(main, route.args, route.q); } catch (e) { console.error(e); }
  try { mountCharts(main); } catch (e) { console.error(e); }
  const title = typeof v.title === "function" ? v.title(route.args) : v.title;
  $("#top-title").textContent = title || "";
  document.title = `${title} – HOMEOMED admin`;
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === (v.navId || route.name)));
  updateBadges();
  if (scrollTop) { main.scrollTop = 0; window.scrollTo(0, 0); } else { main.scrollTop = y; window.scrollTo(0, wy); }
}
app.refresh = () => render(false);

function updateBadges() {
  for (const n of NAV) {
    const b = document.querySelector(`[data-badge="${n.id}"]`);
    if (!b || !n.badge) continue;
    const c = n.badge();
    b.hidden = !c;
    b.textContent = c || "";
  }
}

// Effacer cet appareil (accessible depuis l'écran de connexion via ?wipe)
if (location.search.includes("wipe=1")) {
  confirmBox("Effacer toutes les données de l'espace admin enregistrées sur cet appareil ? (Les données restent sur le serveur.)", { danger: true, ok: "Effacer" })
    .then(async (ok) => { if (ok) { await wipeDevice(); location.replace("/admin/"); } });
}

boot();
