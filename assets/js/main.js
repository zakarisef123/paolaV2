/* HOMEOMED — interactions légères, sans dépendance */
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
  /* Questionnaire de pré-tri TCC-I : envoi sans quitter la page (Netlify Forms) */
  document.querySelectorAll("form[data-tri-form]").forEach(function (form) {
    var card = form.parentNode;
    var thanks = card.querySelector(".itri-thanks");
    var err = form.querySelector(".itri-error");
    function done() {
      form.hidden = true;
      if (thanks) { thanks.hidden = false; thanks.focus(); }
    }
    if (/[?&](envoye|sent)=1/.test(location.search)) done();
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (err) err.hidden = true;
      var btn = form.querySelector("[type=submit]");
      if (btn) btn.disabled = true;
      fetch(form.getAttribute("action").split("?")[0], {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(new FormData(form)).toString()
      }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        done();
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

/* Page TCC-I : interactions sobres (compteurs, parcours animé, étapes) */
(function () {
  if (!document.body.classList.contains("t-insomnie") && !document.body.classList.contains("t-barkley") && !document.body.classList.contains("t-homeo") && !document.body.classList.contains("t-tarifs") && !document.body.classList.contains("t-about")) return;
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var main = document.querySelector("main") || document;
  // Compteurs (241 études, 30 000 adultes)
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
  function go(n, focus) {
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
  // (TCC-I : même principe si l'insomnie dure depuis moins de 3 mois)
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
  f.querySelectorAll("[data-other]").forEach(function (other) {
    var otherField = other.closest(".itri-chips").nextElementSibling;
    if (!otherField || !otherField.hasAttribute("data-other-field")) return;
    function syncOther() { otherField.hidden = !other.checked; }
    other.addEventListener("change", function () { syncOther(); if (other.checked) otherField.querySelector("input").focus(); });
    syncOther();
  });

  f.querySelector("[data-next]").addEventListener("click", function () {
    var bad = [].slice.call(steps[0].querySelectorAll("input, textarea")).filter(function (i) { return !i.checkValidity(); });
    if (bad.length) { bad[0].reportValidity(); return; }
    if (ageOut()) { stop.hidden = false; ageNote.classList.add("is-warn"); goTo(f.querySelector("[data-age]")); return; }
    go(2, true);
  });
  f.querySelector("[data-back]").addEventListener("click", function () { go(1, true); });

  // 3. Créneaux : les 6 prochains lundis, mardis et jeudis, de 12 h à 13 h (appels de 15 min),
  // jamais avant OUVERTURE (vacances de Paola : premiers rendez-vous le lundi 11 janvier 2027).
  var OUVERTURE = new Date(2027, 0, 11, 12, 0, 0, 0);
  var slot = f.querySelector("[data-slot]"), manual = slot.closest(".rdvt-manual");
  var daysBox = f.querySelector("[data-days]"), timesBox = f.querySelector("[data-times]"), chosen = f.querySelector("[data-chosen]");
  var loc = en ? "en-GB" : "fr-CH", day = null, time = null;
  var TIMES = ["12:00", "12:15", "12:30", "12:45"];
  function tLabel(t) { return en ? t.replace(/^12/, "12") + " pm" : t.replace(":", " h ").replace(" h 00", " h"); }
  manual.hidden = true;
  slot.required = false;
  var d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  if (d < OUVERTURE) d = OUVERTURE;
  var dates = [];
  for (var k = 0; dates.length < 6 && k < 30; k++) {
    var x = new Date(d); x.setDate(d.getDate() + k);
    if ([1, 2, 4].indexOf(x.getDay()) > -1) dates.push(x);
  }
  function btn(box, text, sub, onPick) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "rdvt-pick"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", "false");
    b.innerHTML = sub ? "<small>" + sub + "</small><b>" + text + "</b>" : "<b>" + text + "</b>";
    b.addEventListener("click", function () {
      box.querySelectorAll(".rdvt-pick").forEach(function (o) { o.setAttribute("aria-checked", "false"); });
      b.setAttribute("aria-checked", "true");
      onPick();
    });
    box.appendChild(b);
  }
  function update() {
    timesBox.hidden = !day;
    if (day && time) {
      var long = day.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      slot.value = long + (en ? " at " : " à ") + tLabel(time);
      chosen.hidden = false;
      chosen.innerHTML = (en ? "Your time slot: " : "Votre créneau&nbsp;: ") + "<strong>" + slot.value + "</strong>";
      f.classList.remove("rdvt-missing");
    } else { slot.value = ""; chosen.hidden = true; }
  }
  dates.forEach(function (x) {
    btn(daysBox, x.toLocaleDateString(loc, { day: "numeric", month: "short" }), x.toLocaleDateString(loc, { weekday: "long" }), function () { day = x; update(); });
  });
  TIMES.forEach(function (t) { btn(timesBox, tLabel(t), "", function () { time = t; update(); }); });
  update();
  // Pas d'envoi sans créneau choisi
  f.querySelector("[type=submit]").addEventListener("click", function (e) {
    if (!slot.value) {
      e.preventDefault();
      f.classList.add("rdvt-missing");
      chosen.hidden = false;
      chosen.textContent = en ? "Please choose a day and a time." : "Merci de choisir un jour et une heure.";
      goTo(daysBox);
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
