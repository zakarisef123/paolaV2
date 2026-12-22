/* HOMEOMED — interactions légères, sans dépendance */
/* Suivi Google Ads / Tag Manager : événements dans le dataLayer (rien ne part chez Google sans les
   balises, chargées et réglées par consent.js selon le choix du bandeau cookies). */
(function () {
  "use strict";
  var root = document.documentElement, b = document.body || {};
  var cl = (b.className || "") + " " + location.pathname;
  var uni = /sommeil|sleep/.test(cl) ? "sommeil" : /tdah|adhd|parental|parent-coaching/.test(cl) ? "tdah" : /homeo|urgence|emergenc/.test(cl) ? "homeo" : "general";
  var conv = {};
  try { conv = JSON.parse(root.getAttribute("data-gads") || "{}"); } catch (e) { conv = {}; }
  var sent = {};
  window.hmTrack = function (name, params, once) {
    if (once && sent[name]) return;
    sent[name] = 1;
    window.dataLayer = window.dataLayer || [];
    var o = { event: name, univers: uni, page_lang: /^en/i.test(root.lang) ? "en" : "fr" };
    for (var k in params || {}) if (k !== "user_data") o[k] = params[k];
    if (params && params.user_data && root.hasAttribute("data-gads-ec")) {
      window.dataLayer.push({ user_data: params.user_data });
      if (window.gtag) window.gtag("set", "user_data", params.user_data);
    }
    window.dataLayer.push(o);
    if (window.gtag && /^AW-[0-9]+\/[\w-]+$/.test(conv[name] || "")) window.gtag("event", "conversion", { send_to: conv[name], value: o.value || 1, currency: "CHF" });
  };
  window.hmTrack("hm_page", {});
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var h = a.getAttribute("href");
    if (/^https:\/\/wa\.me\//.test(h)) window.hmTrack("hm_whatsapp_urgence", { link_url: h });
    else if (/onedoc\.ch/.test(h)) window.hmTrack("hm_rdv_onedoc", { methode: "lien" });
    else if (/(prendre-rdv|book-appointment)\/?(#.*)?$/.test(h)) window.hmTrack("hm_rdv_clic", { link_url: h });
  }, true);
  // Calendrier OneDoc intégré : un clic dedans fait passer le focus à l'iframe.
  window.addEventListener("blur", function () {
    var f = document.activeElement;
    if (f && f.tagName === "IFRAME" && /onedoc\.ch/.test(f.src)) window.hmTrack("hm_rdv_onedoc", { methode: "calendrier" }, true);
  });
})();

(function () {
  "use strict";
  var doc = document.documentElement;
  doc.classList.add("js");

  /* Header shadow on scroll */
  var header = document.querySelector(".site-header");
  var toTop = document.querySelector("[data-to-top]");
  function onScroll() {
    if (header) header.classList.toggle("scrolled", window.scrollY > 8);
    if (toTop) toTop.classList.toggle("show", window.scrollY > 600);
  }
  if (toTop) toTop.addEventListener("click", function () {
    var smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
    var skip = document.querySelector(".brand");
    if (skip) skip.focus({ preventScroll: true });
  });
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });


  /* Diaporamas des en-têtes : une photo toutes les 4,5 s sur l'accueil, 8 s ailleurs, en fondu ; immobile si l'utilisateur réduit les animations */
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var stacks = [];
    document.querySelectorAll(".phero, .ehero, .slide-stack").forEach(function (box) {
      var imgs = box.querySelectorAll(":scope > img.slide");
      if (imgs.length > 1) stacks.push({ imgs: imgs, tags: box.querySelectorAll(":scope > .slide-tag"), i: 0, box: box, paused: false,
        every: box.closest(".hhead") ? 4500 : 8000, last: Date.now() });
    });
    stacks.forEach(function (st) {
      st.box.addEventListener("mouseenter", function () { st.paused = true; });
      st.box.addEventListener("mouseleave", function () { st.paused = false; });
    });
    if (stacks.length) setInterval(function () {
      if (document.hidden) return;
      stacks.forEach(function (st) {
        if (st.paused || Date.now() - st.last < st.every) return;
        var next = st.imgs[(st.i + 1) % st.imgs.length];
        if (next.loading === "lazy") next.loading = "eager";
        if (!next.complete) return; // on attend que la photo suivante soit chargée
        st.imgs[st.i].classList.remove("is-on");
        if (st.tags[st.i]) st.tags[st.i].classList.remove("is-on");
        st.i = (st.i + 1) % st.imgs.length;
        next.classList.add("is-on");
        if (st.tags[st.i]) st.tags[st.i].classList.add("is-on");
        st.box.classList.toggle("is-bright", next.hasAttribute("data-bright")); // voile plus marqué sur les photos claires
        st.last = Date.now();
        var after = st.imgs[(st.i + 1) % st.imgs.length]; // précharge la photo suivante
        if (after.loading === "lazy") after.loading = "eager";
      });
    }, 500);
    // précharge la 2e photo après le chargement de la page
    window.addEventListener("load", function () {
      stacks.forEach(function (st) { if (st.imgs[1]) st.imgs[1].loading = "eager"; });
    });
  }

  /* Prendre RDV : lieux repliés sur mobile */
  if (window.matchMedia("(max-width: 760px)").matches) {
    document.querySelectorAll(".rdv-more[open]").forEach(function (d) { d.removeAttribute("open"); });
  }

  /* Mobile menu */
  var menuBtn = document.querySelector(".menu-btn");
  if (menuBtn) {
    menuBtn.addEventListener("click", function () {
      // Le menu mobile s'ouvre juste sous l'en-tête (la barre d'info du haut défile avec la page)
      var hd = document.querySelector(".site-header");
      if (hd) document.documentElement.style.setProperty("--nav-top", Math.max(0, hd.getBoundingClientRect().bottom) + "px");
      var open = document.body.classList.toggle("menu-open");
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
      var en = document.documentElement.lang.indexOf("en") === 0;
      menuBtn.setAttribute("aria-label", open ? (en ? "Close menu" : "Fermer le menu") : (en ? "Open menu" : "Ouvrir le menu"));
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && document.body.classList.contains("menu-open")) {
        document.body.classList.remove("menu-open");
        menuBtn.setAttribute("aria-expanded", "false");
        menuBtn.focus();
      }
    });
  }

  /* Sous-menus. Sur ordinateur, le titre (Homéopathie, Coaching parental…) mène à sa page et le
     sous-menu s'ouvre au survol ; dans le menu mobile et au toucher, un premier appui ouvre le sous-menu. */
  var lastPointer = "mouse";
  document.addEventListener("pointerdown", function (e) { lastPointer = e.pointerType || "mouse"; }, true);
  function mobileNav() { return !!menuBtn && window.getComputedStyle(menuBtn).display !== "none"; }
  document.querySelectorAll(".nav-toggle-sub").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      var li = btn.closest(".has-sub");
      var open = !li.classList.contains("open");
      if (btn.tagName === "A" && !mobileNav() && (lastPointer !== "touch" || !open)) return;
      e.preventDefault();
      document.querySelectorAll(".has-sub.open").forEach(function (o) {
        if (o !== li) { o.classList.remove("open"); o.querySelector(".nav-toggle-sub").setAttribute("aria-expanded", "false"); }
      });
      li.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
  });
  document.addEventListener("click", function (e) {
    if (!e.target.closest(".has-sub")) {
      document.querySelectorAll(".has-sub.open").forEach(function (o) {
        o.classList.remove("open");
        o.querySelector(".nav-toggle-sub").setAttribute("aria-expanded", "false");
      });
    }
  });

  /* Reveal on scroll */
  var reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add("in"); });
  }

  /* Carrousels : défilement page par page (3 avis par 3 sur ordinateur, 1 par 1 sur mobile) */
  document.querySelectorAll("[data-carousel]").forEach(function (wrap) {
    var track = wrap.querySelector(".carousel-track");
    var prev = wrap.querySelector("[data-prev]");
    var next = wrap.querySelector("[data-next]");
    var dots = wrap.querySelector(".carousel-dots");
    if (!track) return;
    function visible() { return Array.prototype.filter.call(track.children, function (c) { return !c.hidden; }); }
    function perPage() {
      var items = visible();
      if (!items.length) return 1;
      var w = items[0].getBoundingClientRect().width + 24;
      return Math.max(1, Math.round((track.clientWidth + 24) / w));
    }
    function step() {
      var items = visible();
      return items.length ? items[0].getBoundingClientRect().width + 24 : 1;
    }
    function pages() { return Math.max(1, Math.ceil(visible().length / perPage())); }
    function current() {
      var n = pages();
      if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 4) return n - 1;
      return Math.min(n - 1, Math.floor(Math.round(track.scrollLeft / step()) / perPage()));
    }
    function go(i) {
      var n = pages();
      i = (i + n) % n;
      var target = visible()[i * perPage()];
      if (!target) return;
      page = i;
      var left = target.getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft - 4;
      track.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    }
    function renderDots() {
      if (!dots) return;
      var n = pages(), c = Math.min(page, n - 1);
      dots.innerHTML = "";
      for (var i = 0; i < n; i++) {
        var d = document.createElement("span");
        if (i === c) d.className = "on";
        dots.appendChild(d);
      }
      var hide = n < 2;
      if (prev) prev.disabled = hide;
      if (next) next.disabled = hide;
    }
    var page = 0;
    if (prev) prev.addEventListener("click", function () { go(page - 1); });
    if (next) next.addEventListener("click", function () { go(page + 1); });
    var t;
    track.addEventListener("scroll", function () {
      clearTimeout(t);
      t = setTimeout(function () { page = current(); renderDots(); }, 150);
    }, { passive: true });
    window.addEventListener("resize", renderDots);
    renderDots();

    /* Filtres par thème */
    wrap.querySelectorAll("[data-rev-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var f = btn.getAttribute("data-rev-filter");
        wrap.querySelectorAll("[data-rev-filter]").forEach(function (b) { b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
        Array.prototype.forEach.call(track.children, function (c) {
          c.hidden = f !== "all" && c.getAttribute("data-cat") !== f;
        });
        track.scrollTo({ left: 0 });
        page = 0;
        renderDots();
      });
    });
  });

  /* Click-to-load embeds (cartes Google, agenda OneDoc) — respect de la vie privée */
  function loadEmbed(box) {
    if (box.classList.contains("loaded")) return;
    var f = document.createElement("iframe");
    f.src = box.getAttribute("data-src");
    f.title = box.getAttribute("data-title") || "Contenu intégré";
    f.loading = "lazy";
    f.setAttribute("allowfullscreen", "");
    f.setAttribute("referrerpolicy", "no-referrer-when-downgrade");
    box.appendChild(f);
    box.classList.add("loaded");
  }
  document.querySelectorAll("[data-embed]").forEach(function (box) {
    var btn = box.querySelector("button");
    if (btn) btn.addEventListener("click", function () { loadEmbed(box); });
    if (box.hasAttribute("data-autoload")) loadEmbed(box);
  });
  /* Cartes Google Maps (data-consent-cat="x") : affichées d'office si elles sont acceptées dans le
     bandeau cookies (consent.js : window.hmConsent, événement « hm:consent »), sinon au clic. */
  function consentEmbeds(c) {
    if (!c || !c.x) return;
    document.querySelectorAll('[data-embed][data-consent-cat="x"]').forEach(loadEmbed);
  }
  consentEmbeds(window.hmConsent);
  document.addEventListener("hm:consent", function (e) { consentEmbeds(e.detail); });

  /* Année courante */
  document.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
})();

/* Onglets de l'explorateur de services (accessible clavier) */
(function () {
  document.querySelectorAll("[data-tabs]").forEach(function (box) {
    var tabs = Array.prototype.slice.call(box.querySelectorAll('[role="tab"]'));
    function select(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute("aria-controls"));
        if (panel) panel.hidden = !on;
      });
      if (focus) tab.focus();
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { select(t); });
      t.addEventListener("keydown", function (e) {
        var k = e.key, n = null;
        if (k === "ArrowDown" || k === "ArrowRight") n = tabs[(i + 1) % tabs.length];
        if (k === "ArrowUp" || k === "ArrowLeft") n = tabs[(i - 1 + tabs.length) % tabs.length];
        if (k === "Home") n = tabs[0];
        if (k === "End") n = tabs[tabs.length - 1];
        if (n) { e.preventDefault(); select(n, true); }
      });
    });
  });
})();

/* Sélecteur « Pour qui consultez-vous ? » (met en avant les services concernés) */
(function () {
  var bar = document.querySelector("[data-filter-bar]");
  var grid = document.querySelector(".svc-tiles");
  if (!bar || !grid) return;
  var tiles = Array.prototype.slice.call(grid.querySelectorAll(".svc-tile"));
  var btns = Array.prototype.slice.call(bar.querySelectorAll("[data-filter]"));
  btns.forEach(function (b) {
    b.addEventListener("click", function () {
      var f = b.getAttribute("data-filter");
      var active = f !== "all" && b.getAttribute("aria-pressed") !== "true";
      btns.forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
      (active ? b : bar.querySelector('[data-filter="all"]')).setAttribute("aria-pressed", "true");
      grid.classList.toggle("filtering", active);
      tiles.forEach(function (t) {
        var on = active && (" " + t.getAttribute("data-profiles") + " ").indexOf(" " + f + " ") > -1;
        t.classList.toggle("match", on);
        t.classList.add("in");
      });
    });
  });
})();

(function () {
  "use strict";
  /* Questionnaires d'appel découverte : envoi par e-mail via Web3Forms, sans quitter la page */
  // Texte d'un intitulé, sans le champ, l'astérisque ni la précision entre parenthèses
  function text(el) {
    var c = el.cloneNode(true);
    [].forEach.call(c.querySelectorAll("input, textarea, select, small, .req"), function (x) { x.remove(); });
    return c.textContent.replace(/\s+/g, " ").trim();
  }
  // Question d'un groupe de réponses (« Langue » et « Lieu » prennent le numéro de leur question)
  function question(chips) {
    var el = chips.previousElementSibling;
    while (el && !el.matches(".itri-label, .rdvt-sublabel")) el = el.previousElementSibling;
    if (!el) return "";
    var t = text(el), q = chips.closest(".itri-q"), n;
    if (el.classList.contains("rdvt-sublabel") && q && q.querySelector(".itri-label")) {
      n = /^\d+\./.exec(text(q.querySelector(".itri-label")));
      if (n) t = n[0] + " " + t;
    }
    return t;
  }
  // Contenu de l'e-mail : chaque réponse sous la question telle que la personne l'a vue,
  // « Autre » complété par le texte saisi, réponses multiples sur une ligne.
  // Le champ « email » garde son nom : Web3Forms s'en sert pour « Répondre ».
  var SPECIAL = { access_key: 1, subject: 1, botcheck: 1, email: 1 };
  function mail(form) {
    var out = {}, nom = form.querySelector("[name=nom]");
    [].forEach.call(form.elements, function (el) {
      if (!el.name || el.disabled || el.name === "redirect" || el.name === "langue" || el.closest("[data-other-field]")) return;
      if ((el.type === "radio" || el.type === "checkbox") && !el.checked) return;
      var v = el.value.trim(), chips = el.closest(".itri-chips"), key;
      if (!v) return;
      if (SPECIAL[el.name]) key = el.name;
      else if (chips) key = question(chips);
      else key = el.closest("label") ? text(el.closest("label")) : "";
      if (!key) key = el.name.replace(/\[\]$/, "");
      if (chips && el.hasAttribute("data-other")) {
        var other = chips.nextElementSibling, o = other && other.hasAttribute("data-other-field") && !other.hidden && other.querySelector("input");
        if (o && o.value.trim()) v = text(other) + " " + o.value.trim();
      }
      out[key] = key in out ? out[key] + ", " + v : v;
    });
    if (out.subject && nom && nom.value.trim()) out.subject += " – " + nom.value.trim();
    return out;
  }
  document.querySelectorAll("form[data-tri-form]").forEach(function (form) {
    var card = form.parentNode;
    var thanks = card.querySelector(".itri-thanks");
    // (pas le message « hors cible » de l'étape 1, qui porte aussi la classe itri-error)
    var err = form.querySelector(".itri-error:not([data-age-stop])");
    function done(sent) {
      // Envoi réussi : page de remerciement (le message dans la page reste en secours)
      if (sent && form.getAttribute("data-thanks")) { location.href = form.getAttribute("data-thanks"); return; }
      form.hidden = true;
      if (thanks) { thanks.hidden = false; thanks.focus(); }
    }
    if (/[?&](envoye|sent)=1/.test(location.search)) done();
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (err) err.hidden = true;
      var btn = form.querySelector("[type=submit]");
      if (btn) btn.disabled = true;
      // Appel découverte : le créneau est d'abord réservé (et inscrit dans le calendrier).
      var before = typeof form.__beforeSend === "function" ? form.__beforeSend() : true;
      Promise.resolve(before).then(function (go) {
        if (go === false) { if (btn) btn.disabled = false; return; }
        // Pas d'attente sans fin : au-delà de 25 s, l'envoi est considéré comme échoué.
        var ctl = window.AbortController ? new AbortController() : null;
        var timer = ctl ? setTimeout(function () { ctl.abort(); }, 25000) : 0;
        return fetch(form.action, {
          method: "POST", signal: ctl ? ctl.signal : undefined,
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify(mail(form))
        }).then(function (r) {
          clearTimeout(timer);
          if (!r.ok) throw new Error(r.status);
          return r.json().catch(function () { return {}; });
        }).then(function (d) {
          // Réponse sans {"success": true} : l'e-mail n'est PAS parti, on affiche l'erreur.
          if (!d || String(d.success) !== "true") throw new Error("web3forms");
          done(true);
        });
      }).catch(function () {
        if (err) err.hidden = false;
        if (btn) btn.disabled = false;
      });
    });
  });
})();

/* Coches des listes : animation à l'arrivée à l'écran */
(function () {
  if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var lists = document.querySelectorAll(".checklist");
  if (!lists.length) return;
  document.documentElement.classList.add("js-ticks");
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) { e.target.classList.add("is-ticked"); io.unobserve(e.target); }
    });
  }, { rootMargin: "0px 0px -10% 0px" });
  lists.forEach(function (l) { io.observe(l); });
})();

/* Pages des accompagnements : interactions sobres (compteurs, parcours animé, étapes) */
(function () {
  if (!document.body.classList.contains("t-insomnie") && !document.body.classList.contains("t-barkley") && !document.body.classList.contains("t-homeo") && !document.body.classList.contains("t-tarifs") && !document.body.classList.contains("t-about")) return;
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var main = document.querySelector("main") || document;
  // Compteurs (chiffres clés)
  function countUp(el) {
    var m = el.textContent.match(/^(\D*)(\d+(?:[\s  ]\d{3})*)(.*)$/);
    if (!m) return;
    var n = parseInt(m[2].replace(/\D/g, ""), 10), t0 = null;
    function fmt(v) { return v >= 1000 ? v.toLocaleString("fr-CH").replace(/[’']/g, " ") : String(v); }
    function step(ts) {
      t0 = t0 || ts; var p = Math.min(1, (ts - t0) / 1600), v = Math.round(n * (1 - Math.pow(1 - p, 3)));
      el.textContent = m[1] + fmt(v) + m[3]; if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  var nums = main.querySelectorAll(".istat strong, .istat em, .bfig b");
  if (nums.length && !calm && "IntersectionObserver" in window) {
    var ioN = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { countUp(e.target); ioN.unobserve(e.target); } });
    }, { threshold: .6 });
    nums.forEach(function (n) { if (/\d/.test(n.textContent)) ioN.observe(n); });
  }
  // Parcours : comme sur le coaching parental, la ligne se remplit au défilement et chaque étape s'allume
  var jr = main.querySelector(".ijourney");
  if (jr) {
    var items = [].slice.call(jr.children), jt = false;
    jr.classList.add("is-scroll");
    function jpaint() {
      jt = false;
      var r = jr.getBoundingClientRect(), line = window.innerHeight * .62;
      jr.style.setProperty("--fill", Math.max(0, Math.min(1, (line - r.top) / r.height)).toFixed(4));
      items.forEach(function (li) { li.classList.toggle("is-on", li.getBoundingClientRect().top + 32 <= line); });
    }
    window.addEventListener("scroll", function () { if (!jt) { jt = true; requestAnimationFrame(jpaint); } }, { passive: true });
    window.addEventListener("resize", jpaint);
    jpaint();
  }
  // Sommaire collant : la section en cours est soulignée
  var toc = document.querySelector(".itoc");
  if (toc) {
    var links = [].slice.call(toc.querySelectorAll("a")), secs = [];
    links.forEach(function (a) { var t = document.getElementById(a.getAttribute("href").slice(1)); if (t) secs.push([t, a]); });
    var curA = null, ticking = false;
    function mark() {
      ticking = false;
      // Position sans les animations d'apparition (transform) : offsetTop cumulé
      function y(el) { var v = 0; while (el) { v += el.offsetTop; el = el.offsetParent; } return v - window.scrollY; }
      var line = window.innerHeight * .35, pick = null, top = -Infinity, row = [];
      secs.forEach(function (sa) { if (!sa[0].offsetParent) return; var t = y(sa[0]); if (t <= line && t >= top - 2) { pick = sa; top = t; } });
      if (pick && top + pick[0].offsetHeight < 0) pick = null;
      // Sections côte à côte (même hauteur) : on les souligne ensemble
      if (pick) secs.forEach(function (sa) { if (sa[0].offsetParent && Math.abs(y(sa[0]) - top) < 3) row.push(sa[1]); });
      var a = row.length ? row[0] : null, key = row.map(function (x) { return x.getAttribute("href"); }).join();
      if (key === curA) return;
      links.forEach(function (l) { l.classList.remove("is-on"); l.removeAttribute("aria-current"); });
      curA = key;
      row.forEach(function (l) { l.classList.add("is-on"); l.setAttribute("aria-current", "true"); });
      if (a) {
        var ul = toc.querySelector("ul");
        if (ul.scrollWidth > ul.clientWidth) ul.scrollTo({ left: a.parentNode.offsetLeft - 24, behavior: calm ? "auto" : "smooth" });
      }
    }
    window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(mark); } }, { passive: true });
    window.addEventListener("resize", mark);
    // Sommaire plus large que l'écran (tablette) : fondu à droite, comme sur téléphone
    var tul = toc.querySelector("ul");
    function fit() {
      tul.classList.remove("is-over");
      tul.classList.toggle("is-over", tul.scrollWidth > tul.clientWidth + 1);
    }
    window.addEventListener("resize", fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    fit();
    mark();
  }
  // Formulaire d'appel en 2 étapes
  var tf = main.querySelector("form[data-tri-form]:not([data-appel-form])");
  if (tf && tf.querySelector("[data-step]")) {
    var en = (tf.querySelector("[name=langue]") || {}).value === "EN";
    var steps = [].slice.call(tf.querySelectorAll("[data-step]"));
    var lab = en ? [["Step 1 of 2", "Your details", "30 seconds"], ["Step 2 of 2", "Your sleep", "about 2 minutes"]]
                 : [["Étape 1 sur 2", "Vos coordonnées", "30 secondes"], ["Étape 2 sur 2", "Votre sommeil", "environ 2 minutes"]];
    function go(n, focus) {
      steps.forEach(function (s) { s.hidden = +s.getAttribute("data-step") !== n; });
      tf.setAttribute("data-on", n);
      tf.querySelector("[data-step-n]").textContent = lab[n - 1][0];
      tf.querySelector("[data-step-t]").textContent = lab[n - 1][1];
      tf.querySelector("[data-step-d]").textContent = lab[n - 1][2];
      if (focus) {
        var card = tf.closest(".itri-card") || tf, r = card.getBoundingClientRect();
        if (r.top < 0) window.scrollTo({ top: r.top + window.scrollY - 110, behavior: calm ? "auto" : "smooth" });
        var f = steps[n - 1].querySelector("input:not([type=hidden]), textarea, button");
        if (f) f.focus({ preventScroll: true });
      }
    }
    tf.classList.add("is-stepped");
    tf.querySelector("[data-next]").addEventListener("click", function () {
      var bad = [].slice.call(steps[0].querySelectorAll("input, textarea, select")).filter(function (i) { return !i.checkValidity(); });
      if (bad.length) { bad[0].reportValidity(); return; }
      go(2, true);
    });
    tf.querySelector("[data-back]").addEventListener("click", function () { go(1, true); });
    go(1, false);
  }
  // Coaching parental : listes qui apparaissent élément par élément, parcours qui se remplit au défilement
  if (document.body.classList.contains("t-barkley") || document.body.classList.contains("t-homeo") || document.body.classList.contains("t-about")) {
    if (!calm && "IntersectionObserver" in window) {
      document.documentElement.classList.add("js-stg");
      var ioG = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("is-seen"); ioG.unobserve(e.target); } });
      }, { rootMargin: "0px 0px -12% 0px", threshold: .15 });
      var grp = ".bchecks, .bfor, .binfos, .bcontact, .faq-col";
      // Homéopathie : mêmes apparitions une à une sur ses blocs propres
      if (document.body.classList.contains("t-about")) grp += ", .bzones, .ville-services, .contact-grid, .bgallery";
      if (document.body.classList.contains("t-homeo")) grp += ", .hsit, .hspec-tabs, .htable tbody, .questions, .hlogos, .hins, .hchips, .hsub-bar, .hfaq .faq-group, .bprice dl";
      main.querySelectorAll(grp).forEach(function (g) {
        [].slice.call(g.children).forEach(function (c, k) { c.style.setProperty("--i", Math.min(k, 8)); });
        g.classList.add("stg"); ioG.observe(g);
      });
    }
    // Toutes les frises de la page (l'homéopathie en a deux, dont une dans un onglet)
    var bjs = [].slice.call(main.querySelectorAll(".bjourney")), toc2 = document.querySelector(".itoc"), bt = false;
    var bs = main.querySelector(".bsessions ol"), bsItems = bs ? [].slice.call(bs.children) : [], bsBox = main.querySelector(".bparcours");
    function paint() {
      bt = false;
      bjs.forEach(function (bj) {
        var r = bj.getBoundingClientRect(), line = window.innerHeight * .62;
        if (!r.height) return;
        var f = Math.max(0, Math.min(1, (line - r.top) / r.height));
        bj.style.setProperty("--fill", f.toFixed(4));
        [].slice.call(bj.children).forEach(function (li) { li.classList.toggle("is-active", li.getBoundingClientRect().top + 28 <= line); });
      });
      if (bs) {
        // Les 10 séances s'allument au fil du défilement (panneau collant sur ordinateur : on suit tout le bloc)
        var panel = bs.parentNode, sticky = getComputedStyle(panel).position === "sticky";
        var box = (sticky ? bsBox : bs).getBoundingClientRect(), vh = window.innerHeight;
        var start = vh * (sticky ? .7 : .8), span = box.height;
        var q = Math.max(0, Math.min(1, (start - box.top) / span));
        var n = Math.round(q * bsItems.length);
        bs.style.setProperty("--fill", n ? Math.min(1, (n - .5) / (bsItems.length - 1)) : 0);
        bsItems.forEach(function (li, k) { li.classList.toggle("is-on", k < n); li.classList.toggle("is-now", k === n - 1); });
        panel.setAttribute("data-n", n);
      }
      if (toc2) {
        var d = document.documentElement, mx = d.scrollHeight - window.innerHeight;
        toc2.style.setProperty("--p", mx > 0 ? (window.scrollY / mx).toFixed(4) : 0);
      }
    }
    window.addEventListener("scroll", function () { if (!bt) { bt = true; requestAnimationFrame(paint); } }, { passive: true });
    window.addEventListener("resize", paint);
    paint();
  }
  // Tarifs : lignes et cartes qui apparaissent une à une, progression de lecture dans le sommaire
  if (document.body.classList.contains("t-tarifs") || document.body.classList.contains("t-about")) {
    if (!calm && "IntersectionObserver" in window) {
      document.documentElement.classList.add("js-stg");
      var ioT = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("is-seen"); ioT.unobserve(e.target); } });
      }, { rootMargin: "0px 0px -10% 0px", threshold: .15 });
      main.querySelectorAll(".tc-rows, .tc-dots, .tknow, .aphilo, .alogos").forEach(function (g) {
        [].slice.call(g.children).forEach(function (c, k) { c.style.setProperty("--i", k); });
        g.classList.add("stg"); ioT.observe(g);
      });
    }
    var toc3 = document.querySelector(".itoc"), tt = false;
    function prog() {
      tt = false;
      var d = document.documentElement, mx = d.scrollHeight - window.innerHeight;
      if (toc3) toc3.style.setProperty("--p", mx > 0 ? (window.scrollY / mx).toFixed(4) : 0);
    }
    window.addEventListener("scroll", function () { if (!tt) { tt = true; requestAnimationFrame(prog); } }, { passive: true });
    prog();
  }
  // Les 7 étapes s'allument l'une après l'autre
  var st = main.querySelector(".isteps");
  if (st && !calm && "IntersectionObserver" in window) {
    document.documentElement.classList.add("js-steps");
    var ioS = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { st.classList.add("is-lit"); ioS.disconnect(); } });
    }, { threshold: .3 });
    ioS.observe(st);
  }
})();

/* Appel découverte TDAH/TOP : « Sélectionner », questionnaire en 2 étapes, choix du créneau */
(function () {
  "use strict";
  var f = document.querySelector("form[data-appel-form]");
  if (!f) return;
  var en = (f.querySelector("[name=langue]") || {}).value === "EN";
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var card = f.closest(".rdvt-card"), sel = document.querySelector("[data-rdvt-select]");
  var steps = [].slice.call(f.querySelectorAll("[data-step]"));
  var lab = en ? [["Step 1 of 2", "Questionnaire", "about 2 minutes"], ["Step 2 of 2", "Your time slot", "30 seconds"]]
               : [["Étape 1 sur 2", "Questionnaire", "environ 2 minutes"], ["Étape 2 sur 2", "Votre créneau", "30 secondes"]];
  function goTo(el) {
    var r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY - 110, behavior: calm ? "auto" : "smooth" });
  }
  function first(el) { return el.querySelector("input:not([type=hidden]):not([hidden]), textarea, button"); }

  // 1. L'offre : le questionnaire s'ouvre au clic sur « Sélectionner »
  function open(focus) {
    card.hidden = false;
    sel.classList.add("is-on");
    sel.setAttribute("aria-expanded", "true");
    sel.innerHTML = (en ? "Selected" : "Sélectionné") + ' <span aria-hidden="true">✓</span>';
    if (focus) { goTo(card); var i = first(steps[0]); if (i) i.focus({ preventScroll: true }); }
  }
  if (/[?&](envoye|sent)=1/.test(location.search) || location.hash === "#questionnaire") open(false);
  else { card.hidden = true; sel.setAttribute("aria-expanded", "false"); sel.setAttribute("aria-controls", "questionnaire"); }
  sel.addEventListener("click", function () { open(true); });

  // 2. Deux étapes : questionnaire + coordonnées, puis créneau
  var refresh = null;
  function go(n, focus) {
    if (n === 2 && refresh) refresh();
    if (n === 2 && window.hmTrack) window.hmTrack("hm_appel_etape2", { type_appel: f.getAttribute("name") === "tcci-pretri" ? "tcci" : "tdah" }, true);
    steps.forEach(function (s) { s.hidden = +s.getAttribute("data-step") !== n; });
    f.setAttribute("data-on", n);
    f.querySelector("[data-step-n]").textContent = lab[n - 1][0];
    f.querySelector("[data-step-t]").textContent = lab[n - 1][1];
    f.querySelector("[data-step-d]").textContent = lab[n - 1][2];
    if (focus) { goTo(card); var i = first(steps[n - 1]); if (i) i.focus({ preventScroll: true }); }
  }
  f.classList.add("is-stepped");
  go(1, false);

  // Âge hors 6-12 ans : on le signale et on ne passe pas au créneau
  // (Coaching en sommeil : même principe si l'insomnie dure depuis moins de 3 mois)
  var ageBox = f.querySelector("[data-age]"), ageNote = f.querySelector("[data-age-note]"), stop = f.querySelector("[data-age-stop]");
  function ageOut() { return !!(ageBox && ageBox.querySelector("input[data-out]:checked")); }
  (ageBox ? ageBox.querySelectorAll("input[type=radio]") : []).forEach(function (r) {
    r.addEventListener("change", function () {
      var out = ageOut();
      ageNote.classList.toggle("is-warn", out);
      if (!out) stop.hidden = true;
    });
  });
  // « Autre » : champ libre affiché seulement s'il est coché (un champ par groupe de réponses)
  // (on écoute tout le groupe : un bouton radio « Autre » se décoche sans déclencher son propre événement)
  f.querySelectorAll("[data-other]").forEach(function (other) {
    var chips = other.closest(".itri-chips"), otherField = chips.nextElementSibling;
    if (!otherField || !otherField.hasAttribute("data-other-field")) return;
    function syncOther() { otherField.hidden = !other.checked; }
    chips.addEventListener("change", function (e) { syncOther(); if (e.target === other && other.checked) otherField.querySelector("input").focus(); });
    syncOther();
  });

  f.querySelector("[data-next]").addEventListener("click", function () {
    var bad = [].slice.call(steps[0].querySelectorAll("input, textarea")).filter(function (i) { return !i.checkValidity(); });
    if (bad.length) { bad[0].reportValidity(); return; }
    if (ageOut()) { stop.hidden = false; ageNote.classList.add("is-warn"); goTo(f.querySelector("[data-age]")); return; }
    go(2, true);
  });
  f.querySelector("[data-back]").addEventListener("click", function () { go(1, true); });

  // 3. Créneaux : lundi, mardi et jeudi, de 12 h à 13 h (appels de 15 min), jamais avant
  // OUVERTURE (vacances de Paola : premiers rendez-vous le lundi 11 janvier 2027).
  // Les créneaux libres viennent du serveur, qui lit le calendrier de Paola (agenda, OneDoc,
  // autres engagements) ; le créneau choisi y est inscrit dès l'envoi du formulaire.
  // Sans réponse du serveur : les 6 prochains jours, comme avant.
  var OUVERTURE = new Date(2027, 0, 11, 12, 0, 0, 0);
  var API = (document.documentElement.getAttribute("data-api") || "") + "/api/admin/public/appels"; // data-api : serveur Netlify quand le site est servi par WordPress
  var KIND = f.getAttribute("name") === "tcci-pretri" ? "tcci" : "tdah";
  var slot = f.querySelector("[data-slot]"), manual = slot.closest(".rdvt-manual");
  var daysBox = f.querySelector("[data-days]"), timesBox = f.querySelector("[data-times]"), chosen = f.querySelector("[data-chosen]");
  var loc = en ? "en-GB" : "fr-CH", day = null, time = null;
  var plan = null, live = false, loadedAt = 0, loading = null, booked = "";
  var TIMES = ["12:00", "12:15", "12:30", "12:45"];
  function tLabel(t) { return en ? t + " pm" : t.replace(":", " h ").replace(" h 00", " h"); }
  function iso(x) { return x.getFullYear() + "-" + ("0" + (x.getMonth() + 1)).slice(-2) + "-" + ("0" + x.getDate()).slice(-2); }
  function dateOf(s) { return new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), 12); }
  function staticPlan() {
    var d = new Date(); d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + 1);
    if (d < OUVERTURE) d = OUVERTURE;
    var out = [];
    for (var k = 0; out.length < 6 && k < 30; k++) {
      var x = new Date(d); x.setDate(d.getDate() + k);
      if ([1, 2, 4].indexOf(x.getDay()) > -1) out.push({ d: iso(x), t: TIMES.slice() });
    }
    return out;
  }
  manual.hidden = true;
  slot.required = false;
  var note = document.createElement("p");
  note.className = "rdvt-note";
  note.setAttribute("role", "status");
  note.hidden = true;
  daysBox.parentNode.insertBefore(note, daysBox);
  function say(t) { note.textContent = t || ""; note.hidden = !t; }
  function btn(box, text, sub, on, onPick, off) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "rdvt-pick"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", on ? "true" : "false");
    b.innerHTML = sub ? "<small>" + sub + "</small><b>" + text + "</b>" : "<b>" + text + "</b>";
    if (off) { b.disabled = true; b.title = en ? "Already booked" : "Déjà réservé"; }
    b.addEventListener("click", function () {
      box.querySelectorAll(".rdvt-pick").forEach(function (o) { o.setAttribute("aria-checked", "false"); });
      b.setAttribute("aria-checked", "true");
      onPick();
    });
    box.appendChild(b);
  }
  function update() {
    timesBox.hidden = !day;
    if (!manual.hidden) { chosen.hidden = true; return; }
    if (day && time) {
      var long = dateOf(day).toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      slot.value = long + (en ? " at " : " à ") + tLabel(time);
      chosen.hidden = false;
      chosen.innerHTML = (en ? "Your time slot: " : "Votre créneau&nbsp;: ") + "<strong>" + slot.value + "</strong>";
      f.classList.remove("rdvt-missing");
    } else { slot.value = ""; chosen.hidden = true; }
  }
  // Les heures déjà prises restent visibles, grisées : la grille garde la même forme.
  function renderTimes() {
    timesBox.innerHTML = "";
    var p = (plan || []).filter(function (x) { return x.d === day; })[0];
    if (!p) return;
    if (time && p.t.indexOf(time) < 0) time = null;
    TIMES.forEach(function (t) {
      btn(timesBox, tLabel(t), "", t === time, function () { time = t; update(); }, p.t.indexOf(t) < 0);
    });
  }
  function render() {
    daysBox.innerHTML = "";
    if (day && !(plan || []).some(function (x) { return x.d === day; })) { day = null; time = null; }
    (plan || []).forEach(function (p) {
      var x = dateOf(p.d);
      btn(daysBox, x.toLocaleDateString(loc, { day: "numeric", month: "short" }), x.toLocaleDateString(loc, { weekday: "long" }), p.d === day, function () { day = p.d; renderTimes(); update(); });
    });
    renderTimes();
    update();
  }
  function post(data, ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms) : 0;
    return fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), credentials: "omit", signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        clearTimeout(timer);
        return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; });
      }, function (e) { clearTimeout(timer); throw e; });
  }
  function load() {
    if (loading) return loading;
    if (!plan) say(en ? "Looking for free time slots…" : "Recherche des créneaux libres…");
    loading = post({ action: "view", kind: KIND }, 9000).then(function (r) {
      if (r.status !== 200 || !r.ok || !Array.isArray(r.days)) throw new Error(r.status);
      plan = r.days.filter(function (x) { return x && /^\d{4}-\d\d-\d\d$/.test(x.d) && Array.isArray(x.t); });
      live = true;
    }).catch(function () {
      if (!live) plan = staticPlan();
    }).then(function () {
      loading = null;
      loadedAt = Date.now();
      if (plan.length) { say(""); manual.hidden = true; slot.required = false; }
      else {
        say(en ? "No free time slot in the coming weeks: please tell me below when would suit you." : "Aucun créneau libre dans les prochaines semaines : indiquez ci-dessous le moment qui vous convient.");
        if (manual.hidden) slot.value = "";
        manual.hidden = false; slot.required = true;
      }
      render();
    });
    return loading;
  }
  // Créneaux relus à l'ouverture du questionnaire et à l'étape 2 (après 90 s).
  refresh = function () { if (!plan || !live || Date.now() - loadedAt > 90000) load(); };
  sel.addEventListener("click", refresh);
  if (!card.hidden) refresh();
  // À l'envoi : réservation du créneau, inscrit aussitôt dans le calendrier de Paola.
  // Créneau pris entre-temps : on le dit et on propose les créneaux encore libres.
  // Serveur indisponible : la demande part quand même (Paola confirme le créneau).
  f.__beforeSend = function () {
    if (!live || !day || !time || !manual.hidden) return true;
    var start = day + "T" + time;
    if (booked === start) return true;
    function v(n) { var i = f.querySelector('[name="' + n + '"]'); return i ? i.value : ""; }
    return post({ action: "book", kind: KIND, start: start, nom: v("nom"), tel: v("telephone"), email: v("email"), langue: en ? "EN" : "FR", mode: (f.querySelector("[name=contact]:checked") || {}).value === "En visioconférence" ? "visio" : "tel", hp: (f.querySelector("[name=botcheck]") || {}).checked ? "1" : "" }, 15000).then(function (r) {
      if (r.status === 409) {
        time = null;
        return load().then(function () {
          chosen.hidden = false;
          chosen.textContent = en ? "This time slot has just been booked. Please choose another one." : "Ce créneau vient d’être réservé. Merci d’en choisir un autre.";
          f.classList.add("rdvt-missing");
          goTo(day ? timesBox : daysBox);
          return false;
        });
      }
      if (r.status === 200 && r.ok) {
        booked = start;
        if (window.hmTrack) {
          var tel = v("telephone").replace(/[^\d+]/g, "").replace(/^00/, "+").replace(/^0(?=\d{9}$)/, "+41");
          var ud = { email: v("email").trim().toLowerCase() };
          if (/^\+\d{8,15}$/.test(tel)) ud.phone_number = tel;
          window.hmTrack("hm_appel_decouverte", { type_appel: KIND, mode_appel: (f.querySelector("[name=contact]:checked") || {}).value === "En visioconférence" ? "visio" : "tel", value: 1, user_data: ud });
        }
        // Visioconférence : le lien Jitsi part aussi dans l'e-mail de la demande reçu par le cabinet.
        var vl = f.querySelector('[name="Lien de la visioconférence"]');
        if (/^https:\/\/meet\.jit\.si\/HOMEOMED-[0-9a-f]{20}$/.test(r.visio || "")) {
          if (!vl) { vl = document.createElement("input"); vl.type = "hidden"; vl.name = "Lien de la visioconférence"; f.appendChild(vl); }
          vl.value = r.visio;
        } else if (vl) vl.value = "";
        // Laisse à la balise de conversion le temps de partir avant la page « merci ».
        if (window.hmTrack && window.google_tag_manager) return new Promise(function (ok) { setTimeout(function () { ok(true); }, 500); });
      }
      return true;
    }, function () { return true; });
  };
  // Pas d'envoi sans créneau choisi
  f.querySelector("[type=submit]").addEventListener("click", function (e) {
    if (!manual.hidden) return;
    if (!slot.value) {
      e.preventDefault();
      f.classList.add("rdvt-missing");
      chosen.hidden = false;
      chosen.textContent = en ? "Please choose a day and a time." : "Merci de choisir un jour et une heure.";
      goTo(day ? timesBox : daysBox);
    }
  });
})();

/* Homéopathie : onglets (spécialités, thèmes, FAQ), liens d'ancre vers un onglet, carrousel de témoignages */
(function () {
  if (!document.body.classList.contains("t-homeo")) return;
  var main = document.querySelector("main");
  var lists = main ? [].slice.call(main.querySelectorAll("[data-htabs]")) : [];
  if (!lists.length) return;
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  main.classList.add("htabs-on");
  function tabsOf(l) { return [].slice.call(l.querySelectorAll('[role="tab"]')); }
  function tabFor(id) { return main.querySelector('[role="tab"][aria-controls="' + id + '"]'); }
  function select(tab, focus) {
    var l = tab.closest("[data-htabs]");
    tabsOf(l).forEach(function (t) {
      var on = t === tab, p = document.getElementById(t.getAttribute("aria-controls"));
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      if (p) p.hidden = !on;
    });
    if (focus) tab.focus();
    if (ready) replay(document.getElementById(tab.getAttribute("aria-controls")));
    var f = tab.getAttribute("data-faq"), ft = f && tabFor(f);
    if (ft && ft.getAttribute("aria-selected") !== "true") select(ft);
    if (l.scrollWidth > l.clientWidth) l.scrollTo({ left: tab.offsetLeft - 20, behavior: calm ? "auto" : "smooth" });
    window.dispatchEvent(new Event("scroll"));
    document.dispatchEvent(new Event("htab"));
  }
  var ready = false;
  // Rejoue les animations d'apparition du contenu qui vient de s'afficher (comme au premier défilement)
  function replay(p) {
    if (!p || calm) return;
    var els = [].slice.call(p.querySelectorAll(".stg.is-seen, .reveal.in"));
    els.forEach(function (e) { e.classList.remove(e.classList.contains("stg") ? "is-seen" : "in"); });
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      els.forEach(function (e) { e.classList.add(e.classList.contains("stg") ? "is-seen" : "in"); });
    }); });
  }
  lists.forEach(function (l) {
    var tabs = tabsOf(l);
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () {
        select(t);
        // Changement de spécialité : on revient en haut de la spécialité si on était plus bas
        if (l.classList.contains("hspec-tabs")) {
          var box = l.closest(".hspec"), r = box.getBoundingClientRect();
          if (r.top < 0) go(box);
        }
      });
      t.addEventListener("keydown", function (e) {
        var k = e.key, n = null;
        if (k === "ArrowRight" || k === "ArrowDown") n = tabs[(i + 1) % tabs.length];
        if (k === "ArrowLeft" || k === "ArrowUp") n = tabs[(i - 1 + tabs.length) % tabs.length];
        if (k === "Home") n = tabs[0];
        if (k === "End") n = tabs[tabs.length - 1];
        if (n) { e.preventDefault(); select(n, true); }
      });
    });
    select(tabs[0]);
  });
  ready = true;
  function offset() {
    var h = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 72;
    var toc = document.querySelector(".itoc"), bar = main.querySelector(".hspec-bar");
    var v = h + (toc ? toc.offsetHeight : 0) + 12;
    return v;
  }
  function go(el) {
    var extra = 0, bar = main.querySelector(".hspec-bar");
    if (bar && getComputedStyle(bar).position === "sticky" && el.closest(".hspec") && !el.classList.contains("hspec")) extra = bar.offsetHeight;
    var y = el.getBoundingClientRect().top + window.scrollY - offset() - extra;
    window.scrollTo({ top: Math.max(0, y), behavior: calm ? "auto" : "smooth" });
  }
  // Ouvre les onglets qui contiennent la cible, puis y défile
  function reveal(id) {
    var el = document.getElementById(id);
    if (!el || !main.contains(el)) return false;
    var chain = [];
    for (var n = el; n && n !== main; n = n.parentElement) if (n.getAttribute("role") === "tabpanel") chain.unshift(n);
    if (!chain.length) return false;
    chain.forEach(function (p) { var t = tabFor(p.id); if (t) select(t); });
    var target = el;
    if (el.getAttribute("role") === "tabpanel") {
      var l = tabFor(el.id).closest("[data-htabs]");
      target = l.classList.contains("hspec-tabs") ? l.closest(".hspec") : l;
    }
    setTimeout(function () { go(target); }, 30);
    return true;
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href*="#"]');
    if (!a) return;
    var u = new URL(a.href, location.href);
    if (u.pathname !== location.pathname || !u.hash) return;
    if (reveal(decodeURIComponent(u.hash.slice(1)))) { e.preventDefault(); history.replaceState(null, "", u.hash); }
  }, true);
  function fromHash() { if (location.hash) reveal(decodeURIComponent(location.hash.slice(1))); }
  window.addEventListener("hashchange", fromHash);
  if (location.hash) setTimeout(fromHash, 80);
  // Témoignages : carrousel avec flèches
  main.querySelectorAll("[data-hcar]").forEach(function (c) {
    var head = c.previousElementSibling, btns = head ? [].slice.call(head.querySelectorAll("[data-car]")) : [];
    function upd() {
      var max = c.scrollWidth - c.clientWidth - 2;
      btns.forEach(function (b) { b.disabled = b.getAttribute("data-car") === "-1" ? c.scrollLeft <= 2 : c.scrollLeft >= max; });
    }
    btns.forEach(function (b) {
      b.addEventListener("click", function () {
        var card = c.firstElementChild, step = card ? card.offsetWidth + 18 : c.clientWidth;
        c.scrollBy({ left: step * +b.getAttribute("data-car"), behavior: calm ? "auto" : "smooth" });
      });
    });
    c.addEventListener("scroll", function () { requestAnimationFrame(upd); }, { passive: true });
    window.addEventListener("resize", upd);
    document.addEventListener("htab", upd);
    upd();
  });
})();
