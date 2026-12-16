// Appels au serveur de l'espace admin.
let auth = null;

export const setAuth = (a) => { auth = a; };
export const getAuth = () => auth;

export class ApiError extends Error {
  constructor(status, code, detail) {
    super(code || "error");
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

// Une erreur réseau (hors ligne, serveur injoignable) a status 0, code « network » ;
// un serveur qui ne répond pas à temps : status 0, code « timeout » (rien ne reste bloqué).
export async function call(path, body, opts = {}) {
  const method = opts.method || "POST";
  const headers = {};
  if (method === "POST") headers["content-type"] = "application/json";
  if (auth && !opts.noAuth) headers.authorization = `HM ${auth.user}:${auth.token}`;
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const ms = opts.timeout || (/^file/.test(path) ? 120000 : 30000);
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : 0;
  const fail = () => new ApiError(0, ctrl && ctrl.signal.aborted ? "timeout" : "network");
  try {
    let res;
    try {
      res = await fetch("/api/admin/" + path, {
        method, headers, cache: "no-store", credentials: "omit", signal: ctrl ? ctrl.signal : undefined,
        body: method === "POST" ? JSON.stringify(body || {}) : undefined,
      });
    } catch (e) {
      throw fail();
    }
    if (opts.binary && res.ok) {
      try { return new Uint8Array(await res.arrayBuffer()); } catch { throw fail(); }
    }
    let data = {};
    try { data = await res.json(); } catch { if (ctrl && ctrl.signal.aborted) throw fail(); data = {}; }
    if (!res.ok) throw new ApiError(res.status, data.error || "http_" + res.status, data.detail);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  status: () => call("status", null, { method: "GET", noAuth: true }),
  setup: (b) => call("setup", b, { noAuth: true }),
  prelogin: (user) => call("prelogin", { user }, { noAuth: true }),
  login: () => call("login", {}),
  password: (b) => call("password", b),
  recover: (b) => call("recover", b),
  usersSave: (b) => call("users/save", b),
  usersDisable: (id, disabled) => call("users/disable", { id, disabled }),
  usersDelete: (id) => call("users/delete", { id }),
  usersList: () => call("users/list", {}),
  recoverySave: (b) => call("recovery/save", b),
  audit: () => call("audit", {}),
  push: (records) => call("push", { records }),
  changes: (since) => call("changes", { since }),
  index: () => call("index", {}),
  fetch: (ids) => call("fetch", { ids }),
  filePut: (id, data) => call("file/put", { id, data }),
  fileGet: (id) => call("file?id=" + encodeURIComponent(id), null, { method: "GET", binary: true }),
  fileDelete: (id) => call("file/delete", { id }),
  relay: (req) => call("relay", req),
};

export function errorText(e) {
  if (!(e instanceof ApiError)) return (e && e.message) || "Erreur inattendue.";
  switch (e.code) {
    case "network": return "Connexion au serveur impossible. Vérifiez la connexion internet.";
    case "timeout": return "Le serveur met trop de temps à répondre. Réessayez dans un instant.";
    case "unauthorized": return "Identifiant ou mot de passe incorrect.";
    case "locked": return `Trop d'essais. Réessayez dans ${e.detail || 15} minutes.`;
    case "bad_setup_code": return "Code d'installation incorrect.";
    case "already_initialized": return "L'espace admin est déjà installé.";
    case "not_initialized": return "L'espace admin n'est pas encore installé.";
    case "forbidden": return "Action réservée à la praticienne.";
    case "bad_user_id": return "Identifiant invalide (lettres minuscules, chiffres, - ou _).";
    case "too_large": return "Fichier trop volumineux (4 Mo au maximum).";
    case "relay_failed": return "Le calendrier n'a pas répondu à temps.";
    case "https_only": return "L'adresse doit commencer par https://";
    case "host_refused": return "Adresse refusée.";
    case "busy": return "Serveur occupé, réessayez.";
    default: return `Erreur du serveur (${e.code || e.status}).`;
  }
}
