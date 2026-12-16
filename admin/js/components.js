// Éléments réutilisables : choix d'un patient, puces, envoi de messages.
import { html, icon, esc } from "./ui.js";
import { app } from "./state.js";
import { fullName, searchText, norm, sortName, uni, STATUTS, INV_STATUTS } from "./model.js";
import { ageText } from "./dates.js";

export const uniChip = (k) => { const u = uni(k); return html`<span class="chip" style="--c:${u.c};--bg-c:${u.bg}">${u.court}</span>`; };
export const statutPill = (s) => { const x = STATUTS[s] || STATUTS.prevu; return html`<span class="pill" style="--c:${x.c}">${x.nom}</span>`; };
export const invPill = (s) => { const x = INV_STATUTS[s] || INV_STATUTS.brouillon; return html`<span class="pill" style="--c:${x.c}">${x.nom}</span>`; };

export function patientPicker(selectedId, { name = "patientId", required = true, label = "Patient" } = {}) {
  const p = selectedId ? app.vault.get(selectedId) : null;
  return html`<div class="f"><span>${label}</span>
    <div class="sugg" data-picker>
      <input type="hidden" name="${name}" value="${p ? p.id : ""}" ${required ? "data-required" : ""}>
      <div class="picked" ${p ? "" : "hidden"}>${icon("user")}<span class="grow" data-picked-name>${p ? fullName(p) : ""}</span><button type="button" class="ib" data-unpick aria-label="Changer">${icon("x")}</button></div>
      <input type="search" class="pick-q" placeholder="Rechercher par nom, téléphone…" autocomplete="off" ${p ? "hidden" : ""} aria-label="Rechercher un patient">
      <div class="sugg-list" hidden></div>
    </div></div>`;
}

// Branche le sélecteur ; onCreate(q) ouvre la fiche « nouveau patient » et renvoie le patient créé.
export function bindPatientPicker(root, { onPick, onCreate } = {}) {
  for (const box of root.querySelectorAll("[data-picker]")) {
    const hidden = box.querySelector("input[type=hidden]");
    const q = box.querySelector(".pick-q");
    const list = box.querySelector(".sugg-list");
    const picked = box.querySelector(".picked");
    let items = [], idx = -1;
    const pick = (p) => {
      hidden.value = p.id;
      box.querySelector("[data-picked-name]").textContent = fullName(p);
      picked.hidden = false; q.hidden = true; list.hidden = true;
      if (onPick) onPick(p);
    };
    const show = () => {
      const n = norm(q.value);
      const all = app.vault.all("patient").filter((p) => !p.archive || n);
      items = (n ? all.filter((p) => searchText(p).includes(n)) : all.sort((a, b) => (b._u || 0) - (a._u || 0))).slice(0, 8);
      if (n) items.sort((a, b) => (sortName(a) < sortName(b) ? -1 : 1));
      idx = -1;
      list.innerHTML = String(html`${items.map((p, i) => html`<button type="button" data-i="${i}">${fullName(p)} <small>${[p.naissance ? ageText(p.naissance) : "", p.tel].filter(Boolean).join(" · ")}</small></button>`)}
        ${onCreate ? html`<button type="button" data-new>${icon("plus")} Nouveau patient${q.value.trim() ? html` « ${q.value.trim()} »` : ""}</button>` : ""}`);
      list.hidden = false;
    };
    q.addEventListener("input", show);
    q.addEventListener("focus", show);
    q.addEventListener("keydown", (e) => {
      const btns = [...list.querySelectorAll("button")];
      if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(btns.length - 1, idx + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); }
      else if (e.key === "Enter") { e.preventDefault(); if (btns[idx >= 0 ? idx : 0]) btns[idx >= 0 ? idx : 0].click(); return; }
      else if (e.key === "Escape") { list.hidden = true; return; }
      else return;
      btns.forEach((b, i) => b.classList.toggle("on", i === idx));
    });
    list.addEventListener("mousedown", (e) => e.preventDefault());
    list.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.new != null) {
        list.hidden = true;
        const words = q.value.trim().split(/\s+/).filter(Boolean);
        const p = await onCreate({ prenom: words[0] || "", nom: words.slice(1).join(" ") });
        if (p) pick(p);
        return;
      }
      pick(items[+b.dataset.i]);
    });
    q.addEventListener("blur", () => setTimeout(() => { list.hidden = true; }, 150));
    box.querySelector("[data-unpick]").addEventListener("click", () => {
      hidden.value = ""; picked.hidden = true; q.hidden = false; q.value = ""; q.focus();
      if (onPick) onPick(null);
    });
  }
}

export function requirePicked(form) {
  const h = form.querySelector("[data-picker] input[type=hidden][data-required]");
  if (h && !h.value) { const q = form.querySelector(".pick-q"); if (q) { q.focus(); q.setCustomValidity("Choisissez un patient"); q.reportValidity(); setTimeout(() => q.setCustomValidity(""), 1500); } return false; }
  return true;
}

export const avatar = (p) => html`<span class="av">${esc((p.prenom || "?")[0] || "?").toUpperCase()}${esc((p.nom || "")[0] || "").toUpperCase()}</span>`;
