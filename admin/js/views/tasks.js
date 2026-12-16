// Tâches : à faire, avec échéance, priorité, patient lié et personne chargée.
import { html, icon, toast, formModal, confirmBox, sel, chk, emptyState } from "../ui.js";
import { app } from "../state.js";
import { fullName } from "../model.js";
import { today, addDays, fmtDate, relDay, weekStart } from "../dates.js";
import { patientPicker, bindPatientPicker } from "../components.js";

const T = { f: "todo", mine: false };

export function taskLi(t) {
  const d = today();
  const p = t.patientId ? app.vault.get(t.patientId) : null;
  const late = !t.fait && t.echeance && t.echeance < d;
  const who = t.assigne && t.assigne !== app.user.id ? (app.users.find((u) => u.id === t.assigne) || {}).name || t.assigne : "";
  return html`<li class="li task${t.fait ? " done" : ""}">
    <button type="button" class="tick" data-act="task-toggle" data-id="${t.id}" aria-label="${t.fait ? "Marquer à faire" : "Marquer faite"}" aria-pressed="${t.fait ? "true" : "false"}">${icon("check")}</button>
    <div class="grow click" data-act="task-open" data-id="${t.id}">
      <div class="t">${t.prio === "haute" ? html`<span class="pill" style="--c:var(--err)">Urgent</span> ` : ""}${t.titre}</div>
      <div class="s">${[t.echeance ? (late ? "En retard · " : "") + relDay(t.echeance) : "", p ? fullName(p) : "", who ? "Pour " + who : ""].filter(Boolean).join(" · ") || (t.notes ? t.notes.split("\n")[0] : "")}</div>
    </div>
    ${late ? html`<span class="dot" style="--c:var(--err)" title="En retard"></span>` : ""}
  </li>`;
}

export async function toggleTask(id) {
  const t = app.vault.get(id);
  if (!t) return;
  await app.vault.put({ ...t, fait: !t.fait, faitLe: !t.fait ? today() : "", faitPar: !t.fait ? app.user.id : "" });
  if (!t.fait && t.repete && t.echeance) {
    const n = t.repete === "semaine" ? addDays(t.echeance, 7) : t.repete === "mois" ? nextMonth(t.echeance) : addDays(t.echeance, 1);
    await app.vault.put({ t: "task", titre: t.titre, notes: t.notes, prio: t.prio, patientId: t.patientId, assigne: t.assigne, repete: t.repete, echeance: n, fait: false });
    toast("Tâche faite · prochaine le " + fmtDate(n, { short: true }));
  } else toast(t.fait ? "Tâche remise à faire" : "Tâche faite");
}
function nextMonth(d) {
  const [y, m, dd] = d.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(dd, last)).padStart(2, "0")}`;
}

export function openTaskForm(t, prefill = {}) {
  const x = t || { titre: "", echeance: "", prio: "", ...prefill };
  const users = app.users.filter((u) => !u.disabled);
  return formModal({
    title: t ? "Modifier la tâche" : "Nouvelle tâche",
    body: html`
      <label class="f">Tâche<input name="titre" required value="${x.titre || ""}" autocomplete="off" placeholder="Ex. : rappeler Mme Exemple pour le bilan"></label>
      <div class="fgrid keep2">
        <label class="f">Échéance<input type="date" name="echeance" value="${x.echeance || ""}"></label>
        <label class="f">Priorité<select name="prio"><option value="">Normale</option><option value="haute"${sel(x.prio, "haute")}>Urgente</option></select></label>
      </div>
      <div class="row" style="margin:-4px 0 12px">
        ${[["Aujourd'hui", 0], ["Demain", 1], ["Dans 1 semaine", 7], ["Dans 1 mois", 30]].map(([l, n]) => html`<button type="button" class="btn xs" data-due="${n}">${l}</button>`)}
      </div>
      ${patientPicker(x.patientId, { required: false, label: "Patient (facultatif)" })}
      <div class="fgrid keep2">
        ${users.length > 1 ? html`<label class="f">Pour<select name="assigne"><option value="">Tout le monde</option>${users.map((u) => html`<option value="${u.id}"${sel(x.assigne, u.id)}>${u.name}</option>`)}</select></label>` : ""}
        <label class="f">Répéter<select name="repete"><option value="">Non</option><option value="jour"${sel(x.repete, "jour")}>Chaque jour</option><option value="semaine"${sel(x.repete, "semaine")}>Chaque semaine</option><option value="mois"${sel(x.repete, "mois")}>Chaque mois</option></select></label>
      </div>
      <label class="f">Notes<textarea name="notes" rows="3">${x.notes || ""}</textarea></label>
      ${t ? html`<label class="check"><input type="checkbox" name="fait"${chk(t.fait)}> Faite</label>` : ""}`,
    extra: t ? html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>` : "",
    onOpen: (d) => {
      bindPatientPicker(d, {});
      d.querySelectorAll("[data-due]").forEach((b) => b.addEventListener("click", () => { d.querySelector("[name=echeance]").value = addDays(today(), +b.dataset.due); }));
    },
    onSubmit: async (data, form, close, val) => {
      if (val === "del") {
        if (!(await confirmBox("Supprimer cette tâche ?", { danger: true, ok: "Supprimer" }))) return false;
        await app.vault.remove(t.id);
        toast("Tâche supprimée");
        return true;
      }
      const rec = {
        ...(t || { t: "task", fait: false }), titre: data.titre, echeance: data.echeance, prio: data.prio, notes: data.notes,
        patientId: data.patientId || "", assigne: data.assigne || "", repete: data.repete || "",
      };
      if (t) { rec.fait = !!data.fait; if (rec.fait && !t.fait) rec.faitLe = today(); }
      await app.vault.put(rec);
      toast(t ? "Tâche modifiée" : "Tâche ajoutée");
      return true;
    },
  });
}

function groups(list) {
  const d = today(), ws = weekStart(d), we = addDays(ws, 6);
  const g = [["En retard", []], ["Aujourd'hui", []], ["Cette semaine", []], ["Plus tard", []], ["Sans échéance", []]];
  for (const t of list) {
    const e = t.echeance;
    if (!e) g[4][1].push(t);
    else if (e < d) g[0][1].push(t);
    else if (e === d) g[1][1].push(t);
    else if (e <= we) g[2][1].push(t);
    else g[3][1].push(t);
  }
  return g.filter(([, l]) => l.length);
}

export default {
  title: "Tâches",
  deps: ["task", "patient"],
  render() {
    const all = app.vault.all("task");
    let list = all.filter((t) => (T.f === "done" ? t.fait : !t.fait));
    if (T.mine) list = list.filter((t) => !t.assigne || t.assigne === app.user.id);
    list.sort((a, b) => (T.f === "done" ? ((b.faitLe || "") < (a.faitLe || "") ? -1 : 1) : ((a.prio === "haute") !== (b.prio === "haute") ? (a.prio === "haute" ? -1 : 1) : (a.echeance || "9") < (b.echeance || "9") ? -1 : 1)));
    const todo = all.filter((t) => !t.fait).length;
    return html`
      <div class="toolbar">
        <div class="seg">
          <button type="button" class="${T.f === "todo" ? "on" : ""}" data-act="f" data-f="todo">À faire (${todo})</button>
          <button type="button" class="${T.f === "done" ? "on" : ""}" data-act="f" data-f="done">Faites</button>
        </div>
        ${app.users.length > 1 ? html`<label class="check" style="margin:0"><input type="checkbox" data-change="mine"${chk(T.mine)}> Seulement les miennes</label>` : ""}
        <span class="grow"></span>
        <button class="btn primary" data-act="new">${icon("plus")} Nouvelle tâche</button>
      </div>
      <form class="card quick-task" data-submit="quick" autocomplete="off">
        <div class="row" style="flex-wrap:nowrap">${icon("plus")}<input name="q" placeholder="Ajouter rapidement une tâche pour aujourd'hui…" aria-label="Nouvelle tâche" class="grow"><button class="btn sm">Ajouter</button></div>
      </form>
      ${list.length ? (T.f === "done"
        ? html`<div class="card"><ul class="list">${list.slice(0, 200).map((t) => taskLi(t))}</ul></div>`
        : groups(list).map(([g, l]) => html`<div class="card"><header><h2>${g}</h2><span class="small muted">${l.length}</span></header><ul class="list">${l.map((t) => taskLi(t))}</ul></div>`))
      : html`<div class="card">${emptyState(T.f === "done" ? "Aucune tâche faite pour l'instant." : "Aucune tâche à faire. Bravo !")}</div>`}`;
  },
  actions: {
    f: (el) => { T.f = el.dataset.f; app.refresh(); },
    mine: (el) => { T.mine = el.checked; app.refresh(); },
    new: () => openTaskForm(null),
    "task-toggle": (el) => toggleTask(el.dataset.id),
    "task-open": (el) => openTaskForm(app.vault.get(el.dataset.id)),
    quick: async (form) => {
      const q = form.q.value.trim();
      if (!q) return;
      await app.vault.put({ t: "task", titre: q, echeance: today(), fait: false });
      form.reset();
      toast("Tâche ajoutée");
    },
  },
};
