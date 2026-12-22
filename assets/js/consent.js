/* Cookies : bandeau de consentement, sur toutes les pages (COOKIE_BANNER dans build.py).
   - Cartes Google Maps : affichées d'office seulement avec l'accord (sinon au clic sur « Afficher la carte »).
     Le choix est publié dans window.hmConsent et par l'événement « hm:consent » (lus par main.js).
   - Balises Google (GOOGLE_TAGS → <html data-gtag>) avec le mode Consentement v2 de Google :
     par défaut tout est refusé (consent default « denied ») : aucun cookie avant un choix.
     Mode de base (par défaut) : les balises Google ne sont chargées qu'après un accord.
     Mode avancé (data-consent="advanced") : chargées tout de suite, sans cookie tant que l'accord manque.
     data-gtag-skip : page où les balises ne sont jamais chargées (le choix y reste le même).
   - « Tout refuser » aussi simple que « Tout accepter » (même bouton, même place), choix par finalité,
     rien de coché d'avance ; choix gardé 6 mois, modifiable à tout moment (« Gérer les cookies » en bas
     de page) ; au retrait de l'accord, les cookies Google déposés sur ce domaine sont effacés.
   - Annonces personnalisées (remarketing) refusées d'office sur ce site de santé, sauf data-remarketing="1".
   RGPD et directive ePrivacy (UE), nLPD et art. 45c LTC (Suisse), règles de Google (EEE, Royaume-Uni, Suisse). */
(function () {
  var root = document.documentElement;
  var ids = (root.getAttribute("data-gtag") || "").split(",").filter(function (x) { return /^(G|AW|GTM)-[A-Z0-9]+$/.test(x); });
  var tags = ids.length > 0 && !root.hasAttribute("data-gtag-skip"); // balises Google chargées sur cette page
  var en = /^en/i.test(root.lang);
  var advanced = root.getAttribute("data-consent") === "advanced";
  var remarketing = root.getAttribute("data-remarketing") === "1";
  var hasA = ids.some(function (x) { return /^(G|GTM)-/.test(x); });   // mesure d'audience
  var hasM = ids.some(function (x) { return /^(AW|GTM)-/.test(x); });  // publicité
  // Le choix est redemandé si les finalités proposées changent.
  var VER = "1x" + (hasA ? "a" : "") + (hasM ? "m" : "") + (remarketing ? "r" : "");
  var KEY = "hm-consent", MAX = 182 * 864e5; // 6 mois

  var gtag = null;
  if (tags) {
    window.dataLayer = window.dataLayer || [];
    gtag = window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    gtag("consent", "default", {
      ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied",
      functionality_storage: "denied", personalization_storage: "denied", security_storage: "granted", wait_for_update: 500
    });
    gtag("set", "ads_data_redaction", true);
  }

  function read() {
    try {
      var c = JSON.parse(localStorage.getItem(KEY) || "null");
      if (c && c.v === VER && Date.now() - c.t < MAX && c.t <= Date.now() + 864e5) return c;
    } catch (e) { /* stockage indisponible : on redemande */ }
    return null;
  }
  function states(c) {
    var a = c.a ? "granted" : "denied", m = c.m ? "granted" : "denied";
    return { analytics_storage: a, ad_storage: m, ad_user_data: m, ad_personalization: c.m && remarketing ? "granted" : "denied" };
  }
  var loaded = false;
  function script(src) {
    var s = document.createElement("script");
    s.async = true; s.src = src;
    document.head.appendChild(s);
  }
  function load() {
    if (loaded || !tags) return;
    loaded = true;
    var direct = ids.filter(function (x) { return !/^GTM-/.test(x); });
    if (direct.length) {
      script("https://www.googletagmanager.com/gtag/js?id=" + direct[0]);
      gtag("js", new Date());
      direct.forEach(function (id) {
        gtag("config", id, /^G-/.test(id) && !remarketing ? { allow_google_signals: false, allow_ad_personalization_signals: false } : /^AW-/.test(id) && root.hasAttribute("data-gads-ec") ? { allow_enhanced_conversions: true } : {});
      });
    }
    ids.filter(function (x) { return /^GTM-/.test(x); }).forEach(function (id) {
      window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      script("https://www.googletagmanager.com/gtm.js?id=" + id);
    });
  }
  // Retrait de l'accord : cookies Google effacés (sur ce domaine et ses domaines parents).
  function clean(c) {
    var host = location.hostname.split("."), doms = [""];
    for (var i = 0; i < host.length - 1; i++) doms.push("; domain=." + host.slice(i).join("."));
    document.cookie.split(";").forEach(function (kv) {
      var n = kv.split("=")[0].trim();
      if ((!c.a && /^_(ga|gid|gat)(_|$)/.test(n)) || (!c.m && /^_(gcl|gac)_/.test(n))) {
        doms.forEach(function (d) { document.cookie = n + "=; Max-Age=0; path=/" + d; });
      }
    });
  }
  // Choix publié pour les autres scripts du site (main.js : cartes Google Maps).
  function publish(c) {
    window.hmConsent = c;
    var ev;
    try { ev = new CustomEvent("hm:consent", { detail: c }); }
    catch (e) { ev = document.createEvent("CustomEvent"); ev.initCustomEvent("hm:consent", false, false, c); }
    document.dispatchEvent(ev);
  }

  var saved = read();
  window.hmConsent = saved; // null : pas encore de choix
  if (saved && tags) gtag("consent", "update", states(saved));
  if (advanced || (saved && (saved.a || saved.m))) load();
  if (saved) publish(saved);

  // ---------- Textes ----------
  var meas = hasA && hasM ? (en ? "measure visits and the effectiveness of its ads" : "mesurer sa fréquentation et l’efficacité de ses annonces")
    : hasA ? (en ? "measure visits" : "mesurer sa fréquentation")
    : hasM ? (en ? "measure the effectiveness of its ads" : "mesurer l’efficacité de ses annonces") : "";
  var purposes = (en ? "display Google Maps" : "afficher les cartes Google Maps") +
    (meas ? (hasA && hasM ? ", " : en ? " and " : " et ") + meas : "");
  var T = en ? {
    title: "Cookies",
    text: "With your consent, this website uses Google services, which may store cookies, to " + purposes +
      ". No optional cookies are stored until you have made your choice, which you can change at any time (“Cookie settings”, at the bottom of the page).",
    more: "Learn more", legal: "/en/legal-notice-and-privacy/",
    refuse: "Reject all", custom: "Customise", accept: "Accept all", save: "Save my choices", close: "Close",
    dTitle: "Your cookie choices", dIntro: "Choose which cookies you accept. Your choice is kept for 6 months on this device and you can change it at any time.",
    nTitle: "Strictly necessary", nOn: "Always active",
    nText: "Remember your cookie choice on your device for 6 months (no tracking). On the Book an appointment page, the OneDoc booking calendar is shown so that you can book online; OneDoc applies its own privacy policy.",
    xTitle: "Google Maps",
    xText: "Show the maps of the Pully and Fribourg practices straight away. Google then receives browsing data (including your IP address) and may store cookies on its own domains. Without your consent, a map is only shown if you click “Show the map”.",
    aTitle: "Analytics", aText: "Google Analytics: visit statistics (pages viewed, where visits come from), to improve the website. _ga cookies, kept for up to 2 years.",
    mTitle: "Advertising", mText: "Google Ads: measures the enquiries made after clicking on a Google ad" + (remarketing ? ", and shows ads tailored to your interests" : "") + ". _gcl_au cookie (3 months) and cookies on Google’s domains.",
    done: "Your cookie choices have been saved."
  } : {
    title: "Cookies",
    text: "Avec votre accord, ce site utilise des services de Google, qui peuvent déposer des cookies, pour " + purposes +
      ". Aucun cookie facultatif n’est déposé tant que vous n’avez pas fait votre choix, que vous pouvez modifier à tout moment («&nbsp;Gérer les cookies&nbsp;», en bas de page).",
    more: "En savoir plus", legal: "/mentions-legales/",
    refuse: "Tout refuser", custom: "Personnaliser", accept: "Tout accepter", save: "Enregistrer mes choix", close: "Fermer",
    dTitle: "Vos choix de cookies", dIntro: "Choisissez les cookies que vous acceptez. Votre choix est gardé 6&nbsp;mois sur cet appareil et vous pouvez le modifier à tout moment.",
    nTitle: "Strictement nécessaires", nOn: "Toujours actifs",
    nText: "Mémorisent votre choix concernant les cookies sur votre appareil, pendant 6&nbsp;mois (aucun suivi). Sur la page Prendre rendez-vous, l’agenda de réservation OneDoc s’affiche pour vous permettre de réserver en ligne&nbsp;; OneDoc applique sa propre politique de confidentialité.",
    xTitle: "Cartes Google Maps",
    xText: "Affichent directement les cartes des cabinets de Pully et de Fribourg. Google reçoit alors des données de navigation (dont votre adresse IP) et peut déposer des cookies sur ses propres domaines. Sans votre accord, une carte ne s’affiche que si vous cliquez sur «&nbsp;Afficher la carte&nbsp;».",
    aTitle: "Mesure d’audience", aText: "Google Analytics&nbsp;: statistiques de visite (pages consultées, provenance des visites), pour améliorer le site. Cookies _ga, gardés jusqu’à 2&nbsp;ans.",
    mTitle: "Publicité", mText: "Google Ads&nbsp;: mesure des demandes faites après un clic sur une annonce Google" + (remarketing ? ", et annonces adaptées à vos centres d’intérêt" : "") + ". Cookie _gcl_au (3&nbsp;mois) et cookies sur les domaines de Google.",
    done: "Vos choix de cookies sont enregistrés."
  };

  // ---------- Bandeau et fenêtre de choix ----------
  var banner = null, dlg = null, live = null;
  // Lien vers la section Cookies des mentions légales : celui du pied de page (bonne langue, bonne adresse).
  function legal() {
    var a = document.querySelector('.footer-bottom a[href*="mentions-legales"], .footer-bottom a[href*="legal-notice"]');
    return (a ? a.getAttribute("href").split("#")[0] : T.legal) + "#cookies";
  }
  function btn(act, label, cls) { return '<button type="button" class="ck-btn' + (cls ? " " + cls : "") + '" data-ck="' + act + '">' + label + "</button>"; }
  function cat(k, title, text, fixed) {
    return '<div class="ck-cat"><label class="ck-row"><span class="ck-name">' + title + (fixed ? ' <span class="ck-on">' + T.nOn + "</span>" : "") + "</span>" +
      '<input type="checkbox" role="switch"' + (fixed ? " checked disabled" : ' data-cat="' + k + '"') + ' aria-describedby="ck-d-' + k + '"><span class="ck-sw" aria-hidden="true"></span></label>' +
      '<p class="ck-desc" id="ck-d-' + k + '">' + text + "</p></div>";
  }
  function say(t) {
    if (!live) {
      live = document.createElement("p");
      live.className = "ck-live"; live.setAttribute("role", "status");
      document.body.appendChild(live);
    }
    live.textContent = "";
    setTimeout(function () { live.textContent = t; }, 60);
  }
  function save(x, a, m) {
    var c = { v: VER, t: Date.now(), x: x ? 1 : 0, a: a && hasA ? 1 : 0, m: m && hasM ? 1 : 0 };
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) { /* choix gardé pour cette page seulement */ }
    saved = c;
    if (tags) {
      gtag("consent", "update", states(c));
      window.dataLayer.push({ event: "hm_consent", consent_analytics: c.a ? "granted" : "denied", consent_ads: c.m ? "granted" : "denied" });
    }
    if (c.a || c.m) load();
    if (!c.a || !c.m) clean(c);
    publish(c);
    if (banner) { banner.parentNode.removeChild(banner); banner = null; }
    if (dlg && dlg.open) dlg.close();
    say(T.done);
  }
  function openDialog() {
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.className = "ck-dlg";
      dlg.setAttribute("aria-labelledby", "ck-dt");
      dlg.setAttribute("data-nosnippet", "");
      dlg.innerHTML = '<button type="button" class="ck-x" data-ck="close" aria-label="' + T.close + '"><span aria-hidden="true">×</span></button>' +
        '<h2 class="ck-dt" id="ck-dt">' + T.dTitle + '</h2><p class="ck-di">' + T.dIntro + "</p>" +
        cat("n", T.nTitle, T.nText, true) + cat("x", T.xTitle, T.xText) +
        (hasA ? cat("a", T.aTitle, T.aText) : "") + (hasM ? cat("m", T.mTitle, T.mText) : "") +
        '<p class="ck-more"><a href="' + legal() + '">' + T.more + "</a></p>" +
        '<div class="ck-btns">' + btn("refuse", T.refuse) + btn("save", T.save, "ck-alt") + btn("accept", T.accept) + "</div>";
      document.body.appendChild(dlg);
      dlg.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("[data-ck]");
        if (!b) return;
        var act = b.getAttribute("data-ck");
        if (act === "close") dlg.close();
        else if (act === "accept") save(1, 1, 1);
        else if (act === "refuse") save(0, 0, 0);
        else if (act === "save") save(sw("x"), sw("a"), sw("m"));
      });
    }
    // Interrupteurs : choix actuel, rien d'activé sans accord.
    [["x", saved && saved.x], ["a", saved && saved.a], ["m", saved && saved.m]].forEach(function (p) {
      var i = dlg.querySelector('[data-cat="' + p[0] + '"]');
      if (i) i.checked = !!p[1];
    });
    if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
  }
  function sw(k) { var i = dlg.querySelector('[data-cat="' + k + '"]'); return i && i.checked ? 1 : 0; }
  function showBanner() {
    banner = document.createElement("div");
    banner.className = "ck-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", T.title);
    banner.setAttribute("data-nosnippet", "");
    banner.innerHTML = '<div class="ck-in"><p class="ck-txt"><strong class="ck-t">' + T.title + "</strong> " + T.text + ' <a href="' + legal() + '">' + T.more + "</a></p>" +
      '<div class="ck-btns">' + btn("custom", T.custom, "ck-alt") + btn("refuse", T.refuse) + btn("accept", T.accept) + "</div></div>";
    banner.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-ck]");
      if (!b) return;
      var act = b.getAttribute("data-ck");
      if (act === "accept") save(1, 1, 1);
      else if (act === "refuse") save(0, 0, 0);
      else openDialog();
    });
    document.body.insertBefore(banner, document.body.firstChild);
  }
  function init() {
    if (!saved) showBanner();
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-consent-open]");
      if (b) { e.preventDefault(); openDialog(); }
    });
  }
  if (document.body) init(); else document.addEventListener("DOMContentLoaded", init);
})();
