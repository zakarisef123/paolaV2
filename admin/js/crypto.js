// Chiffrement de bout en bout (WebCrypto).
// - Le mot de passe est étiré par PBKDF2-SHA256 (600 000 itérations) en 512 bits :
//   256 bits servent de clé d'emballage (jamais envoyée), 256 bits de jeton de
//   connexion (le serveur n'en garde que l'empreinte).
// - Les données sont chiffrées en AES-GCM 256 avec des clés aléatoires
//   (gestion, médical, privé) elles-mêmes emballées par la clé du mot de passe.

const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();
const td = new TextDecoder();

export const ITER = 600000;
export const ITER_RECOVERY = 200000;

export function b64e(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64d(str) {
  const s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export async function derive(secret, saltB64, iter) {
  const base = await subtle.importKey("raw", te.encode(String(secret).normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64d(saltB64), iterations: iter }, base, 512));
  const kek = await subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]);
  const token = b64e(bits.slice(32));
  bits.fill(0);
  return { kek, token };
}

export async function newCreds(secret, iter = ITER) {
  const salt = b64e(randomBytes(16));
  const d = await derive(secret, salt, iter);
  return { salt, iter, kek: d.kek, token: d.token };
}

export async function wrap(kek, raw, slot) {
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: te.encode("slot:" + slot) }, kek, raw);
  return { iv: b64e(iv), ct: b64e(ct) };
}

export async function unwrap(kek, w, slot) {
  const raw = await subtle.decrypt({ name: "AES-GCM", iv: b64d(w.iv), additionalData: te.encode("slot:" + slot) }, kek, b64d(w.ct));
  return new Uint8Array(raw);
}

export const importDataKey = (raw) => subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

export async function sealJSON(key, obj, aad) {
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: te.encode(aad) }, key, te.encode(JSON.stringify(obj)));
  return { iv: b64e(iv), ct: b64e(ct) };
}

export async function openJSON(key, box, aad) {
  const pt = await subtle.decrypt({ name: "AES-GCM", iv: b64d(box.iv), additionalData: te.encode(aad) }, key, b64d(box.ct));
  return JSON.parse(td.decode(pt));
}

export async function sealBytes(key, bytes, aad) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv, additionalData: te.encode(aad) }, key, bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv, 0);
  out.set(ct, 12);
  return out;
}

export async function openBytes(key, data, aad) {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  const pt = await subtle.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12), additionalData: te.encode(aad) }, key, u8.subarray(12));
  return new Uint8Array(pt);
}

// Codes lisibles (sans caractères ambigus : pas de 0/O, 1/I/L, U).
const ALPH = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export function humanCode(groups = 6, size = 5) {
  const out = [];
  while (out.length < groups * size) {
    for (const b of randomBytes(64)) {
      if (b < 240 && out.length < groups * size) out.push(ALPH[b % 30]);
    }
  }
  const parts = [];
  for (let i = 0; i < groups; i++) parts.push(out.slice(i * size, i * size + size).join(""));
  return parts.join("-");
}
export const normCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export async function sha256hex(str) {
  const h = await subtle.digest("SHA-256", te.encode(str));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
