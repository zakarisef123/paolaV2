/* HomeoMed — événements de suivi pour Google Tag Manager (GTM-NCT7SB7Q).
   À charger sur toutes les pages APRÈS consent.js. N'envoie rien lui-même :
   il pousse seulement des événements dans window.dataLayer, que GTM lit
   (et GTM ne se charge que selon le consentement géré par consent.js). */
(function () {
  "use strict";
  var dl = (window.dataLayer = window.dataLayer || []);
  function push(o) { try { dl.push(o); } catch (e) {} }

  /* 1) Formulaires « appel découverte » (tdah-appel, tcci-pretri) :
        début de formulaire = première interaction. */
  var FORMS = { "tdah-appel": "tdah", "tcci-pretri": "sommeil" };
  Object.keys(FORMS).forEach(function (name) {
    var f = document.querySelector('form[name="' + name + '"]');
    if (!f) return;
    var started = false;
    function start() {
      if (started) return; started = true;
      push({ event: "hm_decouverte_debut", form: FORMS[name] });
    }
    f.addEventListener("focusin", start);
    f.addEventListener("change", start);
  });

  /* 2) Envoi réussi : appelé par main.js juste avant la redirection vers /merci/.
        Renvoie true si la redirection est prise en charge (après envoi des balises). */
  window.hmTrackLead = function (form, thanksUrl) {
    var kind = FORMS[form.getAttribute("name")] || form.getAttribute("name") || "decouverte";
    var email = (form.querySelector('[name="email"]') || {}).value || "";
    var tel = (form.querySelector('[name="telephone"]') || {}).value || "";
    tel = tel.replace(/[^\d+]/g, "");
    if (tel && tel.charAt(0) === "0") tel = "+41" + tel.slice(1);  // format E.164 (CH)
    var done = false;
    function go() { if (done) return; done = true; if (thanksUrl) location.href = thanksUrl; }
    var gtmLoaded = !!(window.google_tag_manager && window.google_tag_manager["GTM-NCT7SB7Q"]);
    push({
      event: "hm_decouverte_envoye",
      form: kind,
      user_data: { email: email.trim().toLowerCase(), phone_number: tel },
      eventCallback: function (id) { if (!id || id === "GTM-NCT7SB7Q") go(); },
      eventTimeout: 1500
    });
    if (!gtmLoaded) go();                 // GTM absent (pas de consentement) : redirection immédiate
    else setTimeout(go, 1600);            // filet de sécurité
    return true;
  };

  /* 3) Réservation OneDoc : le widget est une iframe onedoc.ch.
        On écoute ses postMessage et on pousse l'événement déjà attendu par GTM
        (« onedoc_widget_appointment_booked »). Le format exact des messages
        OneDoc n'est pas documenté : en mode debug (?hmdebug=1) tous les
        messages OneDoc sont affichés dans la console pour ajuster le filtre. */
  var DEBUG = /[?&]hmdebug=1/.test(location.search);
  var booked = false;
  window.addEventListener("message", function (e) {
    if (!/(^|\.)onedoc\.ch$/i.test((e.origin || "").replace(/^https?:\/\//, ""))) return;
    var d = e.data, s;
    try { s = typeof d === "string" ? d : JSON.stringify(d); } catch (x) { s = String(d); }
    if (DEBUG) console.log("[hm-tracking] message OneDoc :", d);
    if (booked) return;
    if (/appointment[_\-\s]?(booked|confirmed|created)|booking[_\-\s]?(confirmed|completed|success)|rendez-vous confirm/i.test(s)) {
      booked = true;
      push({ event: "onedoc_widget_appointment_booked", onedoc_payload: s.slice(0, 500) });
    }
  });
})();
