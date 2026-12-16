// État partagé de la session (rempli par app.js).
export const app = {
  vault: null,     // coffre de données déchiffrées
  user: null,      // { id, name, role }
  users: [],       // équipe
  raw: null,       // clés de données brutes (pour emballer : mot de passe, invitations)
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  go(hash) { if (location.hash !== hash) location.hash = hash; else window.dispatchEvent(new HashChangeEvent("hashchange")); },
  isOwner() { return !!this.user && this.user.role === "owner"; },
  canMed() { return !!this.vault && this.vault.canMed(); },
  refresh: () => {},
  prefsId() { return `u.${this.user.id}.prefs`; },
  prefs() { return (this.vault && this.vault.get(this.prefsId())) || { t: "prefs", id: this.prefsId() }; },
};
