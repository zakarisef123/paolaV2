// SMS : numéros de portable et texte compatible avec tous les téléphones (alphabet GSM).
// Utilisé par l'espace admin (aperçu, compteur) et par le serveur (envoi).

// Numéro au format international (+41…), ou "" s'il est illisible.
export function phoneE164(raw) {
  let s = String(raw || "").replace(/[\s.\-()/]/g, "");
  if (!s) return "";
  if (s.startsWith("00")) s = "+" + s.slice(2);
  else if (s.startsWith("0")) s = "+41" + s.slice(1);
  else if (!s.startsWith("+")) return "";
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : "";
}

// Portable ? (Suisse 07x, France 06/07, Italie 3xx, Allemagne 015x-017x, Liechtenstein 6/7 ;
// autres pays : on tente, l'opérateur refusera un fixe).
export function mobileE164(raw) {
  const s = phoneE164(raw);
  if (!s) return "";
  if (s.startsWith("+41")) return /^\+417[3-9]\d{7}$/.test(s) ? s : "";
  if (s.startsWith("+33")) return /^\+33[67]\d{8}$/.test(s) ? s : "";
  if (s.startsWith("+39")) return /^\+393\d{8,9}$/.test(s) ? s : "";
  if (s.startsWith("+49")) return /^\+491[5-7]\d{7,9}$/.test(s) ? s : "";
  if (s.startsWith("+423")) return /^\+423[67]\d{6}$/.test(s) ? s : "";
  return s;
}

// Alphabet GSM 03.38 : au-delà, un SMS ne contient plus que 70 caractères (et coûte plus).
const GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€";
const TR = {
  "ê": "e", "ë": "e", "â": "a", "á": "a", "ã": "a", "î": "i", "ï": "i", "í": "i", "ô": "o", "ó": "o", "õ": "o", "û": "u", "ú": "u", "ÿ": "y", "ç": "c",
  "Ê": "E", "Ë": "E", "È": "E", "À": "A", "Â": "A", "Á": "A", "Î": "I", "Ï": "I", "Ô": "O", "Û": "U", "Ù": "U", "œ": "oe", "Œ": "OE",
  "’": "'", "‘": "'", "`": "'", "“": "\"", "”": "\"", "«": "\"", "»": "\"", "–": "-", "—": "-", "…": "...", "·": "-", "•": "-",
  " ": " ", " ": " ", " ": " ", "\t": " ",
};
export function gsm(text) {
  let out = "";
  for (const ch of String(text || "")) {
    if (GSM.includes(ch) || GSM_EXT.includes(ch)) out += ch;
    else if (TR[ch] != null) out += TR[ch];
    else {
      const n = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
      if (n.length === 1 && GSM.includes(n)) out += n;
    }
  }
  return out.replace(/\r/g, "").replace(/[ ]{2,}/g, " ").replace(/ *\n */g, "\n").trim();
}

// Longueur et nombre de SMS facturés (160 caractères, ou 153 par partie au-delà).
export function smsLength(text) {
  let n = 0;
  for (const ch of String(text || "")) n += GSM_EXT.includes(ch) ? 2 : 1;
  return { chars: n, parts: n === 0 ? 0 : n <= 160 ? 1 : Math.ceil(n / 153) };
}

// Nom d'expéditeur : 11 lettres ou chiffres au plus (règle des opérateurs).
export function smsSender(raw, fallback = "HOMEOMED") {
  const s = gsm(raw).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]/g, "").replace(/\s+/g, " ").trim().slice(0, 11).trim();
  return s || fallback;
}

export const SMS_KINDS = {
  confirm: { nom: "SMS de confirmation à la prise de rendez-vous", court: "Confirmation" },
  remind: { nom: "SMS de rappel 24 h avant le rendez-vous", court: "Rappel 24 h" },
};

// Textes proposés : courts (1 SMS), sans prestation ni donnée médicale (un SMS s'affiche
// sur l'écran verrouillé).
export const DEFAULT_SMS = {
  confirm: "Bonjour {prenom}, votre rendez-vous du {date} à {heure} ({lieu}) est confirmé. {praticienne}, {telephone}",
  remind: "Bonjour {prenom}, rappel de votre rendez-vous {jour} à {heure} ({lieu}). En cas d'imprévu : {telephone}. {praticienne}",
};
