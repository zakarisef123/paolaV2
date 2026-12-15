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

  /* Submenus (click / keyboard) */
  document.querySelectorAll(".nav-toggle-sub").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var li = btn.closest(".has-sub");
      var open = !li.classList.contains("open");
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
  if (!document.body.classList.contains("t-insomnie") && !document.body.classList.contains("t-barkley") && !document.body.classList.contains("t-tarifs") && !document.body.classList.contains("t-apropos")) return;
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
  var nums = main.querySelectorAll(".istat strong, .istat em, .bfig b, .tc-rows .tc-n");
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
      secs.forEach(function (sa) { var t = y(sa[0]); if (t <= line && t >= top - 2) { pick = sa; top = t; } });
      if (pick && top + pick[0].offsetHeight < 0) pick = null;
      // Sections côte à côte (même hauteur) : on les souligne ensemble
      if (pick) secs.forEach(function (sa) { if (Math.abs(y(sa[0]) - top) < 3) row.push(sa[1]); });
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
  var tf = main.querySelector("form[data-tri-form]");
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
  if (document.body.classList.contains("t-barkley")) {
    if (!calm && "IntersectionObserver" in window) {
      document.documentElement.classList.add("js-stg");
      var ioG = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("is-seen"); ioG.unobserve(e.target); } });
      }, { rootMargin: "0px 0px -12% 0px", threshold: .15 });
      main.querySelectorAll(".bchecks, .bfor, .binfos, .bcontact, .faq-col").forEach(function (g) {
        [].slice.call(g.children).forEach(function (c, k) { c.style.setProperty("--i", k); });
        g.classList.add("stg"); ioG.observe(g);
      });
    }
    var bj = main.querySelector(".bjourney"), toc2 = document.querySelector(".itoc"), bt = false;
    var bjItems = bj ? [].slice.call(bj.children) : [];
    var bs = main.querySelector(".bsessions ol"), bsItems = bs ? [].slice.call(bs.children) : [], bsBox = main.querySelector(".bparcours");
    function paint() {
      bt = false;
      if (bj) {
        var r = bj.getBoundingClientRect(), line = window.innerHeight * .62;
        var f = Math.max(0, Math.min(1, (line - r.top) / r.height));
        bj.style.setProperty("--fill", f.toFixed(4));
        bjItems.forEach(function (li) { li.classList.toggle("is-active", li.getBoundingClientRect().top + 28 <= line); });
      }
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
  if (document.body.classList.contains("t-tarifs") || document.body.classList.contains("t-apropos")) {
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
