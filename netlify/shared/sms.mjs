// Envoi de SMS par ASPSMS (société suisse) – API JSON https://json.aspsms.com
// Réponse du service : { "StatusCode": "1", "StatusInfo": "OK" } quand tout va bien ;
// sinon un autre code et un texte en anglais (« Authorization failed. »…), traduit ici.
const API = "https://json.aspsms.com/";
const FR = {
  3: "Userkey ou mot de passe incorrect",
  5: "crédit SMS épuisé, rechargez le compte ASPSMS",
  8: "Userkey incorrecte",
  9: "mot de passe incorrect",
  10: "nom d'expéditeur refusé",
  20: "numéro du destinataire manquant",
  24: "service ASPSMS momentanément indisponible",
  25: "accès refusé par ASPSMS",
  30: "nom d'expéditeur non autorisé par ASPSMS",
};
const why = (http, d) => FR[+d.StatusCode] || d.StatusInfo || `erreur ${http}`;

async function post(method, body, timeout) {
  const r = await fetch(API + method, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  let d = {};
  try { d = await r.json(); } catch { d = {}; }
  return { http: r.status, d };
}

export const aspsms = {
  // to : numéro international (+41…) ; from : nom d'expéditeur (11 caractères au plus).
  async send(cred, { to, text, from }, { timeout = 10000 } = {}) {
    const { http, d } = await post("SendTextSMS", {
      UserName: cred.user, Password: cred.pass, Originator: from, Recipients: [to], MessageText: text, ForceGSM7bit: true,
    }, timeout);
    if (String(d.StatusCode) !== "1") throw new Error(`SMS refusé : ${why(http, d)}`);
    return { ok: true };
  },
  // Crédit restant sur le compte.
  async credits(cred, { timeout = 8000 } = {}) {
    const { http, d } = await post("CheckCredits", { UserName: cred.user, Password: cred.pass }, timeout);
    if (String(d.StatusCode) !== "1") throw new Error(why(http, d));
    return { credits: Number(d.Credits) || 0 };
  },
};
