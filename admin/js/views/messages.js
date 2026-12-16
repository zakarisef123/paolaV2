// Messages types (WhatsApp, SMS, e-mail) et fenêtre d'envoi.
import { html, icon, toast, formModal, confirmBox, chf, sel, emptyState, copyText } from "../ui.js";
import { app } from "../state.js";
import {
  getSettings, DEFAULT_TEMPLATES, fillTemplate, apptContext, fullName, contactPhone, contactEmail, waLink, smsLink, mailLink,
  invTotals, fmtPhone,
} from "../model.js";
import { fmtDate } from "../dates.js";
import { patientPicker, bindPatientPicker } from "../components.js";

const VARS = [
  ["{prenom}", "prénom du patient (ou du parent)"], ["{jour}", "« demain », « le jeudi 18 décembre »…"], ["{date}", "date complète du rendez-vous"],
  ["{heure}", "heure du rendez-vous"], ["{lieu}", "nom du lieu"], ["{adresse}", "adresse du lieu"],
  ["{numero}", "n° de facture"], ["{montant}", "montant de la facture"], ["{datefacture}", "date de la facture"], ["{solde}", "solde à payer"],
];

// Destinataire : le patient, sinon son représentant légal (enfant).
function recipient(p) {
  if (!p) return { prenom: "", tel: "", email: "" };
  const own = p.tel || p.email;
  const r = p.representant || {};
  const prenom = own || !r.nom ? p.prenom || "" : String(r.nom).trim().split(/\s+/)[0];
  return { prenom, tel: contactPhone(p), email: contactEmail(p), parent: !own && !!r.nom ? r.nom : "" };
}

function contextFor(st, { patient, appt, invoice }) {
  const ctx = apptContext(st, appt, patient);
  ctx.prenom = recipient(patient).prenom;
  if (invoice) {
    const t = invTotals(invoice);
    Object.assign(ctx, { numero: invoice.numero || "", montant: chf(t.total), datefacture: invoice.date ? fmtDate(invoice.date) : "", solde: chf(t.solde) });
  }
  return ctx;
}

// ---------------------------------------------------------------- Envoi
export function openComposer({ patient = null, appt = null, invoice = null, template = "", note = "" } = {}) {
  const st = getSettings(app.vault);
  const tpls = st.modeles;
  let p = patient;
  let tpl = tpls.find((x) => x.id === template) || null;
  const fill = (t) => {
    const ctx = contextFor(st, { patient: p, appt, invoice });
    return { sujet: fillTemplate(t ? t.sujet : "", ctx), texte: fillTemplate(t ? t.texte : "", ctx).replace(/\n{3,}/g, "\n\n") };
  };
  const first = fill(tpl);
  return formModal({
    title: "Envoyer un message",
    submit: "Copier le texte",
    body: html`
      ${note ? html`<div class="note" style="margin-bottom:12px">${icon("info")}<span>${note}</span></div>` : ""}
      ${patient ? html`<input type="hidden" name="patientId" value="${patient.id}">` : patientPicker("", { required: false, label: "Destinataire" })}
      <p class="small muted" data-to>${toLine(p)}</p>
      <label class="f">Modèle<select name="tpl" data-tpl><option value="">Message libre</option>${tpls.map((t) => html`<option value="${t.id}"${sel(tpl ? tpl.id : "", t.id)}>${t.nom}</option>`)}</select></label>
      <label class="f">Objet (e-mail)<input name="sujet" value="${first.sujet}"></label>
      <label class="f">Message<textarea name="texte" rows="8" required>${first.texte}</textarea></label>
      <div class="send-row">
        <button type="button" class="btn soft" data-send="wa">${icon("wa")} WhatsApp</button>
        <button type="button" class="btn soft" data-send="sms">${icon("sms")} SMS</button>
        <button type="button" class="btn soft" data-send="mail">${icon("mail")} E-mail</button>
      </div>
      <p class="hint" style="margin-top:8px">Le message s'ouvre dans l'application choisie : vérifiez-le puis envoyez-le depuis celle-ci.</p>`,
    onOpen: (d, close) => {
      const form = d.querySelector("form");
      const refresh = () => {
        const f = fill(tpl);
        form.elements.sujet.value = f.sujet;
        form.elements.texte.value = f.texte;
        d.querySelector("[data-to]").textContent = toLine(p);
        updateButtons();
      };
      const updateButtons = () => {
        const r = recipient(p);
        d.querySelector('[data-send="wa"]').disabled = !r.tel;
        d.querySelector('[data-send="sms"]').disabled = !r.tel;
      };
      updateButtons();
      bindPatientPicker(d, { onPick: (x) => { p = x; refresh(); } });
      d.querySelector("[data-tpl]").addEventListener("change", (e) => { tpl = tpls.find((x) => x.id === e.target.value) || null; refresh(); });
      d.querySelectorAll("[data-send]").forEach((b) => b.addEventListener("click", () => {
        const r = recipient(p);
        const text = form.elements.texte.value.trim();
        if (!text) return toast("Le message est vide.", "err");
        const how = b.dataset.send;
        let url;
        if (how === "wa") url = waLink(r.tel, text);
        if (how === "sms") url = smsLink(r.tel, text);
        if (how === "mail") url = mailLink(r.email, form.elements.sujet.value.trim(), text);
        if (how === "wa") window.open(url, "_blank", "noopener"); else location.href = url;
        markSent(appt, tpl, how).catch(() => {});
        close("sent");
      }));
    },
    onSubmit: async (data) => {
      await copyText(data.texte);
      markSent(appt, tpl, "copie").catch(() => {});
      return true;
    },
  });
}

const CANAL = { wa: "WhatsApp", sms: "SMS", mail: "e-mail", copie: "copié" };
// Un rappel envoyé à la main est noté sur le rendez-vous.
async function markSent(appt, tpl, how) {
  if (!appt || !tpl || tpl.id !== "rappel") return;
  const a = app.vault.get(appt.id);
  if (a) await app.vault.put({ ...a, rappel: { date: new Date().toISOString(), canal: CANAL[how] } });
}

function toLine(p) {
  if (!p) return "Choisissez le destinataire, ou écrivez un message libre.";
  const r = recipient(p);
  const bits = [r.tel && fmtPhone(r.tel), r.email].filter(Boolean);
  return `À ${r.parent ? `${r.parent} (pour ${fullName(p)})` : fullName(p)}${bits.length ? " · " + bits.join(" · ") : " · aucun téléphone ni e-mail dans la fiche"}`;
}

// ---------------------------------------------------------------- Modèles
function editTemplate(t) {
  const st = getSettings(app.vault);
  const isDefault = t && DEFAULT_TEMPLATES.some((x) => x.id === t.id);
  return formModal({
    title: t ? "Modifier le modèle" : "Nouveau modèle",
    wide: true,
    body: html`
      <label class="f">Nom du modèle<input name="nom" required value="${t ? t.nom : ""}"></label>
      <label class="f">Objet (pour les e-mails)<input name="sujet" value="${t ? t.sujet : ""}"></label>
      <label class="f">Texte<textarea name="texte" rows="8" required>${t ? t.texte : ""}</textarea></label>
      <details class="vars"><summary>Champs remplis automatiquement</summary>
        <dl class="kv small">${VARS.map(([k, d]) => html`<dt><code>${k}</code></dt><dd>${d}</dd>`)}</dl>
      </details>`,
    extra: t ? (isDefault
      ? html`<button class="btn ghost" value="reset">Texte d'origine</button>`
      : html`<button class="btn ghost t-err" value="del">${icon("trash")}<span class="hide-m">Supprimer</span></button>`) : "",
    onSubmit: async (d, form, close, val) => {
      let list = st.modeles.slice();
      if (val === "del") {
        if (!(await confirmBox(`Supprimer le modèle « ${t.nom} » ?`, { danger: true, ok: "Supprimer" }))) return false;
        list = list.filter((x) => x.id !== t.id);
      } else if (val === "reset") {
        const o = DEFAULT_TEMPLATES.find((x) => x.id === t.id);
        list = list.map((x) => (x.id === t.id ? { ...o } : x));
      } else if (t) {
        list = list.map((x) => (x.id === t.id ? { ...x, nom: d.nom, sujet: d.sujet, texte: d.texte } : x));
      } else {
        list.push({ id: "m-" + Date.now().toString(36), nom: d.nom, sujet: d.sujet, texte: d.texte });
      }
      const cur = app.vault.get("settings") || { t: "settings", id: "settings" };
      await app.vault.put({ ...cur, modeles: list });
      toast(val === "del" ? "Modèle supprimé" : val === "reset" ? "Texte d'origine rétabli" : "Modèle enregistré");
      return true;
    },
  });
}

export default {
  title: "Messages types",
  deps: ["settings"],
  render() {
    const st = getSettings(app.vault);
    return html`
      <div class="toolbar">
        <p class="muted small grow" style="margin:0">Textes prêts à envoyer par WhatsApp, SMS ou e-mail depuis une fiche patient, un rendez-vous ou une facture.</p>
        <button class="btn" data-act="write">${icon("msg")} Écrire un message</button>
        <button class="btn primary" data-act="new">${icon("plus")} Nouveau modèle</button>
      </div>
      <div class="grid g2">
        ${st.modeles.length ? st.modeles.map((t) => html`<div class="card tpl">
          <header><h2>${t.nom}</h2><button class="btn xs" data-act="edit" data-id="${t.id}">${icon("edit")} Modifier</button><button class="btn xs soft" data-act="write" data-id="${t.id}">${icon("msg")} Utiliser</button></header>
          ${t.sujet ? html`<p class="small muted" style="margin-bottom:6px">Objet : ${t.sujet}</p>` : ""}
          <p class="pre tpl-text">${t.texte}</p>
        </div>`) : html`<div class="card">${emptyState("Aucun modèle.")}</div>`}
      </div>`;
  },
  actions: {
    new: () => editTemplate(null),
    write: (el) => openComposer({ template: el.dataset.id || "" }),
    edit: (el) => editTemplate(getSettings(app.vault).modeles.find((x) => x.id === el.dataset.id)),
  },
};

