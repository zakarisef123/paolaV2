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


  /* Diaporamas des en-têtes : une photo toutes les 6 s, en fondu ; immobile si l'utilisateur réduit les animations */
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var stacks = [];
    document.querySelectorAll(".phero, .ehero, .slide-stack").forEach(function (box) {
      var imgs = box.querySelectorAll(":scope > img.slide");
      if (imgs.length > 1) stacks.push({ imgs: imgs, tags: box.querySelectorAll(":scope > .slide-tag"), i: 0, box: box, paused: false });
    });
    stacks.forEach(function (st) {
      st.box.addEventListener("mouseenter", function () { st.paused = true; });
      st.box.addEventListener("mouseleave", function () { st.paused = false; });
    });
    if (stacks.length) setInterval(function () {
      if (document.hidden) return;
      stacks.forEach(function (st) {
        if (st.paused) return;
        var next = st.imgs[(st.i + 1) % st.imgs.length];
        if (next.loading === "lazy") next.loading = "eager";
        if (!next.complete) return; // on attend que la photo suivante soit chargée
        st.imgs[st.i].classList.remove("is-on");
        if (st.tags[st.i]) st.tags[st.i].classList.remove("is-on");
        st.i = (st.i + 1) % st.imgs.length;
        next.classList.add("is-on");
        if (st.tags[st.i]) st.tags[st.i].classList.add("is-on");
      });
    }, 8000);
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

/* Page TCC-I : interactions (étoiles, lueur, compteurs, parcours animé, étapes, barre de lecture) */
(function () {
  if (!document.body.classList.contains("t-insomnie")) return;
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var main = document.querySelector("main") || document;
  // Étoiles du héro
  var hero = main.querySelector(".ihero");
  if (hero && !calm) {
    var sky = document.createElement("div"); sky.className = "istars"; sky.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 38; i++) {
      var s = document.createElement("i");
      s.style.left = (Math.random() * 100).toFixed(1) + "%"; s.style.top = (Math.random() * 100).toFixed(1) + "%";
      s.style.animationDelay = (Math.random() * 3.5).toFixed(2) + "s"; s.style.animationDuration = (2.5 + Math.random() * 3).toFixed(2) + "s";
      if (Math.random() < .3) { s.style.width = s.style.height = "3px"; }
      sky.appendChild(s);
    }
    hero.appendChild(sky);
    // Légère inclinaison de la photo selon la souris
    var ph = hero.querySelector(".ihero-photo img");
    if (ph && window.matchMedia("(hover: hover)").matches) {
      hero.addEventListener("mousemove", function (e) {
        var r = hero.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
        ph.style.transform = "perspective(1000px) rotateY(" + (x * 6).toFixed(2) + "deg) rotateX(" + (-y * 6).toFixed(2) + "deg)";
      });
      hero.addEventListener("mouseleave", function () { ph.style.transform = ""; });
    }
  }
  // Lueur qui suit la souris sur les cartes
  if (window.matchMedia("(hover: hover)").matches) {
    main.querySelectorAll(".itiles li, .istat, .ifor li, .iinfo, .iprice-card, .isteps li, .iorgs li, .irts, .ipanel").forEach(function (c) {
      c.classList.add("glow-me");
      c.addEventListener("mousemove", function (e) {
        var r = c.getBoundingClientRect();
        c.style.setProperty("--mx", (e.clientX - r.left) + "px"); c.style.setProperty("--my", (e.clientY - r.top) + "px");
      });
    });
  }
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
  var nums = main.querySelectorAll(".istat strong, .istat em");
  if (nums.length && !calm && "IntersectionObserver" in window) {
    var ioN = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { countUp(e.target); ioN.unobserve(e.target); } });
    }, { threshold: .6 });
    nums.forEach(function (n) { if (/\d/.test(n.textContent)) ioN.observe(n); });
  }
  // Parcours : l'étape active avance toute seule, la ligne se remplit ; survol/clic pour choisir
  var jr = main.querySelector(".ijourney");
  if (jr) {
    var items = [].slice.call(jr.children), cur = -1, timer = null, seen = false;
    function setOn(i) {
      cur = i;
      items.forEach(function (li, k) { li.classList.toggle("is-on", k === i); });
      jr.style.setProperty("--jp", (items.length > 1 ? i / (items.length - 1) * 100 : 100) + "%");
    }
    function play() { clearInterval(timer); if (!calm) timer = setInterval(function () { setOn((cur + 1) % items.length); }, 3200); }
    items.forEach(function (li, k) {
      li.setAttribute("tabindex", "0");
      li.addEventListener("mouseenter", function () { clearInterval(timer); setOn(k); });
      li.addEventListener("focus", function () { clearInterval(timer); setOn(k); });
      li.addEventListener("click", function () { clearInterval(timer); setOn(k); });
    });
    jr.addEventListener("mouseleave", play);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (e.isIntersecting) { if (!seen) { seen = true; setOn(0); } play(); } else clearInterval(timer);
        });
      }, { threshold: .35 }).observe(jr);
    } else setOn(0);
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
  // Barre de lecture
  var bar = document.createElement("div"); bar.className = "iprogress"; bar.setAttribute("aria-hidden", "true");
  document.body.appendChild(bar);
  var ticking = false;
  function upd() {
    var h = document.documentElement.scrollHeight - innerHeight;
    bar.style.setProperty("--p", h > 0 ? Math.min(1, scrollY / h).toFixed(4) : 0); ticking = false;
  }
  addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(upd); } }, { passive: true });
  upd();
})();
