/* Mon rendez-vous : le patient consulte son rendez-vous, peut choisir un autre créneau libre ou l'annuler
   (lien personnel reçu par e-mail ; le jeton reste dans l'adresse après « # », il n'est jamais
   envoyé au serveur web ni transmis aux autres sites). */
(function () {
  "use strict";
  var card = document.getElementById("mrdv");
  if (!card) return;
  var API = (document.documentElement.getAttribute("data-api") || "") + "/api/admin/public/rdv"; // data-api : serveur Netlify quand le site est servi par WordPress
  var DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  var MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  var MSHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  var ERR = {
    not_found: "Ce lien n’est pas valable, ou le rendez-vous est déjà passé.",
    too_many: "Trop de tentatives. Merci de réessayer dans quelques minutes.",
    network: "Connexion impossible. Vérifiez votre connexion internet, puis rechargez la page.",
    server: "Le service est momentanément indisponible. Merci de réessayer plus tard ou d’appeler le cabinet."
  };
  var STATE = {
    deadline: "Le changement d’horaire en ligne n’est plus possible moins de {h} h avant le rendez-vous. Pour toute modification, merci d’appeler le cabinet.",
    limit: "Ce rendez-vous a déjà été déplacé en ligne. Pour un nouveau changement, merci d’appeler le cabinet.",
    cancelled: "Ce rendez-vous a été annulé. Pour convenir d’un nouveau rendez-vous, merci d’appeler le cabinet.",
    past: "Ce rendez-vous est passé.",
    disabled: "Pour changer l’horaire de ce rendez-vous, merci d’appeler le cabinet."
  };
  var CSTATE = {
    deadline: "L’annulation en ligne n’est plus possible moins de {h} h avant le rendez-vous. Merci d’appeler le cabinet.",
    disabled: "Pour annuler ce rendez-vous, merci d’appeler le cabinet."
  };
  var token = (location.hash || "").replace(/^#/, "");
  var data = null, day = null, time = null, showAll = false, busy = false;

  function q(s) { return card.querySelector(s); }
  function setText(s, t) { var el = q(s); if (el) el.textContent = t; }
  function show(v) { [].forEach.call(card.querySelectorAll("[data-v]"), function (el) { el.hidden = el.getAttribute("data-v") !== v; }); }
  function dowOf(s) { return new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))).getUTCDay(); }
  function dayNum(s) { var d = +s.slice(8, 10); return d + (d === 1 ? "er" : ""); }
  function tLabel(t) { var h = +t.slice(0, 2), m = t.slice(3, 5); return h + " h" + (m === "00" ? "" : " " + m); }
  function dateLong(s) { return DAYS[dowOf(s)] + " " + dayNum(s) + " " + MONTHS[+s.slice(5, 7) - 1] + " " + s.slice(0, 4); }
  function dateNoYear(s) { return DAYS[dowOf(s)] + " " + dayNum(s) + " " + MONTHS[+s.slice(5, 7) - 1]; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function post(body) {
    return fetch(API, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok) return d;
        var e = new Error(d.error || "server");
        e.code = d.error || (r.status >= 500 ? "server" : "not_found");
        throw e;
      });
    }, function () { var e = new Error("network"); e.code = "network"; throw e; });
  }

  function fill(a, n) {
    n = n || "";
    setText("[data-when" + n + "]", cap(dateLong(a.start)) + ", " + tLabel(a.start.slice(11)) + " – " + tLabel(a.end.slice(11)));
    setText("[data-what" + n + "]", a.service || "");
    setText("[data-where" + n + "]", [a.lieuNom, a.lieuAdresse].filter(Boolean).join(", "));
    // Appel en visioconférence : lien pour rejoindre la salle (pas après une annulation)
    var w = document.querySelector("[data-where" + n + "]");
    if (w && /^https:\/\/meet\.jit\.si\/HOMEOMED-[0-9a-f]{20}$/.test(a.visio || "") && a.statut !== "annule") {
      var link = document.createElement("a");
      link.href = a.visio; link.target = "_blank"; link.rel = "noopener"; link.className = "mrdv-visio";
      link.textContent = "Rejoindre la visioconférence";
      w.appendChild(document.createTextNode(" · ")); w.appendChild(link);
    }
  }

  function load(notice) {
    if (!/^[A-Za-z0-9_-]{32}$/.test(token)) { setText("[data-err]", ERR.not_found); show("error"); return; }
    if (!data) show("loading");
    post({ t: token, action: "view" }).then(function (d) { render(d, notice); }, function (e) {
      setText("[data-err]", ERR[e.code] || ERR.server);
      show("error");
    });
  }

  function render(d, notice) {
    data = d; day = null; time = null;
    var a = d.appt;
    setText("[data-hello]", a.prenom ? "Bonjour " + a.prenom + "," : "Bonjour,");
    fill(a);
    var note = q("[data-note]"), change = q("[data-change]");
    note.hidden = !d.state;
    change.hidden = !!d.state;
    if (d.state) note.textContent = (STATE[d.state] || STATE.disabled).replace("{h}", d.delaiH || 24);
    else {
      setText("[data-until]", "Vous pouvez choisir un autre créneau libre jusqu’au " + dateNoYear(d.deadline) + " à " + tLabel(d.deadline.slice(11)) + ".");
      drawDays(notice);
    }
    var cbox = q("[data-cancel]");
    cbox.hidden = !d.canCancel;
    q("[data-cask]").hidden = false;
    q("[data-cconfirm]").hidden = true;
    q("[data-cerr]").hidden = true;
    if (d.canCancel) setText("[data-cuntil]", "Vous pouvez annuler en ligne jusqu’au " + dateNoYear(d.deadline) + " à " + tLabel(d.deadline.slice(11)) + ".");
    show("appt");
  }

  function choice(box, text, sub, onPick) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "rdvt-pick";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", "false");
    if (sub) { var s = document.createElement("small"); s.textContent = sub; b.appendChild(s); }
    var t = document.createElement("b");
    t.textContent = text;
    b.appendChild(t);
    b.addEventListener("click", function () {
      [].forEach.call(box.querySelectorAll(".rdvt-pick"), function (o) { o.setAttribute("aria-checked", o === b ? "true" : "false"); });
      onPick();
    });
    box.appendChild(b);
  }

  function drawDays(notice) {
    var box = q("[data-days]"), none = q("[data-none]"), list = data.slots || [];
    box.innerHTML = "";
    var msgs = [];
    if (notice) msgs.push(notice);
    if (!list.length) msgs.push("Aucun autre créneau n’est libre en ligne pour le moment. Merci d’appeler le cabinet pour trouver un nouvel horaire.");
    none.textContent = msgs.join(" ");
    none.hidden = !msgs.length;
    (showAll ? list : list.slice(0, 12)).forEach(function (s) {
      choice(box, +s.d.slice(8, 10) + " " + MSHORT[+s.d.slice(5, 7) - 1], DAYS[dowOf(s.d)], function () { day = s; time = null; drawTimes(); update(); });
    });
    q("[data-more]").hidden = showAll || list.length <= 12;
    box.hidden = !list.length;
    drawTimes();
    update();
  }

  function drawTimes() {
    var box = q("[data-times]");
    box.innerHTML = "";
    box.hidden = !day;
    if (day) day.t.forEach(function (t) { choice(box, tLabel(t), "", function () { time = t; update(); }); });
  }

  function update() {
    var chosen = q("[data-chosen]"), btn = q("[data-confirm]");
    q("[data-change]").classList.remove("rdvt-missing");
    chosen.textContent = "";
    if (day && time) {
      chosen.appendChild(document.createTextNode("Nouvel horaire : "));
      var b = document.createElement("strong");
      b.textContent = dateLong(day.d) + " à " + tLabel(time);
      chosen.appendChild(b);
    }
    chosen.hidden = !(day && time);
    btn.disabled = !(day && time) || busy;
  }

  function fail(text) {
    var chosen = q("[data-chosen]");
    q("[data-change]").classList.add("rdvt-missing");
    chosen.textContent = text;
    chosen.hidden = false;
  }

  q("[data-more]").addEventListener("click", function () { showAll = true; drawDays(); });
  q("[data-confirm]").addEventListener("click", function () {
    if (!day || !time || busy) return;
    var btn = q("[data-confirm]");
    busy = true;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    post({ t: token, action: "change", start: day.d + "T" + time }).then(function (r) {
      fill(r.appt, "2");
      setText("[data-done]", (r.mail && r.mail.patient ? "Une confirmation vous a été envoyée par e-mail. " : "") + "Le cabinet est prévenu du changement.");
      show("done");
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    }, function (e) {
      if (e.code === "taken") load("Ce créneau vient d’être réservé. Merci d’en choisir un autre.");
      else if (STATE[e.code]) load();
      else fail(ERR[e.code] || ERR.server);
    }).then(function () {
      busy = false;
      btn.removeAttribute("aria-busy");
      update();
    });
  });
  // Annulation : on demande une confirmation avant d'envoyer.
  q("[data-cstart]").addEventListener("click", function () {
    q("[data-cask]").hidden = true;
    q("[data-cconfirm]").hidden = false;
    q("[data-cyes]").focus();
  });
  q("[data-cno]").addEventListener("click", function () {
    q("[data-cconfirm]").hidden = true;
    q("[data-cask]").hidden = false;
    q("[data-cstart]").focus();
  });
  q("[data-cyes]").addEventListener("click", function () {
    if (busy) return;
    var yes = q("[data-cyes]"), err = q("[data-cerr]");
    busy = true;
    yes.disabled = true;
    yes.setAttribute("aria-busy", "true");
    err.hidden = true;
    post({ t: token, action: "cancel" }).then(function (r) {
      fill(r.appt, "3");
      setText("[data-cdone]", (r.mail && r.mail.patient ? "Une confirmation vous a été envoyée par e-mail. " : "") + "Le cabinet est prévenu de l’annulation.");
      show("cancelled");
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    }, function (e) {
      if (CSTATE[e.code]) { err.textContent = CSTATE[e.code].replace("{h}", (data && data.delaiH) || 24); err.hidden = false; }
      else if (STATE[e.code]) load();
      else { err.textContent = ERR[e.code] || ERR.server; err.hidden = false; }
    }).then(function () {
      busy = false;
      yes.disabled = false;
      yes.removeAttribute("aria-busy");
    });
  });
  window.addEventListener("hashchange", function () { token = (location.hash || "").replace(/^#/, ""); data = null; load(); });
  load();
})();
