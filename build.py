#!/usr/bin/env python3
"""
Générateur statique du site HOMEOMED.

Usage :  python3 build.py

- Les contenus des pages sont dans  src/pages/*.html
  La première ligne de chaque fichier est un commentaire JSON :
  <!--meta {"title": "...", "description": "...", "path": "qui-suis-je/", "nav": "about"} -->
- L'en-tête, le pied de page et les blocs réutilisables sont définis ici.
- Les pages sont générées dans le dossier racine (ex. qui-suis-je/index.html),
  avec des liens relatifs : le site fonctionne sur n'importe quel hébergeur statique.

Aucune dépendance externe (Python 3.8+).
"""
import html
import json
import math
import re
from datetime import date
from pathlib import Path
import posixpath
from html.parser import HTMLParser

from i18n import EN, PATHS, PATHS_EN2FR

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src" / "pages"
SRC_EN = ROOT / "src" / "pages-en"
SITE_URL = "https://homeomed.ch/"

PHONE = "+41 (0)21 566 18 15"
PHONE_LINK = "tel:+41215661815"
EMAIL = "secretariat@homeomed.ch"
# Agence qui a créé le site (mention en bas de chaque page)
AGENCY = "NextValue Digital"
AGENCY_URL = "https://nextvaluedigital.com/"
# Questionnaires d'appel découverte : chaque demande part par e-mail via Web3Forms (web3forms.com),
# vers l'adresse du secrétariat liée au compte Web3Forms. La clé d'accès est publique par nature
# (elle est faite pour être dans la page) : elle ne permet que d'envoyer un e-mail à cette adresse.
FORM_ENDPOINT = "https://api.web3forms.com/submit"
WEB3FORMS_KEY = "d35b592a-bdb6-42e5-86b6-1e0ad1069344"  # clé d'accès Web3Forms du formulaire « Prise de rdv Découverte »
# Adresse de l'espace admin sur le domaine du cabinet (sous-domaine relié à Netlify)
ADMIN_HOST = "admin.homeomed.ch"
WHATSAPP = "https://wa.me/41767076648"
ONEDOC = "https://onedoc.ch/fr/widget/2bf549600bbfd938215e1c9f4103cc3351c24342abb15eabe0229ff39ecb2835"
GOOGLE_REVIEWS = "https://search.google.com/local/reviews?placeid=ChIJa587Df0vjEcR69Y_1lnVHkU"
GOOGLE_WRITE_REVIEW = "https://search.google.com/local/writereview?placeid=ChIJa587Df0vjEcR69Y_1lnVHkU"
LOCALCH = "https://www.local.ch/fr/d/pully/1009/cabinet-homeomed-_5VQGv3RVnFuxaev55dr2g"  # fiche local.ch (Pully)
MAP_PULLY = "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2745.8486027979893!2d6.657421112157884!3d46.51110716286125!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x478c2ffd0d3b9f6b%3A0x451ed559d63fd6eb!2sCabinet%20HOMEOMED%20-%20Paola%20ORLANDO!5e0!3m2!1sfr!2sch!4v1752832729991!5m2!1sfr!2sch"
MAP_FRIBOURG = "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d10924.077428576657!2d7.1357336871582016!3d46.8039246!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x478e6934385efac9%3A0xbee923e2c28ae666!2sCabinet%20HOMEOMED%20Paola%20Orlando%20Hom%C3%A9opathe%20Fribourg!5e0!3m2!1sfr!2sch!4v1781771720679!5m2!1sfr!2sch"
GMAPS_PULLY = "https://maps.google.com/?cid=4980652819741660907"  # fiche Google Business Pully
GMAPS_FRIBOURG = "https://maps.google.com/?cid=13756565993613354598"  # fiche Google Business Fribourg
FACEBOOK = "https://www.facebook.com/profile.php?id=61577642218751"
INSTAGRAM = "https://www.instagram.com/paolaorlando_homeopathe/"
LINKEDIN = "https://www.linkedin.com/in/paola-orlando-560369a1/"

# Google Analytics / Google Ads / Google Tag Manager : coller ici les identifiants, ex. ["G-AB12CD34EF", "AW-123456789"].
#   G-… = Google Analytics 4 · AW-… = Google Ads · GTM-… = Google Tag Manager.
# Liste vide = aucune balise Google et aucun cookie de mesure.
# Dès qu'un identifiant est réglé, le bandeau cookies propose aussi la mesure d'audience et/ou la publicité,
# avec le mode Consentement v2 de Google ; la section Cookies des mentions légales décrit alors ces services.
GOOGLE_TAGS = ["GTM-NCT7SB7Q"]  # Google Tag Manager du compte Google Ads 504-429-1242
# Mode avancé du Consentement v2 : balises chargées avant le choix, sans cookie.
# False = mode de base, le plus prudent : rien n'est envoyé à Google avant l'accord.
GOOGLE_ADVANCED = True
# Annonces personnalisées (remarketing) : désactivées sur ce site de santé (règles de Google sur la santé,
# données sensibles). Ne passer à True qu'après avis juridique.
GOOGLE_REMARKETING = False
# Conversions améliorées : à l'envoi d'une réservation, l'e-mail et le téléphone sont transmis à Google
# (haché par Google, seulement avec l'accord « publicité ») pour mieux compter les conversions.
GOOGLE_ENHANCED = True
# Événements envoyés au dataLayer (déclencheurs « Événement personnalisé » dans Google Tag Manager) :
#   hm_rdv_onedoc        prise de rendez-vous : ouverture ou utilisation du calendrier OneDoc
#   hm_rdv_clic          clic vers la page « Prendre rendez-vous » (secondaire)
#   hm_appel_etape2      appel découverte : questionnaire rempli, passage au choix du créneau (secondaire)
#   hm_appel_decouverte  appel découverte réservé (conversion principale)
#   hm_whatsapp_urgence  clic sur WhatsApp (urgence homéopathique)
#   hm_page              à chaque page : univers (homeo, tdah, sommeil…) pour les audiences
# Sans Tag Manager, conversions Google Ads directes : {"hm_appel_decouverte": "AW-123456789/AbCdEf", …}
GOOGLE_ADS_CONVERSIONS = {}
# Pages sans balise Google : page privée du patient (lien personnel dans l'adresse). Le bandeau y reste.
GOOGLE_EXCLUDE = ("mon-rendez-vous/",)
# Bandeau cookies (assets/js/consent.js) sur toutes les pages, même sans balise Google : accord pour les
# cartes Google Maps (sinon affichées seulement au clic) et, si réglées, pour les balises Google.
# « Tout refuser » aussi simple que « Tout accepter », choix par finalité, gardé 6 mois, lien « Gérer les
# cookies » en bas de page (RGPD, directive ePrivacy, nLPD et art. 45c LTC).
COOKIE_BANNER = True
for _t in GOOGLE_TAGS:
    if not re.fullmatch(r"(G|AW|GTM)-[A-Z0-9]+", _t):
        raise SystemExit(f"GOOGLE_TAGS : « {_t} » n'est pas un identifiant Google (G-…, AW-… ou GTM-…)")
GOOGLE_ANALYTICS = any(t.startswith(("G-", "GTM-")) for t in GOOGLE_TAGS)  # mesure d'audience
GOOGLE_ADS = any(t.startswith(("AW-", "GTM-")) for t in GOOGLE_TAGS)  # publicité

# Programme Barkley® : passer à True une fois la formation ASPEDAH terminée.
# → la page TDAH est alors indexée, ajoutée au menu, au pied de page, aux tarifs, et
#   l'ancienne page /accompagnement-tdah/ est redirigée vers elle.
BARKLEY_LIVE = True
# Design « Éclat » (sobre, serif, en-tête épuré) : pas de barre du haut ni de décors dessinés
ECLAT = True
# Sommeil de l’enfant 0–3 ans et Allaitement : retirés du site pour le moment (pages en noindex,
# hors menus, pied de page, cartes et sitemap). Mettre True pour les remettre, puis python3 build.py.
PETITE_ENFANCE_LIVE = False
# Destination du bouton « Réserver mon appel découverte gratuit » (à remplacer par le lien OneDoc dédié).
APPEL_URL = "prendre-rdv/"
# Appel découverte du coaching parental TDAH/TOP : questionnaire + choix du créneau
APPEL_TDAH_URL = "accompagnement-parental/appel-decouverte/"
# Appel découverte du coaching en sommeil : même page dédiée (questionnaire + créneau)
APPEL_SOMMEIL_URL = "coaching-sommeil/appel-decouverte/"
# Émission RTS « 36,9° – Thérapie de l’insomnie : émission spéciale, un an après » (remplacer par le lien exact)
RTS_URL = "https://www.rts.ch/play/tv/recherche?query=36.9%20th%C3%A9rapie%20insomnie"

# --------------------------------------------------------------------------
# Icônes (traits 1.8px, style "line")
# --------------------------------------------------------------------------
_P = {
    "arrow": '<path d="M5 12h14M13 6l6 6-6 6"/>',
    "arrow-left": '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    "calendar": '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
    "phone": '<path d="M5 4h3.5l1.7 4.3-2.2 1.4a11 11 0 0 0 6.3 6.3l1.4-2.2L20 15.5V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    "mail": '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3.5 7l8.5 6 8.5-6"/>',
    "pin": '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    "clock": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    "check": '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    "medkit": '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M12 10.5v6M9 13.5h6"/>',
    "chevron": '<path d="M6 9l6 6 6-6"/>',
    "child": '<circle cx="12" cy="5.5" r="2.5"/><path d="M8 21v-5l-2-1 1.5-5h9L18 15l-2 1v5M10 21v-4h4v4"/>',
    "flower": '<circle cx="12" cy="12" r="2.5"/><path d="M12 9.5C10 6 10.5 3 12 3s2 3 0 6.5zM12 14.5c2 3.5 1.5 6.5 0 6.5s-2-3 0-6.5zM9.5 12C6 14 3 13.5 3 12s3-2 6.5 0zM14.5 12c3.5-2 6.5-1.5 6.5 0s-3 2-6.5 0z"/>',
    "leaf": '<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19l8-8"/>',
    "wind": '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>',
    "ribbon": '<path d="M12 3a4 4 0 0 0-4 4c0 2.5 2 5 4 7.5 2-2.5 4-5 4-7.5a4 4 0 0 0-4-4z"/><path d="M9.5 12L6 21l3-1.5L10.5 22 14.5 12"/><path d="M14.5 12L18 21l-3-1.5"/>',
    "heart": '<path d="M12 20s-7.5-4.6-9.3-9.2C1.5 7.6 3.6 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.4 0 5.5 3.1 4.3 6.3C19.5 15.4 12 20 12 20z"/>',
    "brain": '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3V4zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3V4z"/>',
    "bolt": '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
    "spark": '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
    "shield": '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    "alert": '<path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 10v4.5M12 17.5v.5"/>',
    "user": '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    "walk": '<circle cx="13" cy="4.5" r="2"/><path d="M10 21l2-6-2.5-2.5L11 8l3 3 3 1M9.5 12.5L7 14"/><path d="M14 15l2 6"/>',
    "car": '<path d="M5 17h14v-4l-2-5H7l-2 5v4z"/><circle cx="8" cy="17" r="1.8"/><circle cx="16" cy="17" r="1.8"/><path d="M5 13h14"/>',
    "bus": '<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 11h14M8 21v-3M16 21v-3"/><circle cx="8.5" cy="14.5" r=".8"/><circle cx="15.5" cy="14.5" r=".8"/>',
    "train": '<rect x="6" y="3" width="12" height="13" rx="3"/><path d="M6 10h12M9 20l-2 2M15 20l2 2M9 20h6"/><circle cx="9.5" cy="13" r=".8"/><circle cx="14.5" cy="13" r=".8"/>',
    "elevator": '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 3v18M7.5 10L9 8l1.5 2M13.5 14L15 16l1.5-2"/>',
    "video": '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3"/>',
    "cash": '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>',
    "card": '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6 15h4"/>',
    "doc": '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    "globe": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
    "book": '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H20"/>',
    "quote": '<path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/>',
    "search": '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    "steps": '<path d="M4 20h4v-4h4v-4h4V8h4"/>',
    "users": '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.4 3.5 5.2"/>',
    "moon": '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    "drop": '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    "checkbox": '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    "medkit": '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M12 10.5v6M9 13.5h6"/>',
    "plus": '<path d="M12 5v14M5 12h14"/>',
    "bed": '<path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.8"/>',
    "cloud": '<path d="M7 18a4 4 0 0 1-.6-8 5.5 5.5 0 0 1 10.7 1.5A3.3 3.3 0 0 1 17 18z"/>',
    "alarm": '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M4 5l3-2.5M20 5l-3-2.5"/>',
    "trend": '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    "pen": '<path d="M4 20h4l11-11-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    "monitor": '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    "message": '<path d="M4 5h16v11H9l-5 4z"/>',
    "gift": '<rect x="3.5" y="9" width="17" height="11" rx="1.5"/><path d="M3 9h18M12 9v11M12 9c-2-4-6-4-6-1.5S10 9 12 9zM12 9c2-4 6-4 6-1.5S14 9 12 9z"/>',
    "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
    "legs": '<path d="M9 3v7l-2 11M15 3v7l2 11"/>',
    "tv": '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M10 9.5v5l4.5-2.5z" fill="currentColor"/><path d="M8 3l4 3 4-3"/>',
    "vial": '<path d="M9 2.5h6M10 2.5v3.2L7.2 9.6A3 3 0 0 0 6.6 11.4V19a2.5 2.5 0 0 0 2.5 2.5h5.8A2.5 2.5 0 0 0 17.4 19v-7.6a3 3 0 0 0-.6-1.8L14 5.7V2.5"/><circle cx="10.5" cy="15" r="1"/><circle cx="13.6" cy="17.4" r="1"/><circle cx="13.2" cy="13" r=".9"/>',
    "repeat": '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19M16 3l3 3-3 3"/><path d="M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5M8 21l-3-3 3-3"/>',
    "bulb": '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1v.1h5v-.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z"/>',
    "rules": '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9.5 3h5v3h-5zM8.5 11h7M8.5 14.5h7M8.5 18h4"/>',
    "family": '<circle cx="8.5" cy="5.5" r="2.5"/><path d="M4 21v-5a4.5 4.5 0 0 1 9 0v5"/><circle cx="17" cy="10.5" r="2"/><path d="M14 21v-3a3 3 0 0 1 6 0v3"/>',
    "thumb": '<path d="M7 11v9H3.5v-9z"/><path d="M7 11l3.6-6.6a1.8 1.8 0 0 1 3.3 1.3L13 10h5.6a2 2 0 0 1 2 2.4l-1.4 6.1a2 2 0 0 1-2 1.5H7"/>',
    "chat": '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12.5h5"/>',
    "starboard": '<rect x="3" y="3.5" width="18" height="17" rx="2.5"/><path d="M12 7.3l1.4 2.8 3.1.4-2.3 2.1.6 3.1-2.8-1.5-2.8 1.5.6-3.1-2.3-2.1 3.1-.4z"/>',
    "storm": '<path d="M7 16.5a4 4 0 0 1-.6-8 5.5 5.5 0 0 1 10.7 1.5 3.3 3.3 0 0 1-.1 6.5"/><path d="M12.5 12.5l-2.5 4h3.5l-2.5 4.5"/>',
    "compass": '<circle cx="12" cy="12" r="9"/><path d="M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3z"/>',
    "home": '<path d="M3.5 11L12 4l8.5 7"/><path d="M5.8 9.3V20h12.4V9.3"/><path d="M10 20v-5h4v5"/>',
    "toolbox": '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M8.5 8V6a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 6v2M3 13h18M10 12v2.5h4V12"/>',
}
_SOLID = {
    "arrow-up": '<path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    "whatsapp": '<path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.7 11.7 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/>',
    "facebook": '<path fill="currentColor" d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4a21 21 0 0 0-2.3-.1c-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21h3.1z"/>',
    "instagram": '<path fill="currentColor" d="M12 7.3A4.7 4.7 0 1 0 16.7 12 4.7 4.7 0 0 0 12 7.3zm0 7.7a3 3 0 1 1 3-3 3 3 0 0 1-3 3zm4.9-8.9a1.1 1.1 0 1 0 1.1 1.1 1.1 1.1 0 0 0-1.1-1.1zM21 8.2a5.6 5.6 0 0 0-1.5-3.7A5.6 5.6 0 0 0 15.8 3C14.3 3 9.7 3 8.2 3a5.6 5.6 0 0 0-3.7 1.5A5.6 5.6 0 0 0 3 8.2C3 9.7 3 14.3 3 15.8a5.6 5.6 0 0 0 1.5 3.7A5.6 5.6 0 0 0 8.2 21c1.5.1 6.1.1 7.6 0a5.6 5.6 0 0 0 3.7-1.5 5.6 5.6 0 0 0 1.5-3.7c.1-1.5.1-6.1 0-7.6zm-2 9.3a3 3 0 0 1-1.7 1.7c-1.2.5-4 .4-5.3.4s-4.1.1-5.3-.4a3 3 0 0 1-1.7-1.7c-.5-1.2-.4-4-.4-5.3s-.1-4.1.4-5.3A3 3 0 0 1 6.7 5.2C7.9 4.7 10.7 4.8 12 4.8s4.1-.1 5.3.4A3 3 0 0 1 19 6.9c.5 1.2.4 4 .4 5.3s.1 4.1-.4 5.3z"/>',
    "linkedin": '<path fill="currentColor" d="M6.9 8.8H3.8V20h3.1V8.8zM5.3 3.8a1.8 1.8 0 1 0 1.8 1.8 1.8 1.8 0 0 0-1.8-1.8zM20 13.6c0-3-.6-5.1-4.1-5.1a3.6 3.6 0 0 0-3.2 1.8V8.8h-3V20h3.1v-5.5c0-1.5.3-2.9 2.1-2.9s1.8 1.7 1.8 3V20H20z"/>',
    "google": '<path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.4 14a6 6 0 0 1 0-3.9V7.5H3.1a10 10 0 0 0 0 9z"/><path fill="#EA4335" d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5L6.4 10C7.2 7.8 9.4 6 12 6z"/>',
}


def icon(name, cls=""):
    c = f' class="{cls}"' if cls else ""
    if name in _SOLID:
        return f'<svg{c} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{_SOLID[name]}</svg>'
    return (f'<svg{c} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
            f'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">{_P[name]}</svg>')


# --------------------------------------------------------------------------
# Univers visuel de chaque page de service (piste B « motif illustré »)
# --------------------------------------------------------------------------
# Chaque service a sa couleur et son motif dessiné. Le générateur écrit
# assets/css/themes.css ; chaque page de service reçoit la classe body « t-<thème> ».
#   c600 : couleur du texte (titres, liens, icônes) — contraste suffisant sur blanc
#   c    : couleur vive (puces, numéros)      c50/c100 : fonds clairs
#   bg   : fond du haut de page               soft : forme colorée derrière la photo
#   motif : deux icônes répétées en fond
THEMES = {
    "enfant": dict(c600="#15588E", c="#1C75BB", c50="#E9F2F9", c100="#C0D9EC", bg="#E4EFF7", soft="#B4D1E9", motif=("block", "star")),
    "femme": dict(c600="#1C75BB", c="#4D93CB", c50="#F0F6FA", c100="#C6DCEE", bg="#EAF2F9", soft="#CDE0F0", motif=("flower", "moon")),
    "orl": dict(c600="#15568B", c="#1C75BB", c50="#EAF7F8", c100="#CCEBED", bg="#E3F4F5", soft="#C1E7EA", motif=("leaf", "wind")),
    "onco": dict(c600="#1C75BB", c="#74ABD6", c50="#F0F6FB", c100="#D8E8F4", bg="#EDF4FA", soft="#CFE2F1", motif=("ribbon", "heart")),
    "tdah": dict(c600="#1C75BB", c="#6FA7D4", c50="#EEF5FA", c100="#D0E2F1", bg="#ECF4FA", soft="#C6DCEE", motif=("star", "spark")),
    "sommeil": dict(c600="#1C75BB", c="#69C3CB", c50="#F0F6FB", c100="#DAE8F4", bg="#EFF5FA", soft="#D3E4F2", motif=("moon", "star")),
    "allaitement": dict(c600="#1C75BB", c="#69C3CB", c50="#EFF5FA", c100="#CEE1F1", bg="#E6F0F7", soft="#BFD8EC", motif=("drop", "heart")),
    "autres": dict(c600="#1C75BB", c="#1C75BB", c50="#E7F6F7", c100="#D2EDEF", bg="#E9F6F7", soft="#CCEBED", motif=("leaf", "spark")),
    "insomnie": dict(c600="#1C75BB", c="#69C3CB", c50="#EEF8F9", c100="#D3EEF0", bg="#E4F4F6", soft="#CAEAED", motif=("star", "moon")),
}
# Page (adresse française) → thème ; la version anglaise suit automatiquement.
PAGE_THEMES = {
    "accompagnement-parental/sommeil-enfant-0-3-ans/": "sommeil",
    "accompagnement-parental/allaitement/": "allaitement",
    "accompagnement-parental/appel-decouverte/": "rdvtdah",
    "coaching-sommeil/appel-decouverte/": "rdvtdah",
    "mon-rendez-vous/": "rdvtdah",
    "homeopathie/": "homeo",
    "coaching-sommeil/": "insomnie",
    "accompagnement-parental/": "barkley",
    "tarifs-remboursements/": "tarifs",
    "qui-suis-je/": "about",
    "cabinet-pully/": "about",
    "cabinet-fribourg/": "about",
    "faq/": "about",
    "blog/": "about",
}
# Tuiles et cartes (accueil, page pivot) : même univers que la page de destination
CARD_THEMES = {**PAGE_THEMES, "homeopathie/#complementaires": "autres"}
_EXTRA_MOTIFS = {
    "star": '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
    "block": '<rect x="4" y="4" width="7" height="7" rx="2"/><circle cx="16.5" cy="16.5" r="3.5"/><path d="M15 4l4 7h-8z"/>',
}


def _motif_uri(motif, color, opacity):
    from urllib.parse import quote
    a, b = (_EXTRA_MOTIFS.get(m) or _P[m] for m in motif)
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">'
           f'<g fill="none" stroke="{color}" stroke-opacity="{opacity}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'
           f'<g transform="translate(8 6) rotate(-12 15 15) scale(1.3)">{a}</g>'
           f'<g transform="translate(56 54) rotate(10 12 12)">{b}</g></g></svg>')
    return 'url("data:image/svg+xml,' + quote(svg, safe="=:/ ") + '")'


def themes_css():
    check = ("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' "
             "stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E")
    out = ["/* Généré par build.py (THEMES) — ne pas modifier à la main. */"]
    for k, t in THEMES.items():
        out.append(f"""body.t-{k} main {{ --teal: {t['c']}; --teal-600: {t['c600']}; --teal-50: {t['c50']}; --teal-100: {t['c100']};
  --t-bg: {t['bg']}; --t-soft: {t['soft']}; --t-pat: {_motif_uri(t['motif'], t['c600'], .13)}; --t-pat-light: {_motif_uri(t['motif'], '#ffffff', .07)}; }}""")
    for k, t in THEMES.items():
        out.append(f""".th-{k} {{ --th-c600: {t['c600']}; --th-c: {t['c']}; --th-50: {t['c50']}; --th-100: {t['c100']}; --th-bg: {t['bg']}; --th-pat: {_motif_uri(t['motif'], t['c600'], .14)}; }}""")
    out.append(f"""
/* Tuiles de l'accueil et cartes de la page pivot : couleur + motif du service */
.svc-tile[class*="th-"], .parent-card[class*="th-"] {{ border-color: var(--th-100); }}
.svc-tile[class*="th-"]:hover, a.parent-card[class*="th-"]:hover {{ border-color: var(--th-c); }}
.svc-tile[class*="th-"] .svc-tile-body, .parent-card[class*="th-"] .pc-body {{ background-color: var(--th-bg); background-image: var(--th-pat); background-size: 84px 84px; }}
.svc-tile[class*="th-"] .svc-tile-img, .parent-card[class*="th-"] .pc-img {{ border-bottom: 4px solid var(--th-c); }}
.svc-tile[class*="th-"] h3 svg, .svc-tile[class*="th-"] .preview-link, .parent-card[class*="th-"] .preview-link, .parent-card[class*="th-"] .eyebrow {{ color: var(--th-c600); }}
.svc-tile[class*="th-"] .svc-uni {{ color: var(--th-c600); }}
.svc-tile[class*="th-"] .svc-chips a {{ background: #fff; border: 1px solid var(--th-100); }}
.svc-tile[class*="th-"] .svc-chips a:hover {{ background: var(--th-c600); border-color: var(--th-c600); color: #fff; }}

/* Haut de page : fond teinté + motif dessiné + forme colorée derrière la photo */
body[class*="t-"] main .page-hero {{ background-color: var(--t-bg); background-image: var(--t-pat); background-size: 96px 96px; isolation: isolate; }}
body[class*="t-"] main .page-hero::before {{ display: none; }}
@media (max-width: 760px) {{ body[class*="t-"] main .page-hero {{ background-size: 132px 132px; }} }}
body[class*="t-"] main .page-hero::after {{ content: ""; position: absolute; z-index: -1; right: 4%; bottom: -90px; width: min(460px, 60vw); height: min(460px, 60vw); border-radius: 42% 58% 55% 45% / 48% 42% 58% 52%; background: var(--t-soft); }}
body[class*="t-"] main .page-hero-img.arch {{ border-radius: 28px; border: 6px solid #fff; transform: rotate(1.6deg); box-shadow: 0 18px 40px rgba(16, 50, 74, .16); }}
body[class*="t-"] main .page-hero .eyebrow {{ color: var(--teal-600); }}
/* Sections foncées et bandeau final : motif clair discret */
body[class*="t-"] main .bg-ink, body[class*="t-"] main .cta-band {{ background-image: var(--t-pat-light); background-size: 96px 96px; }}
body[class*="t-"] main .bg-ink .eyebrow, body[class*="t-"] main .bg-ink .step::before {{ color: var(--teal-100); }}
body[class*="t-"] main .cta-band::before {{ background: radial-gradient(closest-side, color-mix(in srgb, var(--teal) 55%, transparent), transparent); }}
/* Puces « coche » à la couleur du service */
body[class*="t-"] main .checklist li::before {{ background-image: none; }}
body[class*="t-"] main .checklist li::after {{ content: ""; position: absolute; left: 0; top: .2em; width: 22px; height: 22px;
  background: var(--teal-600); -webkit-mask: url("{check}") center / 13px no-repeat; mask: url("{check}") center / 13px no-repeat; }}
body[class*="t-"] main .bg-ink .checklist li::before {{ background-color: rgba(255, 255, 255, .12); }}
body[class*="t-"] main .bg-ink .checklist li::after {{ background: var(--teal-100); }}
/* Encadrés et blocs clairs teintés */
body[class*="t-"] main .help-box, body[class*="t-"] main .card.soft, body[class*="t-"] main .sessions li {{ background-color: var(--teal-50); border-color: var(--teal-100); }}
body[class*="t-"] main .faq details[open] summary {{ color: var(--teal-600); }}
body[class*="t-"] main .btn-primary {{ --bg: var(--teal-600); }}
body[class*="t-"] main .btn-primary:hover {{ --bg: var(--ink); }}
""")
    return "\n".join(out)


# --------------------------------------------------------------------------
# Décors des hauts de page « univers » (purement décoratifs, aria-hidden)
# --------------------------------------------------------------------------
_STAR = '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>'


def _night_stars(n, w, h, seed):
    import random
    rnd = random.Random(seed)
    out = []
    for _ in range(n):
        r = 2.2 if rnd.random() < .12 else 1.1
        out.append(f'<circle cx="{rnd.uniform(0, w):.0f}" cy="{rnd.uniform(0, h):.0f}" r="{r}" opacity="{rnd.uniform(.25, .95):.2f}"/>')
    return "".join(out)


def deco(key):
    if key == "enfant":
        return f"""<div class="deco u-dots" aria-hidden="true"></div><div class="deco u-sun" aria-hidden="true"></div>
<svg class="deco u-squiggle" viewBox="0 0 120 60" aria-hidden="true"><path d="M10 40 Q25 10 45 35 T85 30 T115 25" fill="none" stroke="#1C75BB" stroke-width="4" stroke-linecap="round"/></svg>
<svg class="deco u-star1" viewBox="0 0 24 24" aria-hidden="true" fill="#6BA5D3">{_STAR}</svg>
<svg class="deco u-star2" viewBox="0 0 24 24" aria-hidden="true" fill="#1C75BB">{_STAR}</svg>"""
    if key == "femme":
        return '<div class="deco u-ring1" aria-hidden="true"></div><div class="deco u-ring2" aria-hidden="true"></div>'
    if key == "orl":
        return """<svg class="deco u-euca" viewBox="0 0 400 400" fill="none" stroke="#69C3CB" stroke-width="1.4" aria-hidden="true"><path d="M380 20 C300 120 260 220 120 380"/><path d="M330 90c-50-10-80 10-90 40 45 15 80-5 90-40z"/><path d="M300 150c40-30 80-25 95 0-35 30-75 25-95 0z"/><path d="M260 200c-50-5-80 20-85 50 45 10 80-15 85-50z"/><path d="M230 260c40-30 80-25 95 0-35 30-75 25-95 0z"/><path d="M190 310c-50-5-80 20-85 50 45 10 80-15 85-50z"/></svg>
<svg class="deco u-euca2" viewBox="0 0 400 400" fill="none" stroke="#69C3CB" stroke-width="1.4" aria-hidden="true"><path d="M20 380 C100 280 140 180 280 20"/><path d="M70 310c50 10 80-10 90-40-45-15-80 5-90 40z"/><path d="M100 250c-40 30-80 25-95 0 35-30 75-25 95 0z"/><path d="M140 200c50 5 80-20 85-50-45-10-80 15-85 50z"/></svg>"""
    if key == "tdah":
        return ""
    if key == "sommeil":
        return f"""<svg class="deco u-mobile" viewBox="0 0 480 160" fill="none" stroke="#fff" stroke-width="1.5" aria-hidden="true"><path d="M40 20H440"/><path d="M90 20v60M200 20v90M310 20v50M410 20v80"/><g fill="#BCD6EB" stroke="none"><g transform="translate(78 76)">{_STAR}</g><path d="M318 70a14 14 0 1 1-16 16 11 11 0 0 0 16-16z"/><g transform="translate(398 76)">{_STAR}</g></g><g fill="#fff" stroke="none"><ellipse cx="200" cy="120" rx="22" ry="12"/><ellipse cx="188" cy="113" rx="12" ry="10"/></g></svg>
<div class="deco u-cloud c1" aria-hidden="true"></div><div class="deco u-cloud c2" aria-hidden="true"></div><div class="deco u-cloud c3" aria-hidden="true"></div><div class="deco u-cloud c4" aria-hidden="true"></div>
<svg class="deco u-sky" viewBox="0 0 1280 400" preserveAspectRatio="xMidYMid slice" fill="#fff" aria-hidden="true">{_night_stars(40, 1280, 400, 6)}</svg>"""
    if key == "allaitement":
        return '<div class="deco u-blob1" aria-hidden="true"></div><div class="deco u-blob2" aria-hidden="true"></div>'
    if key == "insomnie":
        return f'<svg class="deco u-sky" viewBox="0 0 1280 700" preserveAspectRatio="xMidYMid slice" fill="#D8E7F3" aria-hidden="true">{_night_stars(110, 1280, 700, 8)}</svg>'
    return ""


def drop_crown():
    """Couronne de gouttes autour de la photo (Allaitement)."""
    d = '<path d="M280 4s14 15 14 26a14 14 0 0 1-28 0c0-11 14-26 14-26z"/>'
    uses = "".join(f'<g transform="rotate({a} 280 280)" opacity="{.85 if a % 60 == 0 else .55}">{d}</g>' for a in range(0, 360, 30))
    return f'<svg class="u-crown" viewBox="0 0 560 560" fill="#77ACD7" aria-hidden="true">{uses}</svg>'


# --------------------------------------------------------------------------
# Avis Google (textes d'origine)
# --------------------------------------------------------------------------
REVIEWS = [
    ("Nicole Klaus", "Oncologie", "onco", "il y a 1 an", "Madame Paola Orlando, homéopathe, me suit depuis plusieurs années. Au mois de février de cette année 2025, on m’a diagnostiqué un cancer du sein. Madame Orlando a dressé un protocole précis et essentiel ciblé sur mon cancer. Au fur et à mesure que j’avance dans un traitement chimiothérapeutique, elle réadapte mon protocole afin que les médicaments qu’elle me prescrit correspondent à l’état sans cesse en mouvement de mon corps physique mais aussi de mon état psychique. Sur ce parcours, Madame Orlando ne m’a jamais dissuadée de suivre le protocole allopathique classique ; au contraire, elle m’y a encouragée et continue de le faire. Aujourd’hui je tiens vraiment et de tout mon cœur à remercier Madame Orlando de son professionnalisme, de ses formidables compétences, mais aussi de sa disponibilité, de sa générosité d’écoute, de son attention profonde et sincère. Elle est passionnée par son métier."),
    ("Isabelle Blatter", "Enfant", "enfant", "il y a 10 mois", "Arrivée chez Madame Orlando tout par hasard et on dit : le hasard fait bien les choses. Je ne peux que confirmer cela. J’ai été curieuse de voir ce que l’homéopathie pourrait apporter à notre fille de 7 ans. Madame Orlando s’est montrée très à l’écoute, toujours disponible et très professionnelle. On connaît tous l’arnica ;-), mais l’homéopathie est bien plus complexe que cela, surtout personnalisée pour chacun d’entre nous et EFFICACE ! Enfin, une adresse que je vais précieusement garder. Merci Madame Orlando d’être d’une bienveillance rare et de vos conseils !"),
    ("Julian S.", "Enfant", "enfant", "il y a 11 mois", "Paola est une femme bienveillante, à l’écoute, passionnée et investie. Très à l’aise avec les enfants, elle permet un complément parfait au suivi pédiatrique. Très disponible et prenant son travail très à cœur, je ne peux que la recommander !"),
    ("Solene Montloin", "Stress & angoisses", "stress", "il y a 11 mois", "Paola Orlando me suit depuis 1 an et demi maintenant et je vois une nette amélioration sur mes angoisses et mon stress, qui étaient très présents. Elle est très à l’écoute et prend son rôle à cœur. Elle trouve le traitement parfait pour chaque besoin. Je la recommande vivement."),
    ("Mallika Nadesan", "Bébé prématuré", "enfant", "il y a 12 mois", "Mme Orlando a pris en charge la santé de mon bébé, un grand prématuré né à 29 semaines, avec beaucoup de bienveillance, d’écoute et de sérieux. Elle a su le guérir de maux de ventre, dont il souffrait depuis la naissance. Aussi, je vous recommande sincèrement cette homéopathe solaire et intelligente."),
    ("Sophie Castex", "Oncologie", "onco", "il y a 12 mois", "J’ai eu la grande chance d’être suivie par Mme Orlando Paola avant de devoir débuter une chimiothérapie. Cet accompagnement (sur la base d’une anamnèse complète et détaillée de votre parcours de santé et votre vécu) a fait pour moi toute la différence et m’a permis de traverser cette étape sans les effets secondaires connus tels les nausées/vomissements, paresthésies etc… de ce traitement lourd. Ça a été pour moi un accompagnement important et efficace que je conseille vivement ! Et dès le premier moment, vous savez que vous avez affaire à quelqu’un d’extrêmement professionnelle, consciencieuse et humaine."),
    ("Laurianne Demarliere", "Santé de la femme", "femme", "il y a 1 an", "Une praticienne exceptionnelle, à l’écoute et bienveillante. Elle prend vraiment le temps de comprendre, sans jugement, avec une grande humanité. Ses conseils m’ont énormément aidée à retrouver un équilibre dans ma santé de femme. Je la recommande du fond du cœur. Merci à vous Paola !!!"),
    ("Cécile Theumann", "Adulte", "adulte", "il y a 5 ans", "J’ai beaucoup apprécié la grande écoute de Paola, et son empathie. Elle cherche tous les détails auxquels on ne penserait pas dans une approche globale du problème, qui s’est avéré dans mon cas très utile et bénéfique. Mille mercis Paola, je vais vraiment mieux."),
    ("Hardy Virdee", "Adulte", "adulte", "il y a 5 ans", "Paola est vraiment professionnelle. Elle a écouté attentivement mes besoins et a abordé mon problème dans sa globalité, en examinant tous les détails de ma vie, ce qui m’a aidée à trouver la solution la plus adaptée à mes besoins. Merci beaucoup, Paola."),
]


REVIEW_FILTERS = [("all", "Tous"), ("enfant", "Enfant & bébé"), ("femme", "Femme"), ("onco", "Oncologie"),
                  ("stress", "Stress & émotions"), ("adulte", "Adulte")]


def review_card(name, tag, cat, when, text):
    initials = "".join(p[0] for p in name.replace(".", "").split()[:2]).upper()
    if len(text) > 330:
        cut = text.rfind(". ", 0, 300) + 1 or 300
        body = (f"<p>{text[:cut]}</p><details><summary>Lire la suite</summary><p>{text[cut:].strip()}</p></details>")
    else:
        body = f"<p>{text}</p>"
    return f"""<article class="review" data-cat="{cat}">
  <span class="rev-tag">{tag}</span>
  <div class="stars" aria-label="5 étoiles sur 5">★★★★★</div>
  {body}
  <div class="who"><span class="avatar" aria-hidden="true">{initials}</span><div><strong>{name}</strong><span>Avis Google · {when}</span></div></div>
</article>"""


def reviews_block():
    # Avis Google : défilement continu à l'infini (la liste est doublée pour boucler sans saut)
    cards = "\n".join(review_card(*r) for r in REVIEWS)
    return f"""<section class="section bg-sand reviews-loop" aria-labelledby="avis-title">
  <div class="container">
    <div class="reviews-head">
      <div>
        <span class="eyebrow">Témoignages</span>
        <h2 id="avis-title" class="mb-0">Ce que disent mes patients</h2>
      </div>
      <a class="rating-box" href="{GOOGLE_REVIEWS}" target="_blank" rel="noopener" style="text-decoration:none">
        {icon("google", "g-logo")}
        <span class="score">4.9</span>
        <span class="meta"><span class="stars">★★★★★</span><br>Basé sur 17 avis Google</span>
      </a>
    </div>
    <p class="rev-note small muted">Avis publiés en français sur Google.</p>
  </div>
  <div class="rev-marquee" aria-label="Avis de patients">
    <div class="rev-track">
{cards}
      <div class="rev-dup" aria-hidden="true" inert>
{cards}
      </div>
    </div>
  </div>
  <div class="container">
    <p class="center mt-1"><a class="btn btn-ghost btn-sm" href="{GOOGLE_REVIEWS}" target="_blank" rel="noopener">{icon("google")}Voir les 17 avis Google</a> <a class="small muted" style="margin-left:12px" href="{GOOGLE_WRITE_REVIEW}" target="_blank" rel="noopener">Donner votre avis</a></p>
  </div>
</section>"""


# --------------------------------------------------------------------------
# Blocs réutilisables
# --------------------------------------------------------------------------
def rdv_btn(root, label="Je prends rendez-vous", cls="btn btn-primary"):
    return f'<a class="{cls}" href="{root}prendre-rdv/">{icon("calendar")}{label}</a>'


def hours_list():
    rows = [("Lundi", "<span class='nw'>9h – 12h</span> / <span class='nw'>13h30 – 16h30</span>"), ("Mardi", "<span class='nw'>8h – 12h</span> / <span class='nw'>13h30 – 19h</span>"),
            ("Mercredi", "<span class='nw'>8h – 12h30</span> / <span class='nw'>13h30 – 19h</span>"), ("Jeudi", "<span class='nw'>8h – 12h</span> / <span class='nw'>13h30 – 19h</span>"),
            ("Vendredi", "<span class='nw'>8h – 13h</span>"),
            ("Samedi", None), ("Dimanche", None)]
    out = []
    for d, h in rows:
        out.append(f'<li><span>{d}</span><span>{h}</span></li>' if h else
                   f'<li class="closed"><span>{d}</span><span>Fermé</span></li>')
    return '<ul class="hours">' + "".join(out) + "</ul>"


def emblem_img(root, cls=""):
    """Caducée à l'anneau (aux couleurs du logo), purement décoratif."""
    c = f' class="{cls}"' if cls else ""
    return f'<img{c} src="{root}assets/img/emblem.webp" alt="" width="164" height="240" loading="lazy" aria-hidden="true">'


def cta_band(root, title="Et si on commençait&nbsp;?",
             text="La première consultation permet de poser les bases d’un suivi structuré et individualisé. Je vous reçois à Pully/Lausanne et un jeudi par mois à Fribourg."):
    # Même bandeau que « Et si on commençait ? » en bas de l'accueil.
    return f"""<section class="meetband">
  <div class="container narrow center">
    <span class="meetband-emblem">{emblem_img(root)}</span>
    <h2>{title}</h2>
    <p>{text}</p>
    <div class="btn-row center">
      {rdv_btn(root, "Prendre rendez-vous", "btn btn-light btn-lg")}
    </div>
  </div>
</section>"""


def contact_block(root):
    return f"""<section class="section bg-white" aria-labelledby="contact-title">
  <div class="container">
    <div class="section-head">
      <span class="eyebrow center">Contact</span>
      <h2 id="contact-title">Comment me contacter&nbsp;?</h2>
      <p>Prise de rendez-vous en ligne 24h/24, par téléphone ou par e-mail. Si je suis en consultation, laissez un message&nbsp;: je vous rappelle dès que possible.</p>
    </div>
    <div class="contact-grid">
      <div class="contact-item reveal">
        <div class="icon-badge">{icon("phone")}</div>
        <h3>Téléphone</h3>
        <p><a href="{PHONE_LINK}">{PHONE}</a></p>
      </div>
      <div class="contact-item reveal d1">
        <div class="icon-badge">{icon("mail")}</div>
        <h3>E-mail</h3>
        <p><a href="mailto:{EMAIL}">{EMAIL}</a></p>
      </div>
      <div class="contact-item reveal d2">
        <div class="icon-badge">{icon("pin")}</div>
        <h3>Cabinets</h3>
        <p><a href="{root}cabinet-pully/">Place Neuve 1, 1009 Pully</a><br><a href="{root}cabinet-fribourg/">Centre ITS – Rue de la Banque 4, 1700 Fribourg</a></p>
      </div>
      <div class="contact-item reveal d3">
        <div class="icon-badge">{icon("clock")}</div>
        <h3>Horaires</h3>
        <p class="hours-head"><strong>Pully</strong></p>
        <ul class="hours hours-mini">
          <li><span>lun</span><span><span class="nw">9h – 12h</span> / <span class="nw">13h30 – 16h30</span></span></li>
          <li><span>mar, jeu</span><span><span class="nw">8h – 12h</span> / <span class="nw">13h30 – 19h</span></span></li>
          <li><span>mer</span><span><span class="nw">8h – 12h30</span> / <span class="nw">13h30 – 19h</span></span></li>
          <li><span>ven</span><span><span class="nw">8h – 13h</span></span></li>
        </ul>
        <p class="hours-head"><strong>Fribourg</strong> · 2e jeudi du mois</p>
        <ul class="hours hours-mini">
          <li><span>jeu</span><span><span class="nw">9h – 12h</span> / <span class="nw">13h30 – 18h</span></span></li>
        </ul>
        <p class="muted">Sur rendez-vous uniquement</p>
      </div>
    </div>
  </div>
</section>"""


def disclaimer(kind="all"):
    text = {
        "all": "L’homéopathie est une médecine complémentaire&nbsp;: elle ne remplace pas les traitements médicaux prescrits. Le coaching parental est un accompagnement éducatif destiné aux parents&nbsp;; il ne pose pas de diagnostic. Le coaching en sommeil est un accompagnement structuré de l’insomnie&nbsp;; il ne remplace pas un avis médical. En cas de doute ou d’urgence, contactez votre médecin ou votre pédiatre.",
        "parent": "Cet accompagnement est éducatif et destiné aux parents. Il ne pose aucun diagnostic, ne relève pas de la psychothérapie et ne remplace pas le suivi par votre pédiatre, votre sage-femme, un pédopsychiatre ou un psychologue. En cas de doute ou d’urgence, contactez votre professionnel de santé.",
        "insomnie": "Le coaching sommeil est un accompagnement éducatif. Il ne pose pas de diagnostic, n’est pas une psychothérapie et ne remplace pas le suivi de votre médecin. En cas de doute ou d’urgence, contactez votre médecin.",
    }[kind]
    return f"""<div class="disclaimer">{icon("info")}<div><strong>Informations importantes.</strong> {text}</div></div>"""


# --------------------------------------------------------------------------
# Trois univers sous une marque ombrelle (HOMEOMED · Paola Orlando)
# --------------------------------------------------------------------------
# Chaque univers parle à son public : le visiteur « coaching parental » ne doit
# jamais avoir l'impression d'être sur un site d'homéopathie, et inversement.
UNIVERSES = {
    "homeo": dict(label="Homéopathie", path="homeopathie/", icon="leaf", img="hero-granules.webp", pos="50% 50%",
                  tagline="Homéopathie classique",
                  desc="Une homéopathie classique, précise et structurée pour l’enfant, la femme et l’adulte, en complément de votre suivi médical.",
                  card="Enfant, femme, ORL, allergies, peau, soins de support en oncologie.",
                  cta="Découvrir l’homéopathie"),
    "parent": dict(label="Coaching parental", path="accompagnement-parental/", icon="users", img="parental-hero.webp", pos="50% 40%",
                   tagline="Pour les parents",
                   desc=("Des outils concrets pour apaiser le quotidien avec votre enfant&nbsp;: TDAH et opposition, sommeil du tout-petit, allaitement." if PETITE_ENFANCE_LIVE else "Des outils concrets pour apaiser le quotidien avec votre enfant&nbsp;: TDAH et opposition, selon la méthode Barkley®."),
                   card="Des outils concrets pour apaiser le quotidien avec votre enfant.",
                   cta="Découvrir le coaching parental"),
    "insomnie": dict(label="Coaching en sommeil", path="coaching-sommeil/", icon="moon", img="insomnie.webp", pos="40% 35%",
                     tagline="Pour les adultes",
                     desc="Une méthode brève et structurée pour retrouver des nuits réparatrices.",
                     card="Une méthode brève et structurée pour retrouver des nuits réparatrices.",
                     cta="Découvrir le coaching en sommeil"),
}

# Catalogue des services : source unique pour le menu, l'accueil et le pied de page.
# Chaque service : univers, page, libellés, description, icône, image, sous-services
# (ancres dans la page ou autres pages) et services liés (toujours dans le même univers).
_ALL_SERVICES = [
    dict(uni="homeo", path="homeopathie/#enfant-adolescent", short="Enfant & Ado", title="Bébé, enfant & adolescent", icon="child",
         img="spec-enfant.webp", pos="50% 30%", panel_img="enfant-enfants.webp", panel_pos="50% 30%", tagline="Dès la naissance, jusqu’à 18 ans",
         desc="Otites à répétition, sommeil, digestion, eczéma, dentition, comportement, acné et troubles hormonaux de l’ado.",
         subs=[("Nouveau-né & bébé", "#bebe", "Coliques, reflux, sommeil, dentition"),
               ("Enfant", "#enfant", "ORL, peau, sommeil, digestion, concentration"),
               ("Adolescent", "#ado", "Acné, allergies, cycles, fatigue, émotions"),
               ("Questions fréquentes", "#faq-enfant", "")],
         related=[("Article : TDAH & homéopathie", "tdah-homeopathie-accompagnement-individualise/"), ("ORL, allergies, peau", "homeopathie/#orl")]),
    dict(uni="homeo", path="homeopathie/#feminin", short="Femme & hormones", title="Équilibre féminin & hormonal", icon="flower",
         img="spec-femme.webp", pos="50% 35%", panel_pos="50% 30%", tagline="Toutes les étapes de la vie hormonale",
         desc="Cycles douloureux, SOPK, endométriose, fertilité, grossesse, post-partum, ménopause, thyroïde.",
         subs=[("Cycles & douleurs menstruelles", "#cycles", "Règles douloureuses, SPM, cycles irréguliers"),
               ("SOPK & endométriose", "#sopk", "Douleurs pelviennes, cycles longs"),
               ("Fertilité & désir de grossesse", "#fertilite", "Projet bébé, PMA, stimulation"),
               ("Grossesse & post-partum", "#grossesse", "Nausées, accouchement, baby-blues"),
               ("Préménopause & ménopause", "#menopause", "Bouffées de chaleur, sommeil, humeur"),
               ("Thyroïde & métabolisme", "#thyroide", "Hypo/hyperthyroïdie, poids, fatigue")],
         related=[("Bébé, enfant & adolescent", "homeopathie/#enfant-adolescent")]),
    dict(uni="homeo", path="homeopathie/#orl", short="ORL · Allergies · Peau", title="ORL, allergies, peau", icon="wind",
         img="spec-orl.webp", pos="50% 50%", panel_img="orl-allergies.webp", panel_pos="50% 35%", tagline="Chez l’enfant et l’adulte",
         desc="Eczéma, psoriasis, urticaire, rhume des foins, asthme, otites, sinusites.",
         subs=[("Peau : eczéma, psoriasis, urticaire", "#peau", "Démangeaisons, poussées, sommeil perturbé"),
               ("Allergies saisonnières", "#allergies", "Pollen, acariens, animaux, conjonctivites"),
               ("Infections ORL à répétition", "#infections-orl", "Otites, angines, sinusites, rhinites"),
               ("Asthme & troubles respiratoires", "#asthme", "Toux nocturne, essoufflement"),
               ("Questions fréquentes", "#faq-orl", "")],
         related=[("Bébé, enfant & adolescent", "homeopathie/#enfant-adolescent")]),
    dict(uni="homeo", path="homeopathie/#oncologie", short="Oncologie", title="Soins de support en oncologie", icon="ribbon",
         img="spec-onco.webp", pos="50% 45%", tagline="En complément de l’équipe médicale",
         desc="Pendant et après les traitements contre le cancer, pour mieux traverser les effets secondaires.",
         subs=[("Pendant les traitements", "#pendant", "Chimio, radio, hormonothérapie, immunothérapie"),
               ("Après les traitements", "#apres", "Récupération, énergie, retour au quotidien"),
               ("Formations & recherche", "#formations", "Gustave Roussy, SHISSO, publications"),
               ("Questions fréquentes", "#faq-onco", "")],
         related=[("Mon histoire : mon papa, mon héros", "soin-de-support-en-oncologie-histoire-personnelle/")]),
    dict(uni="homeo", path="homeopathie/#complementaires", short="Autres troubles", title="Autres accompagnements", icon="bolt",
         img="famille.webp", pos="50% 35%", tagline="Chronique, neurologique, urgences",
         desc="Fatigue et stress chroniques, troubles digestifs, migraines, vertiges, urgences homéopathiques.",
         subs=[("Déséquilibres métaboliques chroniques", "", "Fatigue, stress, digestion, auto-immunité"),
               ("Troubles neurologiques", "", "Migraines, vertiges, tremblements"),
               ("Urgences homéopathiques", "", "Fièvre, otites, cystites, gastro, toux")],
         related=[("Toutes mes spécialités", "homeopathie/"), ("Tarifs : urgence homéo", "tarifs-remboursements/")]),
    dict(uni="parent", draft="barkley", path="accompagnement-parental/", short="TDAH/TOP – Barkley®", title="TDAH/TOP – Méthode Barkley®", icon="users", new=True,
         img="tdah-hero.webp", pos="50% 30%", tagline="Programme pour les parents · 8 à 10 séances",
         desc="Un programme structuré pour retrouver du calme à la maison et une relation plus sereine avec votre enfant.",
         subs=[("La méthode Barkley®", "#methode", "Un coaching parental reconnu, pas à pas"),
               ("Parcours & 8 à 10 séances", "#parcours", "Appel découverte, 8 à 10 séances, séance bonus à 6 mois"),
               ("Infos pratiques & tarif", "#infos", "Pully, Fribourg ou visio · 1re séance CHF 160.–"),
               ("Questions fréquentes", "#faq", "")],
         sub_icons=["users", "steps", "info", "message"],
         related=[("Sommeil de l’enfant 0–3 ans", "accompagnement-parental/sommeil-enfant-0-3-ans/")]),
    dict(uni="parent", hidden="petite-enfance", path="accompagnement-parental/sommeil-enfant-0-3-ans/", short="Sommeil 0–3 ans", title="Sommeil de l’enfant 0–3 ans", icon="moon", new=True,
         img="sommeil-enfant.webp", pos="50% 45%", tagline="Des nuits plus douces pour toute la famille",
         desc="Réveils nocturnes, endormissement difficile, rituels du coucher&nbsp;: des repères adaptés à l’âge de votre tout-petit.",
         subs=[("Vous vous reconnaissez ?", "#situations", "Réveils, endormissement, siestes"),
               ("Comment je vous accompagne", "#accompagnement", "Bilan, plan sur mesure, suivi"),
               ("Questions fréquentes", "#faq", "")],
         related=[("Allaitement", "accompagnement-parental/allaitement/")]),
    dict(uni="parent", hidden="petite-enfance", path="accompagnement-parental/allaitement/", short="Allaitement", title="Allaitement", icon="heart", new=True,
         img="allaitement.webp", pos="50% 35%", tagline="Soutien aux mamans",
         desc="Douleurs, tétées difficiles, inquiétudes sur la production de lait, reprise du travail, sevrage&nbsp;: un soutien concret et sans jugement.",
         subs=[("Vous vous reconnaissez ?", "#situations", "Douleurs, tétées, production de lait"),
               ("Comment je vous accompagne", "#accompagnement", "Écoute, repères concrets, suivi"),
               ("Questions fréquentes", "#faq", "")],
         related=[("Sommeil de l’enfant 0–3 ans", "accompagnement-parental/sommeil-enfant-0-3-ans/")]),
    dict(uni="insomnie", path="coaching-sommeil/", short="Coaching en sommeil", title="Coaching en sommeil", icon="moon", new=True,
         img="insomnie.webp", pos="40% 35%", tagline="Programme pour les adultes · 6 à 8 séances",
         desc="Endormissement difficile, réveils nocturnes&nbsp;: retrouver des nuits réparatrices durablement.",
         subs=[("Pour qui ?", "#pour-qui", "Insomnie, réveils nocturnes, fatigue"),
               ("La méthode en 3 étapes", "#methode", "Évaluer, ajuster, apaiser le mental"),
               ("Questions fréquentes", "#faq", "")],
         sub_icons=["users", "steps", "info"],
         sub_desc={"#faq": "Nombre de séances, somnifères, causes médicales"},
         related=[]),
]
SERVICES = [s for s in _ALL_SERVICES if (not s.get("draft") or BARKLEY_LIVE) and (not s.get("hidden") or PETITE_ENFANCE_LIVE)]
if not BARKLEY_LIVE:
    # Tant que le programme Barkley® n'est pas publié, l'ancienne page TDAH reste accessible depuis l'enfant.
    SERVICES[0]["related"].insert(0, ("Accompagnement TDAH", "accompagnement-tdah/"))
# Compatibilité (pied de page, etc.)
SPECIALTIES = [(s["path"], s["title"], s["tagline"], s["icon"]) for s in SERVICES if s["uni"] == "homeo" and not s["path"].endswith("#complementaires")]
NEW_SERVICES = [(s["path"], s["title"], s["tagline"], s["icon"]) for s in SERVICES if s["uni"] != "homeo"]


def svc_href(root, svc, href):
    base = svc["path"].split("#")[0]
    if href.startswith("#"):
        return f"{root}{base}{href}"
    return f"{root}{href or svc['path']}"


def mega_panel(root, key):
    """Menu déroulant d'un univers : présentation + photo, puis liens vers les pages."""
    u = UNIVERSES[key]
    items = [s for s in SERVICES if s["uni"] == key]
    if len(items) == 1:
        # Univers d'une seule page (Insomnie) : liens vers les sections de la page
        s = items[0]
        ics = s.get("sub_icons", [])
        extra = s.get("sub_desc", {})
        out = []
        for i, (t, h, d) in enumerate(s["subs"]):
            d = d or extra.get(h, "")
            small = f"<small>{d}</small>" if d else ""
            ic = icon(ics[i] if i < len(ics) else "arrow")
            out.append(f'<li><a href="{svc_href(root, s, h)}">{ic}<span><strong>{t}</strong>{small}</span></a></li>')
        links = "".join(out)
    else:
        links = "".join(
            f'<li><a href="{root}{s["path"]}">{icon(s["icon"])}<span><strong>{s["title"]}</strong><small>{s["tagline"]}</small></span></a></li>'
            for s in items)
    return f"""<div class="submenu mega ec-{key}" role="group" aria-label="{u['label']}">
    <div class="mega-intro">
      <img src="{root}assets/img/{u['img']}" alt="" loading="lazy" style="object-position:{u['pos']}">
      <span class="eyebrow">{u['tagline']}</span>
      <p>{u['desc']}</p>
      <a class="btn btn-primary btn-sm" href="{root}{u['path']}">{u['cta']}</a>
    </div>
    <ul class="mega-links">
      <li class="mega-all"><a href="{root}{u['path']}">{icon('arrow')}<span><strong>{u['label']}&nbsp;: vue d’ensemble</strong></span></a></li>
      {links}
    </ul>
  </div>"""


def about_panel(root):
    """Menu « À propos » : même présentation que les menus des univers (photo + texte, liens avec icônes)."""
    items = [("qui-suis-je/", "user", "Qui suis-je&nbsp;?", "Mon parcours et ma façon de travailler"),
             ("cabinet-pully/", "pin", "Cabinet de Pully – Lausanne", "Place Neuve 1 · lun – ven"),
             ("cabinet-fribourg/", "pin", "Cabinet de Fribourg", "Centre ITS · 2e jeudi du mois"),
             ("faq/", "message", "Questions fréquentes", "Remboursement, déroulé, durée…"),
             ("blog/", "book", "Blog", "Conseils et articles")]
    links = "".join(f'<li><a href="{root}{h}">{icon(ic)}<span><strong>{t}</strong><small>{d}</small></span></a></li>'
                    for h, ic, t, d in items)
    return f"""<div class="submenu mega ec-about" role="group" aria-label="À propos">
    <div class="mega-intro">
      <img src="{root}assets/img/paola-cabinet.webp" alt="" loading="lazy" style="object-position:50% 43%">
      <span class="eyebrow">Paola Orlando</span>
      <p>Homéopathe diplômée fédérale, coach parentale et coach en sommeil pour adultes, je vous reçois à Pully/Lausanne, à Fribourg ou en visio.</p>
      <a class="btn btn-primary btn-sm" href="{root}qui-suis-je/">Qui suis-je&nbsp;?</a>
    </div>
    <ul class="mega-links">
      {links}
    </ul>
  </div>"""


def universe_cards(root):
    """Accueil : trois cartes d'entrée, une par univers."""
    cards = "".join(f"""<a class="uni-card uni-{k} reveal d{i}" href="{root}{u['path']}">
  <span class="uni-icon">{icon(u['icon'])}</span>
  <span class="uni-body"><strong>{u['label']}</strong><span>{u['card']}</span></span>
  <span class="uni-go">{u['cta']} {icon('arrow')}</span>
</a>""" for i, (k, u) in enumerate(UNIVERSES.items()))
    return f'<div class="uni-cards">{cards}</div>'


def parent_cards(root):
    """Page pivot « Coaching parental » : une carte par sous-page."""
    out = []
    for i, s in enumerate(s for s in _ALL_SERVICES if s["uni"] == "parent" and (not s.get("hidden") or PETITE_ENFANCE_LIVE)):
        live = not s.get("draft") or BARKLEY_LIVE
        inner = f"""<span class="pc-img"><img src="{root}assets/img/{s['img']}" alt="" loading="lazy" style="object-position:{s.get('pos', '50% 50%')}">{'' if live else '<span class="badge-new">Bientôt</span>'}</span>
  <span class="pc-body"><span class="eyebrow">{s['tagline']}</span><strong>{s['title']}</strong><span>{s['desc']}</span>
  {f'<span class="preview-link">Découvrir {icon("arrow")}</span>' if live else '<span class="small muted">Programme disponible prochainement.</span>'}</span>"""
        if live:
            out.append(f'<a class="parent-card reveal d{i}" href="{root}{s["path"]}">{inner}</a>')
        else:
            out.append(f'<div class="parent-card is-soon reveal d{i}">{inner}</div>')
    return '<div class="parent-cards">' + "".join(out) + "</div>"


# --------------------------------------------------------------------------
# Blocs « services » pour les propositions d'accueil
# --------------------------------------------------------------------------
SVC_PROFILES = {
    "homeopathie/#enfant-adolescent": "bebe enfant famille",
    "homeopathie/#feminin": "femme",
    "homeopathie/#orl": "bebe enfant adulte",
    "homeopathie/#oncologie": "cancer",
    "homeopathie/#complementaires": "adulte",
    "accompagnement-parental/": "enfant famille",
    "accompagnement-parental/sommeil-enfant-0-3-ans/": "bebe famille",
    "accompagnement-parental/allaitement/": "bebe femme famille",
    "coaching-sommeil/": "femme adulte cancer",
}
FILTERS = [("bebe", "child", "Mon bébé"), ("enfant", "users", "Mon enfant, mon ado"), ("femme", "flower", "Moi, femme"),
           ("adulte", "user", "Moi, adulte"), ("cancer", "ribbon", "Parcours cancer"), ("famille", "heart", "Toute la famille")]


def svc_filter(root):
    btns = "".join(f'<button type="button" class="pf-btn" data-filter="{k}" aria-pressed="false">{icon(ic)}{t}</button>'
                   for k, ic, t in FILTERS)
    return f"""<div class="pf-bar" data-filter-bar>
  <span class="pf-label">Pour qui consultez-vous&nbsp;?</span>
  <div class="pf-btns">{btns}<button type="button" class="pf-btn pf-all" data-filter="all" aria-pressed="true">Tous les services</button></div>
</div>"""


def svc_tiles(root):
    """Accueil — mosaïque : chaque service en tuile photo + sous-services."""
    out = []
    for i, s in enumerate(SERVICES):
        chips = "".join(f'<li><a href="{svc_href(root, s, h)}">{t}</a></li>'
                        for t, h, _ in s["subs"] if t != "Questions fréquentes")
        new = '<span class="badge-new">Nouveau</span>' if s.get("new") else ""
        out.append(f"""<article class="svc-tile reveal d{i % 4}" data-profiles="{SVC_PROFILES.get(s['path'], '')}">
  <a class="svc-tile-img" href="{root}{s['path']}" tabindex="-1" aria-hidden="true"><img src="{root}assets/img/{s['img']}" alt="" loading="lazy" style="object-position:{s.get('pos', '50% 50%')}">{new}</a>
  <div class="svc-tile-body">
    <span class="svc-uni">{UNIVERSES[s['uni']]['label']}</span>
    <h3><a href="{root}{s['path']}">{icon(s['icon'])}{s['title']}</a></h3>
    <p>{s['desc']}</p>
    <ul class="svc-chips">{chips}</ul>
    <a class="preview-link" href="{root}{s['path']}">Voir la page {icon('arrow')}</a>
  </div>
</article>""")
    return '<div class="svc-tiles">' + "".join(out) + "</div>"


def svc_tabs(root):
    """Proposition B — explorateur : liste des services + panneau détaillé."""
    tabs, panels = [], []
    for i, s in enumerate(SERVICES):
        sel = "true" if i == 0 else "false"
        new = ' <span class="dot-new" aria-label="nouveau"></span>' if s.get("new") else ""
        tabs.append(f'<button class="svc-tab" role="tab" id="tab-{i}" aria-controls="panel-{i}" aria-selected="{sel}" tabindex="{0 if i == 0 else -1}">{icon(s["icon"])}<span>{s["title"]}</span>{new}</button>')
        subs = "".join(f'<li><a href="{svc_href(root, s, h)}"><strong>{t}</strong>{f"<span>{d}</span>" if d else ""}</a></li>'
                       for t, h, d in s["subs"] if t != "Questions fréquentes")
        rel = "".join(f'<a class="chip-link" href="{root}{h}">{t}</a>' for t, h in s["related"])
        panels.append(f"""<div class="svc-tabpanel" role="tabpanel" id="panel-{i}" aria-labelledby="tab-{i}"{'' if i == 0 else ' hidden'}>
  <div class="svc-tabpanel-media"><img src="{root}assets/img/{s['img']}" alt="" loading="{'eager' if i == 0 else 'lazy'}"></div>
  <div class="svc-tabpanel-body">
    <span class="eyebrow">{s['tagline']}</span>
    <h3>{s['title']}{' <span class="badge-new">Nouveau</span>' if s.get('new') else ''}</h3>
    <p class="muted">{s['desc']}</p>
    <ul class="svc-subs two">{subs}</ul>
    <div class="svc-rel"><span>Services liés&nbsp;:</span>{rel}</div>
    <div class="btn-row mt-1"><a class="btn btn-primary" href="{root}{s['path']}">Voir la page</a>{rdv_btn(root, "Prendre rendez-vous", "btn btn-ghost")}</div>
  </div>
</div>""")
    return f"""<div class="svc-explorer" data-tabs>
  <div class="svc-tablist" role="tablist" aria-label="Mes services">{''.join(tabs)}</div>
  <div class="svc-tabpanels">{''.join(panels)}</div>
</div>"""


PROFILES = [
    ("child", "Mon bébé", "0 – 2 ans", ["homeopathie/#bebe", "accompagnement-parental/sommeil-enfant-0-3-ans/", "accompagnement-parental/allaitement/"]),
    ("users", "Mon enfant, mon ado", "3 – 18 ans", ["homeopathie/#enfant-adolescent", "homeopathie/#orl"]),
    ("flower", "Moi, en tant que femme", "Cycles, grossesse, ménopause", ["homeopathie/#feminin", "accompagnement-parental/allaitement/", "coaching-sommeil/"]),
    ("user", "Moi, adulte", "Peau, allergies, sommeil, chronique", ["homeopathie/#orl", "coaching-sommeil/", "homeopathie/#complementaires"]),
    ("ribbon", "Un parcours contre le cancer", "Pendant et après les traitements", ["homeopathie/#oncologie", "coaching-sommeil/"]),
    ("heart", "Toute la famille", "Parents, fratrie, quotidien", ["accompagnement-parental/", "homeopathie/#enfant-adolescent"]),
]


def svc_profiles(root):
    """Proposition C — « Pour qui consultez-vous ? » puis catalogue complet."""
    by_path = {s["path"].split("#")[0]: s for s in SERVICES}
    cards = []
    for ic, t, sub, links in PROFILES:
        lis = []
        for l in links:
            sv = by_path.get(l.split("#")[0])
            label = sv["title"] if sv else l
            if l == "homeopathie/#bebe":
                label = "Nouveau-né & bébé"
            if l == "accompagnement-parental/":
                label = "Coaching parental"
            lis.append(f'<li><a href="{root}{l}">{label}</a></li>')
        cards.append(f"""<div class="profile-card">
  <div class="icon-badge">{icon(ic)}</div>
  <h3>{t}</h3><p class="small muted">{sub}</p>
  <ul>{''.join(lis)}</ul>
</div>""")
    return '<div class="profile-grid">' + "".join(cards) + "</div>"


def svc_catalog(root):
    rows = []
    for i, s in enumerate(SERVICES):
        subs = "".join(f'<li><a href="{svc_href(root, s, h)}">{t}</a></li>' for t, h, _ in s["subs"] if t != "Questions fréquentes")
        new = ' <span class="badge-new">Nouveau</span>' if s.get("new") else ""
        rows.append(f"""<a class="catalog-row reveal" href="{root}{s['path']}">
  <span class="catalog-num">{i + 1:02d}</span>
  <span class="catalog-img"><img src="{root}assets/img/{s['img']}" alt="" loading="lazy"></span>
  <span class="catalog-main"><span class="catalog-title">{s['title']}{new}</span><span class="catalog-desc">{s['desc']}</span></span>
  <span class="catalog-go">{icon('arrow')}</span>
</a>""")
    return '<div class="catalog">' + "".join(rows) + "</div>"


# --------------------------------------------------------------------------
# Tunnel de conversion « Rendez-vous express » (3 étapes)
# --------------------------------------------------------------------------
# Prise de rendez-vous : uniquement OneDoc (page « Prendre RDV » avec le calendrier).
# Les anciens emplacements du tunnel « Rendez-vous express » affichent le bandeau d'appel à l'action.


def lieux_block(root, uni="homeo"):
    """Encart « Consulter à Pully ou à Fribourg » (liens croisés services → cabinets)."""
    label = "Homéopathe à" if uni == "homeo" else "Au cabinet à"
    visio = ("et en visio selon les circonstances" if uni == "homeo" else "et en visioconférence partout en Suisse")
    cards = "".join(f"""<a class="lieu-card" href="{root}{l['page']}">
  <img src="{root}assets/img/{l['img']}" alt="Cabinet HOMEOMED à {l['city']}" loading="lazy">
  <span><span class="lieu-days">{l['days']}</span><strong>{label} {l['short']}</strong><small>{l['street']}, {l['zip']} {l['city']} · {l['detail']}</small></span>
  <em>Infos & accès →</em>
</a>""" for l in LOCATIONS.values())
    return f"""<section class="section tight lieux">
  <div class="container">
    <div class="lieux-head"><span class="eyebrow">Deux cabinets</span><h2>Consulter à Pully ou à Fribourg</h2><p class="muted">Cet accompagnement est proposé dans les deux cabinets, {visio}.</p></div>
    <div class="lieux-grid">{cards}</div>
  </div>
</section>"""


def services_ville(root, key):
    l = LOCATIONS[key]
    items = "".join(f'<li><a href="{root}{sv["path"]}">{icon(sv["icon"])}<span><strong>{sv["title"]}</strong><small>à {l["short"]}</small></span></a></li>'
                    for sv in SERVICES)
    return f"""<section class="section bg-white" id="services">
  <div class="container">
    <div class="section-head"><span class="eyebrow center">Accompagnements</span><h2>Mes services à {l['short']}</h2><p>Tous mes accompagnements sont proposés au cabinet de {l['city']}.</p></div>
    <ul class="ville-services">{items}</ul>
  </div>
</section>"""


def appel_btn(root, cls="btn btn-primary btn-lg"):
    """Bouton principal des pages parentales : appel découverte gratuit."""
    return f'<a class="{cls}" href="{root}{APPEL_TDAH_URL}">{icon("phone")}Réserver mon appel découverte gratuit</a>'


NAV_UNIVERSE = {"homeo": "homeo", "parent": "parent", "insomnie": "insomnie"}


# Séparateurs entre les sections (décoratifs, aria-hidden) : 6 formes en alternance,
# au centre le caducée ou l'icône du thème de la page.
SEP_SHAPES = ["wave", "vine", "line", "dots", "arc", "double"]
SEP_ICONS = {
    "leaf": '<path d="M5 19c1-8 6-13 14-14-1 8-6 13-14 14z"/><path d="M5 19l9-9"/>',
    "heart": '<path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
    "moon": '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    "drop": '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
}


def sep_line(shape, gid):
    grad = (f'<defs><linearGradient id="{gid}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="720" y2="0"><stop offset="0" stop-color="#69C3CB" stop-opacity="0"/>'
            '<stop offset=".3" stop-color="#69C3CB"/><stop offset=".5" stop-color="#1C75BB"/>'
            '<stop offset=".7" stop-color="#69C3CB"/><stop offset="1" stop-color="#69C3CB" stop-opacity="0"/>'
            '</linearGradient></defs>')
    st = f'fill="none" stroke="url(#{gid})" stroke-width="2" stroke-linecap="round"'
    if shape == "wave":
        d = f'<path {st} d="M0 32 C120 6 240 58 360 32 S600 6 720 32"/>'
    elif shape == "vine":
        def bez(p0, p1, p2, p3, t):
            return tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * e
                         for a, b, c, e in zip(p0, p1, p2, p3))
        segs = [((20, 32), (140, 14), (240, 50), (360, 32)), ((360, 32), (480, 14), (580, 14), (700, 32))]
        leaves = ""
        for k, (seg, t) in enumerate([(0, .18), (0, .36), (0, .54), (0, .72), (1, .3), (1, .48), (1, .66), (1, .84)]):
            x, y = bez(*segs[seg], t)
            x2, y2 = bez(*segs[seg], t + .01)

            ang = math.degrees(math.atan2(y2 - y, x2 - x)) + (-38 if k % 2 else 38) + (180 if seg == 0 else 0)
            leaves += (f'<path transform="translate({x:.1f} {y:.1f}) rotate({ang:.0f})" '
                       'd="M0 0 C5 -8 15 -10 22 -5 C15 2 7 3 0 0 Z" '
                       'fill="#69C3CB" fill-opacity=".25" stroke="#69C3CB" stroke-width="1.1"/>')
        d = f'<path {st} d="M20 32 C140 14 240 50 360 32 S580 14 700 32"/>{leaves}'
    elif shape == "line":
        d = f'<path {st} d="M40 32 H680"/>'
    elif shape == "dots":
        d = (f'<path fill="none" stroke="url(#{gid})" stroke-width="5" stroke-linecap="round" '
             f'stroke-dasharray="0 14" d="M40 32 H680"/>')
    elif shape == "arc":
        d = f'<path {st} d="M20 50 C200 12 520 12 700 50"/>'
    else:  # double
        dia = "".join(f'<rect x="{x - 4}" y="28" width="8" height="8" transform="rotate(45 {x} 32)" fill="#69C3CB"/>'
                      for x in (250, 470))
        d = (f'<path {st} stroke-width="1.4" d="M60 28 H680"/><path {st} stroke-width="1.4" d="M40 36 H660"/>{dia}')
    return f'<svg viewBox="0 0 720 64" preserveAspectRatio="xMidYMid meet">{grad}{d}</svg>'



# ---------- Décors dessinés (feuilles, cœurs, lune…) selon le thème de la page ----------
_B, _T = "#1C75BB", "#69C3CB"


def _stem(c=_T, flip=False):
    leaves = "".join(
        f'<g transform="translate({x} {y}) rotate({r}) scale({k})"><path d="M0 0 C12 -20 40 -26 62 -14 C42 4 16 8 0 0 Z" '
        f'fill="{c}" fill-opacity=".13"/><path d="M2 -1 C20 -9 40 -12 60 -14"/></g>'
        for x, y, r, k in [(52, 270, -55, 1), (64, 232, 30, .9), (78, 196, -50, .85), (94, 160, 28, .8),
                           (110, 128, -45, .7), (128, 96, 26, .65), (146, 66, -38, .55)])
    fl = ' style="transform:scaleX(-1)"' if flip else ""
    return (f'<svg viewBox="0 0 200 320" fill="none" stroke="{c}" stroke-width="1.7" stroke-linecap="round" '
            f'stroke-linejoin="round"{fl}><path d="M40 318 C50 240 90 170 160 40"/>{leaves}'
            f'<circle cx="160" cy="40" r="5" fill="{c}" fill-opacity=".35" stroke="none"/></svg>')


def _flower(c=_T):
    petals = "".join(f'<ellipse cx="40" cy="22" rx="10" ry="16" transform="rotate({a} 40 40)"/>' for a in (0, 72, 144, 216, 288))
    return (f'<svg viewBox="0 0 80 80" fill="{c}" fill-opacity=".16" stroke="{c}" stroke-width="1.3">{petals}'
            f'<circle cx="40" cy="40" r="6" fill="{_B}" fill-opacity=".4" stroke="none"/></svg>')


def _granules():
    dots = "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{_B if i % 3 == 0 else _T}" fill-opacity="{.16 if i % 2 == 0 else .26}"/>'
                   for i, (x, y, r) in enumerate([(20, 30, 7), (48, 18, 5), (70, 44, 8), (104, 26, 6), (130, 52, 7),
                                                  (40, 74, 6), (88, 84, 9), (120, 96, 5), (150, 20, 4)]))
    return f'<svg viewBox="0 0 160 120">{dots}</svg>'


def _heart(c=_B):
    return (f'<svg viewBox="0 0 60 56" fill="{c}" fill-opacity=".09" stroke="{c}" stroke-width="2" stroke-linejoin="round">'
            '<path d="M30 50 C10 36 4 26 4 17 C4 9 10 4 17 4 C23 4 27 8 30 12 C33 8 37 4 43 4 C50 4 56 9 56 17 C56 26 50 36 30 50 Z"/></svg>')


def _hearts():
    h = lambda x, y, k, c, o: (f'<path transform="translate({x} {y}) scale({k})" d="M0 16 C-12 8 -16 2 -16 -4 C-16 -9 -12 -12 -8 -12 '
                               f'C-4 -12 -2 -10 0 -7 C2 -10 4 -12 8 -12 C12 -12 16 -9 16 -4 C16 2 12 8 0 16 Z" fill="{c}" '
                               f'fill-opacity="{o}" stroke="{c}" stroke-width="1.5" stroke-linejoin="round"/>')
    return f'<svg viewBox="0 0 140 110">{h(44, 46, 1.9, _B, .08)}{h(104, 30, 1.1, _T, .2)}{h(98, 84, .8, _T, .12)}<circle cx="16" cy="92" r="3" fill="{_T}"/><circle cx="128" cy="64" r="2.5" fill="{_B}" fill-opacity=".5"/></svg>'


def _path():
    return (f'<svg viewBox="0 0 300 120" fill="none" stroke="{_T}" stroke-width="2.4" stroke-dasharray="1 10" '
            'stroke-linecap="round"><path d="M10 100 C70 20 140 120 200 50 S280 20 292 30"/></svg>')


def _moon(c=_B):
    return (f'<svg viewBox="0 0 120 120" fill="{c}" fill-opacity=".08" stroke="{c}" stroke-width="2">'
            '<path d="M78 20 A42 42 0 1 0 100 86 A34 34 0 1 1 78 20 Z"/></svg>')


def _stars():
    st = lambda x, y, k, c: (f'<path transform="translate({x} {y}) scale({k})" d="M0 -17 L4 -4 L17 0 L4 4 L0 17 L-4 4 L-17 0 L-4 -4 Z" '
                             f'fill="{c}" fill-opacity=".2" stroke="{c}" stroke-width="1.4" stroke-linejoin="round"/>')
    return f'<svg viewBox="0 0 140 100">{st(30, 30, 1, _T)}{st(100, 22, .6, _B)}{st(78, 74, .8, _T)}<circle cx="120" cy="66" r="3" fill="{_T}"/><circle cx="56" cy="88" r="2.5" fill="{_B}" fill-opacity=".5"/></svg>'


def _cloud():
    return (f'<svg viewBox="0 0 200 100" fill="{_T}" fill-opacity=".12" stroke="{_T}" stroke-width="1.6">'
            '<path d="M40 80 C15 80 12 52 34 48 C34 26 62 18 76 34 C86 12 124 12 132 38 C158 32 176 50 166 70 C180 74 176 92 160 90 L46 90 C40 90 38 84 40 80 Z"/></svg>')


def _drops():
    d = lambda x, y, k, c: (f'<path transform="translate({x} {y}) scale({k})" d="M0 -20 C0 -20 14 -4 14 6 A14 14 0 0 1 -14 6 C-14 -4 0 -20 0 -20 Z" '
                            f'fill="{c}" fill-opacity=".14" stroke="{c}" stroke-width="1.6"/>')
    return f'<svg viewBox="0 0 120 100">{d(36, 40, 1.2, _T)}{d(86, 30, .8, _B)}{d(74, 78, .6, _T)}</svg>'


# (grand motif, largeur), (petit motif, largeur) — en alternance de section en section
DECO_SMALL = {"homeo": [(_flower, ()), (_granules, ())], "parent": [(_heart, ()), (_hearts, ())],
              "sleep": [(_stars, ()), (_moon, (_T,))], "milk": [(_drops, ()), (_heart, ())]}
DECO_SETS = {
    "homeo": [((_stem, ()), 170, (_granules, ()), 140), ((_flower, ()), 80, (_stem, (_B, True)), 130),
              ((_stem, (_B,)), 160, (_flower, (_B,)), 64), ((_granules, ()), 150, (_stem, (_T, True)), 120)],
    "parent": [((_hearts, ()), 150, (_path, ()), 220), ((_stem, ()), 160, (_heart, ()), 58),
               ((_heart, (_T,)), 80, (_hearts, ()), 120), ((_path, ()), 230, (_stem, (_B, True)), 120)],
    "sleep": [((_moon, ()), 100, (_stars, ()), 130), ((_cloud, ()), 190, (_moon, (_T,)), 70),
              ((_stars, ()), 150, (_cloud, ()), 150), ((_moon, (_T,)), 90, (_stars, ()), 120)],
    "milk": [((_drops, ()), 130, (_heart, ()), 56), ((_stem, ()), 150, (_drops, ()), 100),
             ((_heart, (_T,)), 76, (_stem, (_B, True)), 120)],
}


def deco_key(uni, theme):
    if theme in ("insomnie", "sommeil") or uni == "insomnie":
        return "sleep"
    if theme == "allaitement":
        return "milk"
    return "parent" if uni == "parent" else "homeo"


def add_section_decor(body, uni, theme):
    key = deco_key(uni, theme)
    sets, small, n = DECO_SETS[key], DECO_SMALL[key], [0]

    def rep(m):
        cls = m.group(2)
        if "tight" in cls or "not-found" in cls:
            return m.group(0)
        (f1, a1), w1, (f2, a2), w2 = sets[n[0] % len(sets)]
        side = "r" if n[0] % 2 else "l"
        n[0] += 1
        return (m.group(0) + f'<div class="sdeco sdeco-{side}" aria-hidden="true">'
                f'<span class="sd1" style="--w:{w1}px">{f1(*a1)}</span>'
                f'<span class="sd2" style="--w:{w2}px">{f2(*a2)}</span>'
                f'<span class="sd3" style="--w:76px">{small[0][0](*small[0][1])}</span>'
                f'<span class="sd4" style="--w:110px">{small[1][0](*small[1][1])}</span></div>')
    body = re.sub(r'(<section class="(section[^"]*)"[^>]*>)', rep, body)
    # Bandeaux bleus « Prendre rendez-vous » : branches blanches de chaque côté
    mb = (f'<div class="mbdeco" aria-hidden="true"><span class="mb-l">{_stem("#ffffff")}</span>'
          f'<span class="mb-r">{_stem("#ffffff", True)}</span></div>')
    return re.sub(r'(<section class="meetband"[^>]*>)', r'\1' + mb.replace("\\", "\\\\"), body)


def funnel_illustration(root):
    """Accueil, « Comment ça se passe ? » : arche illustrée (caducée, branches, repères)."""
    ic = {"clock": '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="9"/>',
          "pin": '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
          "shield": '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'}

    def pill(i, t, sub, cls):
        return (f'<div class="arch-pill {cls}"><span class="pi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" '
                f'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ic[i]}</svg></span>'
                f'<span><b>{t}</b><small>{sub}</small></span></div>')
    return f"""<div class="arch-illu">
  <div class="arch" aria-hidden="true"><div class="arch-in"></div>
    <span class="arch-stem l">{_stem()}</span><span class="arch-stem r">{_stem(_B, True)}</span>
    <span class="arch-fl f1">{_flower()}</span><span class="arch-fl f2">{_flower(_B)}</span>
    <span class="arch-gr">{_granules()}</span>
    <span class="arch-emb">{emblem_img(root)}</span>
  </div>
  {pill("clock", "75 – 90 min", "Première consultation", "p1")}
  {pill("pin", "Pully · Fribourg", "Au cabinet ou en visio", "p2")}
  {pill("shield", "ASCA · RME · Visana", "Remboursé par les assurances médecines complémentaires", "p3")}
</div>"""


def faq_bubbles():
    return f"""<div class="faq-illu" aria-hidden="true"><svg viewBox="0 0 340 220" fill="none">
<defs><linearGradient id="fqg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{_B}"/><stop offset="1" stop-color="{_T}"/></linearGradient></defs>
<path d="M40 20h150a26 26 0 0 1 26 26v62a26 26 0 0 1-26 26H96l-30 26v-26H40a26 26 0 0 1-26-26V46a26 26 0 0 1 26-26z" fill="url(#fqg)" opacity=".92"/>
<path d="M100 56c3-9 11-13 19-12 9 1 15 8 14 16-1 6-5 9-10 12-4 2-5 4-5 9" stroke="#fff" stroke-width="9" stroke-linecap="round"/><circle cx="118" cy="104" r="6" fill="#fff"/>
<path d="M190 92h110a22 22 0 0 1 22 22v50a22 22 0 0 1-22 22h-8v24l-26-24h-76a22 22 0 0 1-22-22v-50a22 22 0 0 1 22-22z" fill="#fff" stroke="{_T}" stroke-width="2"/>
<circle cx="222" cy="140" r="6" fill="{_T}"/><circle cx="246" cy="140" r="6" fill="{_T}" fill-opacity=".7"/><circle cx="270" cy="140" r="6" fill="{_T}" fill-opacity=".45"/>
</svg><span class="fq-stem">{_stem()}</span></div>"""


def add_separators(body, root, uni, theme):
    ic = {"parent": "heart", "insomnie": "moon"}.get(uni, "leaf")
    ic = {"sommeil": "moon", "allaitement": "drop", "insomnie": "moon"}.get(theme, ic)
    pat = re.compile(r'</section>((?:\s|<!--.*?-->)*)<section class="(section[^"]*)"', re.S)
    out, last, n = [], 0, 0
    for m in pat.finditer(body):
        prev = re.findall(r'<section class="([^"]*)"', body[:m.start()])
        prev = prev[-1] if prev else ""
        nxt = m.group(2)
        if not prev.startswith("section") or "tight" in prev + nxt or "not-found" in prev + nxt:
            continue
        shape = SEP_SHAPES[n % len(SEP_SHAPES)]
        if n % 2 == 0:
            md = f'<span class="sep-md">{emblem_img(root)}</span>'
        else:
            md = (f'<span class="sep-md ic"><svg viewBox="0 0 24 24" stroke-width="1.7" stroke-linecap="round" '
                  f'stroke-linejoin="round">{SEP_ICONS[ic]}</svg></span>')
        sep = (f'<div class="sep sep-{shape}" aria-hidden="true"><div class="sep-in">'
               f'{sep_line(shape, f"sepg{n}")}{md}</div></div>')
        out.append(body[last:m.start()] + "</section>" + m.group(1) + sep + f'<section class="{nxt}"')
        last = m.end()
        n += 1
    out.append(body[last:])
    return "".join(out)


def header(root, nav, path=""):
    def cur(key):
        return ' aria-current="page"' if nav == key else ""

    def sub_cur(key):
        return " is-current" if nav == key else ""

    uni = NAV_UNIVERSE.get(nav)
    return f"""<a class="skip-link" href="#contenu">Aller au contenu</a>
<header class="site-header">
  <div class="container wide header-inner">
    <a class="brand" href="{root}" aria-label="HOMEOMED – Paola Orlando – accueil">
      <img class="brand-logo" src="{root}assets/img/logo-homeomed.webp" alt="HOMEOMED – Paola Orlando" width="643" height="128">
    </a>
    <nav class="main-nav" id="menu" aria-label="Navigation principale">
      <ul>
        <li><a href="{root}"{cur("home")}>Accueil</a></li>
        <li class="has-sub has-mega{sub_cur("homeo")}">
          <a class="nav-toggle-sub" href="{root}homeopathie/" aria-expanded="false">Homéopathie {icon("chevron")}</a>
          {mega_panel(root, "homeo")}
        </li>
        <li class="has-sub has-mega{sub_cur("parent")}">
          <a class="nav-toggle-sub" href="{root}accompagnement-parental/" aria-expanded="false">Coaching parental {icon("chevron")}</a>
          {mega_panel(root, "parent")}
        </li>
        <li class="has-sub has-mega{sub_cur("insomnie")}">
          <a class="nav-toggle-sub" href="{root}coaching-sommeil/" aria-expanded="false">Coaching en sommeil {icon("chevron")}</a>
          {mega_panel(root, "insomnie")}
        </li>
        <li><a href="{root}tarifs-remboursements/"{cur("tarifs")}>Tarifs</a></li>
        <li class="has-sub has-mega{" is-current" if nav in ("about", "cabinet", "faq", "blog") else ""}">
          <a class="nav-toggle-sub" href="{root}qui-suis-je/" aria-expanded="false">À propos {icon("chevron")}</a>
          {about_panel(root)}
        </li>
      </ul>
      <div class="mobile-nav-cta">
        <!--LANGSWITCH-->
        {rdv_btn(root, "Prendre rendez-vous")}
        <a class="btn btn-ghost" href="{PHONE_LINK}">{icon("phone")}{PHONE}</a>
      </div>
    </nav>
    <div class="btn-row header-actions">
      <!--LANGPILL-->
      <a class="btn header-urg" href="{WHATSAPP}" target="_blank" rel="noopener" aria-label="Urgence homéopathique : écrire sur WhatsApp">{icon("whatsapp")}<span>Urgence homéopathique</span></a>
      {f'<a class="btn btn-primary header-cta is-appel" href="{root}{APPEL_SOMMEIL_URL}">Appel découverte gratuit</a>' if nav == "insomnie" else f'<a class="btn btn-primary header-cta" href="{root}prendre-rdv/">Prendre rendez-vous</a>'}
      <button class="menu-btn" type="button" aria-controls="menu" aria-expanded="false" aria-label="Ouvrir le menu"><span></span></button>
    </div>
  </div>
</header>"""


DISCLAIMERS = {
    "homeo": "l’homéopathie est une médecine complémentaire. Elle ne remplace en aucun cas les traitements médicaux prescrits, ni la consultation d’un médecin ou d’un spécialiste. En cas de doute ou d’urgence, veuillez contacter votre professionnel de santé.",
    "parent": "le coaching parental est un accompagnement éducatif destiné aux parents. Il ne pose aucun diagnostic, ne relève pas de la psychothérapie et ne remplace pas le suivi par votre pédiatre, un pédopsychiatre ou un psychologue.",
    "insomnie": "le coaching en sommeil ne pose pas de diagnostic et ne remplace pas le suivi de votre médecin. En cas de doute ou d’urgence, contactez votre médecin.",
    "all": "l’homéopathie est une médecine complémentaire&nbsp;: elle ne remplace pas les traitements médicaux prescrits. Le coaching parental est un accompagnement éducatif destiné aux parents&nbsp;; il ne pose pas de diagnostic. Le coaching en sommeil est un accompagnement structuré de l’insomnie&nbsp;; il ne remplace pas un avis médical. En cas de doute ou d’urgence, contactez votre médecin ou votre pédiatre.",
}
FOOTER_INTRO = {
    "homeo": "Paola Orlando, homéopathe diplômée fédérale. Homéopathie classique pour enfants, femmes et adultes à Pully/Lausanne et Fribourg.",
    "parent": "Paola Orlando – coaching parental à Pully/Lausanne, à Fribourg et en visioconférence partout en Suisse.",
    "insomnie": "Paola Orlando – coaching en sommeil pour adultes à Pully/Lausanne, à Fribourg et en visio.",
    None: "Paola Orlando – homéopathie, coaching parental et coaching en sommeil à Pully/Lausanne, à Fribourg et en visio.",
}


def footer(root, nav="", fr_path=""):
    uni = NAV_UNIVERSE.get(nav)
    homeo = "".join(f'<li><a href="{root}{p}">{t}</a></li>' for p, t, _, _ in SPECIALTIES)
    other = "".join(f'<li><a href="{root}{p}">{t}</a></li>' for p, t, _, _ in NEW_SERVICES if p != "accompagnement-parental/")
    homeo_col = "" if uni in ("parent", "insomnie") else f"""<div>
        <h2 class="footer-h">Homéopathie</h2>
        <ul>{homeo}<li><a href="{root}homeopathie/">Toutes les spécialités</a></li></ul>
      </div>"""
    # Pages d'un thème : seul ce thème dans le pied de page (pages générales : tous les thèmes)
    parent_li = f'<li><a href="{root}accompagnement-parental/">Coaching parental</a></li>'
    insomnie_li = "".join(f'<li><a href="{root}{p}">{t}</a></li>' for p, t, _, _ in NEW_SERVICES if p.startswith("coaching-sommeil"))
    if uni == "homeo":
        care_col = ""
    elif uni in ("parent", "insomnie"):
        care_title = "Coaching parental" if uni == "parent" else "Coaching en sommeil"
        care_col = f"""<div>
        <h2 class="footer-h">{care_title}</h2>
        <ul>{parent_li if uni == "parent" else insomnie_li}</ul>
      </div>"""
    else:
        care_col = f"""<div>
        <h2 class="footer-h">Coaching parental &amp; sommeil</h2>
        <ul>{parent_li}{other}</ul>
      </div>"""
    # Même avertissement en bas de toutes les pages (texte validé par Paola, déc. 2026)
    disc = DISCLAIMERS["all"]
    appel = APPEL_TDAH_URL if fr_path in ("accompagnement-parental/", APPEL_TDAH_URL) else APPEL_URL
    mobile_cta = (f'<a class="btn btn-primary" href="{root}{appel}">{icon("phone")}Appel découverte</a>'
                  if uni == "parent" else
                  f'<a class="btn btn-primary" href="{root}{APPEL_SOMMEIL_URL}">{icon("phone")}Appel découverte</a>'
                  if uni == "insomnie" else rdv_btn(root, "Prendre RDV"))
    # Choix des cookies modifiable à tout moment
    cookie_li = ('\n        <li><button type="button" class="ck-link" data-consent-open>Gérer les cookies</button></li>'
                 if consent_on() else "")
    return f"""<footer class="site-footer">
  <div class="container">
    <div class="footer-grid{' four' if homeo_col == '' or care_col == '' else ''}">
      <div class="footer-brand">
        <div class="footer-logo"><img class="footer-emblem" src="{root}assets/img/emblem.webp" alt="HOMEOMED – Paola Orlando" width="164" height="240" loading="lazy"></div>
        <p>{FOOTER_INTRO[uni]}</p>
        <div class="socials">
          <a href="{FACEBOOK}" target="_blank" rel="noopener" aria-label="Facebook">{icon("facebook")}</a>
          <a href="{INSTAGRAM}" target="_blank" rel="noopener" aria-label="Instagram">{icon("instagram")}</a>
          <a href="{LINKEDIN}" target="_blank" rel="noopener" aria-label="LinkedIn">{icon("linkedin")}</a>
        </div>
      </div>
      {homeo_col}
      {care_col}
      <div>
        <h2 class="footer-h">Le cabinet</h2>
        <ul>
          <li><a href="{root}qui-suis-je/">Qui suis-je&nbsp;?</a></li>
          <li><a href="{root}tarifs-remboursements/">Tarifs</a></li>
          <li><a href="{root}cabinet-pully/">Cabinet de Pully – Lausanne</a></li>
          <li><a href="{root}cabinet-fribourg/">Cabinet de Fribourg</a></li>
          <li><a href="{root}faq/">Questions fréquentes</a></li>
          <li><a href="{root}blog/">Blog</a></li>
        </ul>
      </div>
      <div>
        <h2 class="footer-h">Contact</h2>
        <ul>
          <li><a href="{PHONE_LINK}">{PHONE}</a></li>
          <li><a href="mailto:{EMAIL}">{EMAIL}</a></li>
          <li><a href="{root}cabinet-pully/">Place Neuve 1, 1009 Pully</a></li>
          <li><a href="{root}cabinet-fribourg/">Centre ITS – Rue de la Banque 4, 1700 Fribourg</a></li>
        </ul>
        <p class="mt-1">{rdv_btn(root, "Prendre rendez-vous", "btn btn-light btn-sm")}</p>
      </div>
    </div>
    <div class="footer-disclaimer"><strong>Informations importantes&nbsp;:</strong> {disc}</div>
    <div class="footer-bottom">
      <span>© <span data-year>{date.today().year}</span> HOMEOMED – Paola Orlando. Tous droits réservés.</span>
      <ul>
        <li><a href="{root}mentions-legales/">Mentions légales &amp; confidentialité</a></li>
        <li><a href="{root}conditions-generales-de-vente/">Conditions générales de vente</a></li>
        <li><a href="{root}conditions-generales-dutilisation-du-site-homeomed-ch/">Conditions d’utilisation</a></li>{cookie_li}
        <li><a href="{AGENCY_URL}" target="_blank" rel="noopener">Créé par {AGENCY}</a></li>
      </ul>
    </div>
  </div>
</footer>
<div class="fab-wrap">
  <button class="fab to-top" type="button" aria-label="Remonter en haut de la page" data-to-top>{icon("arrow-up")}</button>
  <a class="fab wa" href="{WHATSAPP}" target="_blank" rel="noopener" aria-label="Écrire sur WhatsApp">{icon("whatsapp")}</a>
</div>
<div class="mobile-bar">
  <a class="btn btn-ghost" href="{PHONE_LINK}">{icon("phone")}Appeler</a>
  {mobile_cta}
</div>"""


# Deux cabinets = deux établissements distincts pour Google (adresse, horaires, page propre)
LOCATIONS = {
    "pully": dict(
        id="pully", name="Cabinet HOMEOMED Pully – Paola Orlando, Homéopathe", city="Pully", short="Pully – Lausanne",
        page="cabinet-pully/", street="Place Neuve 1", zip="1009", region="VD",
        days="Du lundi au vendredi", detail="1er étage, bâtiment Visilab",
        hours=[(["Monday"], "09:00", "12:00"), (["Monday"], "13:30", "16:30"), (["Tuesday", "Thursday"], "08:00", "12:00"),
               (["Wednesday"], "08:00", "12:30"), (["Tuesday", "Wednesday", "Thursday"], "13:30", "19:00"), (["Friday"], "08:00", "13:00")],
        area=["Pully", "Lausanne", "Lutry", "Paudex", "Belmont-sur-Lausanne", "Épalinges", "Lavaux", "Vevey", "Riviera"],
        maps=GMAPS_PULLY, img="pully-1.webp"),
    "fribourg": dict(
        id="fribourg", name="Cabinet HOMEOMED Fribourg – Paola Orlando, Homéopathe", city="Fribourg", short="Fribourg",
        page="cabinet-fribourg/", street="Rue de la Banque 4", zip="1700", region="FR",
        days="Le 2e jeudi du mois", detail="Centre ITS, 3e étage",
        hours=[(["Thursday"], "09:00", "12:00"), (["Thursday"], "13:30", "18:00")],
        area=["Fribourg", "Villars-sur-Glâne", "Givisiez", "Marly", "Bulle", "Romont", "Morat", "Payerne", "Estavayer-le-Lac"],
        maps=GMAPS_FRIBOURG, img="fribourg-1.webp"),
}


def location_schema(loc):
    return {
        "@type": "MedicalBusiness",
        "@id": f"{SITE_URL}{loc['page']}#cabinet",
        "name": loc["name"],
        "url": SITE_URL + loc["page"],
        "image": SITE_URL + "assets/img/" + loc["img"],
        "logo": SITE_URL + "assets/img/logo.png",
        "telephone": "+41215661815",
        "email": EMAIL,
        "priceRange": "CHF 100 – 230",
        "medicalSpecialty": "Homeopathic",
        "currenciesAccepted": "CHF",
        "paymentAccepted": "Espèces, TWINT",
        "availableLanguage": ["fr", "en", "it"],
        "address": {"@type": "PostalAddress", "streetAddress": f"{loc['street']} ({loc['detail']})", "postalCode": loc["zip"],
                    "addressLocality": loc["city"], "addressRegion": loc["region"], "addressCountry": "CH"},
        "hasMap": loc["maps"],
        "areaServed": [{"@type": "City", "name": c} for c in loc["area"]],
        "openingHoursSpecification": [{"@type": "OpeningHoursSpecification", "dayOfWeek": d, "opens": o, "closes": c}
                                      for d, o, c in loc["hours"]],
        "parentOrganization": {"@id": SITE_URL + "#organisation"},
        "employee": {"@id": SITE_URL + "#paola"},
    }


PERSON = {"@type": "Person", "@id": SITE_URL + "#paola", "name": "Paola Orlando",
          "jobTitle": "Homéopathe diplômée fédérale", "url": SITE_URL + "qui-suis-je/",
          "image": SITE_URL + "assets/img/paola-portrait.webp", "knowsLanguage": ["fr", "en", "it", "es"]}
ORGANISATION = {"@type": "MedicalOrganization", "@id": SITE_URL + "#organisation", "name": "HOMEOMED – Paola Orlando",
                "url": SITE_URL, "logo": SITE_URL + "assets/img/logo.png", "telephone": "+41215661815", "email": EMAIL,
                "founder": {"@id": SITE_URL + "#paola"}, "sameAs": [FACEBOOK, INSTAGRAM, LINKEDIN],
                # Pas d'aggregateRating : Google refuse les notes reprises d'un autre site (avis Google)
                # sur la fiche de l'entreprise elle-même. Le badge « 4,9 » reste affiché sur les pages.
                "subOrganization": [{"@id": f"{SITE_URL}{l['page']}#cabinet"} for l in LOCATIONS.values()]}


def schema_for(kind, title, path):
    if kind in LOCATIONS:
        loc = LOCATIONS[kind]
        graph = [location_schema(loc), ORGANISATION, PERSON,
                 {"@type": "BreadcrumbList", "itemListElement": [
                     {"@type": "ListItem", "position": 1, "name": "Accueil", "item": SITE_URL},
                     {"@type": "ListItem", "position": 2, "name": f"Homéopathe {loc['short']}", "item": SITE_URL + path}]}]
    else:
        graph = [ORGANISATION, PERSON] + [location_schema(l) for l in LOCATIONS.values()]
    return {"@context": "https://schema.org", "@graph": graph}


# Balises de texte (exposant, gras, lien…) : retirées sans espace, pour que « 1<sup>re</sup> » donne « 1re » dans les données de la FAQ.
INLINE_TAGS = re.compile(r"</?(?:sup|sub|strong|em|b|i|a|span|small|abbr|mark|u|s|time|code)\b[^>]*>")
# Une question de FAQ : <details><summary>question</summary><div class="answer">réponse</div></details>, sans déborder sur le <details> voisin.
FAQ_QA = re.compile(r'<details>\s*<summary>((?:(?!</summary>).)*?)</summary>\s*<div class="answer">((?:(?!</details>).)*?)</div>\s*</details>', re.S)


def page(meta, body):
    path = meta["path"]
    lang = meta.get("lang", "fr")
    fr_path = PATHS_EN2FR.get(path, path) if lang == "en" else path
    en_path = PATHS.get(fr_path)
    depth = 0 if path in ("", "404.html") else path.strip("/").count("/") + 1
    root = "../" * depth
    if path == "404.html":
        root = "/"
    title = meta["title"]
    desc = meta["description"]
    canonical = SITE_URL + ("" if path == "404.html" else path)
    og_img = SITE_URL + "assets/img/" + meta.get("image", "hero-granules.webp")
    schema = ""
    if meta.get("schema"):
        kind = meta["schema"] if isinstance(meta["schema"], str) else "home"
        schema = f'<script type="application/ld+json">{json.dumps(schema_for(kind, title, path), ensure_ascii=False)}</script>'

    if meta.get("draft") == "barkley" and not BARKLEY_LIVE:
        meta["noindex"] = True  # page prête mais pas encore publiée
    if meta.get("draft") == "petite-enfance" and not PETITE_ENFANCE_LIVE:
        meta["noindex"] = True  # page retirée du site pour le moment
    robots = '\n<meta name="robots" content="noindex">' if meta.get("noindex") else ""
    alternates = ""
    if en_path is not None and path != "404.html" and not meta.get("noindex"):
        alternates = (f'\n<link rel="alternate" hreflang="fr-CH" href="{SITE_URL}{fr_path}">'
                      f'\n<link rel="alternate" hreflang="en" href="{SITE_URL}{en_path}">'
                      f'\n<link rel="alternate" hreflang="x-default" href="{SITE_URL}{fr_path}">')
    body = expand(conditionals(body), root)
    faq_schema = ""
    if meta.get("faq_schema"):
        # Après les gabarits ({{phone}}…), pour que les données contiennent le texte affiché.
        # Une question reprise d'une autre page (<details data-noschema>) n'est déclarée que sur sa page d'origine ;
        # un <details> sans réponse (avis « Lire la suite ») n'est pas une question.
        qa = FAQ_QA.findall(body)
        if qa:
            data = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
                {"@type": "Question", "name": html.unescape(re.sub(r"<[^>]+>", "", q)).strip(),
                 "acceptedAnswer": {"@type": "Answer",
                                    "text": re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", INLINE_TAGS.sub("", a)))).strip()}}
                for q, a in qa]}
            faq_schema = f'<script type="application/ld+json">{json.dumps(data, ensure_ascii=False)}</script>'
    uni = NAV_UNIVERSE.get(meta.get("nav", ""))
    theme = PAGE_THEMES.get(fr_path)
    if not ECLAT:
        body = add_separators(body, root, uni, theme)
        body = add_section_decor(body, uni, theme)
    body_cls = " ".join(c for c in (f"u-{uni}" if uni else "", f"t-{theme}" if theme else "") if c)
    # Bandeau de consentement (assets/js/consent.js) : seul à charger les balises Google, et à autoriser
    # l'affichage direct des cartes. data-gtag : finalités proposées (les mêmes sur toutes les pages, pour
    # que le choix reste valable partout) ; data-gtag-skip : page où les balises ne sont pas chargées.
    html_attrs = consent_head = ""
    if GOOGLE_TAGS:
        html_attrs = (f' data-gtag="{",".join(GOOGLE_TAGS)}"' + (' data-consent="advanced"' if GOOGLE_ADVANCED else "")
                      + (' data-remarketing="1"' if GOOGLE_REMARKETING else "")
                      + (' data-gads-ec="1"' if GOOGLE_ENHANCED else "")
                      + (" data-gads='" + json.dumps(GOOGLE_ADS_CONVERSIONS, separators=(',', ':')) + "'" if GOOGLE_ADS_CONVERSIONS else "")
                      + (' data-gtag-skip' if fr_path in GOOGLE_EXCLUDE else ""))
    if consent_on():
        consent_head = (f'\n<link rel="stylesheet" href="{root}assets/css/consent.css">'
                        f'\n<script src="{root}assets/js/consent.js" defer></script>')
    out = f"""<!doctype html>
<html lang="{'en' if lang == 'en' else 'fr-CH'}"{html_attrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{canonical}">{alternates}
<meta name="theme-color" content="#114774">{robots}
<meta property="og:type" content="website">
<meta property="og:locale" content="{'en_GB' if lang == 'en' else 'fr_CH'}">
<meta property="og:site_name" content="HOMEOMED – Paola Orlando">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{canonical}">
<meta property="og:image" content="{og_img}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="{root}assets/img/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="{root}assets/img/favicon-192.png">
<link rel="apple-touch-icon" href="{root}assets/img/apple-touch-icon.png">
<link rel="preload" href="{root}assets/fonts/work-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{root}assets/fonts/work-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{root}assets/fonts/lato-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{root}assets/css/style.css">
<link rel="stylesheet" href="{root}assets/css/themes.css">
<link rel="stylesheet" href="{root}assets/css/univers.css">
<link rel="stylesheet" href="{root}assets/css/eclat.css">{consent_head}
{schema}{faq_schema}
</head>
<body{f' class="{body_cls}"' if body_cls else ''}>
{header(root, meta.get("nav", ""), fr_path)}
<main id="contenu">
{body}
</main>
{footer(root, meta.get("nav", ""), fr_path)}
<script src="{root}assets/js/main.js" defer></script>
</body>
</html>
"""
    if lang == "en":
        out = translate_en(out, path)
    # Sélecteur de langue : lien vers la même page dans l'autre langue
    if en_path is not None and path != "404.html":
        fr_href, en_href = root + fr_path, root + en_path
        # Drapeaux : français / anglais, la langue de la page est marquée
        out = out.replace("<!--LANGSWITCH-->", lang_flags(lang, fr_href or "./", en_href, "lang-flags lang-flags-menu"))
        out = out.replace("<!--LANGPILL-->", lang_flags(lang, fr_href or "./", en_href))
    else:
        out = out.replace("<!--LANGSWITCH-->", "").replace("<!--LANGPILL-->", "")
    return fill_alts(out, lang)


# Sélecteur de langue en drapeaux (SVG, identiques sur tous les systèmes, contrairement aux émojis)
FLAG_FR = ('<svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">'
           '<path fill="#0055A4" d="M0 0h1v2H0z"/><path fill="#fff" d="M1 0h1v2H1z"/><path fill="#EF4135" d="M2 0h1v2H2z"/></svg>')
FLAG_GB = ('<svg viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">'
           '<path fill="#012169" d="M0 0h60v30H0z"/><path d="M0 0l60 30M60 0L0 30" stroke="#fff" stroke-width="6"/>'
           '<path d="M0 0l60 30M60 0L0 30" stroke="#C8102E" stroke-width="2.4"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/>'
           '<path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/></svg>')


def lang_flags(lang, fr_href, en_href, cls="lang-flags"):
    def link(code, href, flag, name):
        cur = ' aria-current="true"' if lang == code else ""
        return f'<a href="{href}" hreflang="{code}" lang="{code}" title="{name}" aria-label="{name}"{cur}>{flag}</a>'
    return (f'<div class="{cls}" role="group" aria-label="{"Language" if lang == "en" else "Langue"}">'
            f'{link("fr", fr_href, FLAG_FR, "Français")}{link("en", en_href, FLAG_GB, "English")}</div>')


_NORM = {k.replace("\u00a0", " "): v for k, v in EN.items()}


def _tr(text):
    """Traduit un texte s'il correspond EXACTEMENT à une entrée du dictionnaire."""
    raw = html.unescape(text)
    key = raw.strip().replace("\u00a0", " ")
    if key in _NORM:
        lead = raw[:len(raw) - len(raw.lstrip())]
        trail = raw[len(raw.rstrip()):]
        return lead + html.escape(_NORM[key], quote=False) + trail
    return text


def _map_site_path(site):
    """Adresse française (relative à la racine) → adresse anglaise, ancre et paramètres conservés."""
    if not site:
        return site
    base, sep, rest = site.partition("#")
    base_q, qsep, query = base.partition("?")
    if base_q in PATHS:
        return PATHS[base_q] + (qsep + query if qsep else "") + (sep + rest if sep else "")
    return site


def translate_en(doc, page_path):
    page_dir = posixpath.dirname("/" + page_path + "index.html")

    def href(m):
        attr, url = m.group(1), m.group(2)
        if re.match(r"^(?:[a-z]+:|#|//)", url) or "assets/" in url:
            return m.group(0)
        base, sep, rest = url.partition("#")
        base_q, qsep, query = base.partition("?")
        target = posixpath.normpath(posixpath.join(page_dir, base_q or "."))
        site = "" if target == "/" else target.lstrip("/") + "/"
        if site in PATHS:
            new = PATHS[site]
            rel = posixpath.relpath("/" + new, page_dir)
            rel = "" if rel == "." else rel + "/"
            url = (rel or "./") + (qsep + query if qsep else "") + (sep + rest if sep else "")
        return f'{attr}="{url}"'

    # on ne traduit pas le contenu des scripts (JSON-LD)
    parts = re.split(r"(<script\b.*?</script>)", doc, flags=re.S)
    for i, part in enumerate(parts):
        if part.startswith("<script"):
            continue
        part = re.sub(r'(href)="([^"]*)"', href, part)
        part = re.sub(r'(data-href|data-rdv|data-preset)="([^"]*)"', lambda m: f'{m.group(1)}="{_map_site_path(m.group(2))}"', part)
        part = re.sub(r'((?:aria-label|alt|title|placeholder)=")([^"]*)(")', lambda m: m.group(1) + _tr(m.group(2)).replace('"', "&quot;") + m.group(3), part)
        part = re.sub(r">([^<>]+)<", lambda m: ">" + _tr(m.group(1)) + "<", part)
        parts[i] = part
    return "".join(parts)


def consent_on():
    """Bandeau cookies et lien « Gérer les cookies » (toutes les pages) ?"""
    return COOKIE_BANNER or bool(GOOGLE_TAGS)


def conditionals(body):
    """Blocs conditionnels : <!--IF:barkley-->…<!--ENDIF:barkley--> et <!--IFNOT:barkley-->…<!--ENDIFNOT:barkley-->."""
    flags = {"barkley": BARKLEY_LIVE, "petite-enfance": PETITE_ENFANCE_LIVE,
             "google": bool(GOOGLE_TAGS), "google-analytics": GOOGLE_ANALYTICS, "google-ads": GOOGLE_ADS,
             "google-advanced": bool(GOOGLE_TAGS) and GOOGLE_ADVANCED, "google-remarketing": GOOGLE_ADS and GOOGLE_REMARKETING}
    for name, on in flags.items():
        body = re.sub(rf"<!--IF:{name}-->(.*?)<!--ENDIF:{name}-->", lambda m: m.group(1) if on else "", body, flags=re.S)
        body = re.sub(rf"<!--IFNOT:{name}-->(.*?)<!--ENDIFNOT:{name}-->", lambda m: "" if on else m.group(1), body, flags=re.S)
    return body


# --------------------------------------------------------------------------
# Diaporamas des en-têtes de page : photos qui défilent en fondu (main.js)
#   {{slides:clé}}           → photos plein cadre derrière le texte (en-tête .phero)
#   {{slides-in:clé|alt}}    → photos dans un cadre (accueil, Qui suis-je, cabinets…) ;
#                              « alt » décrit la première photo, les suivantes sont décoratives
# Chaque photo : (fichier dans assets/img, cadrage object-position)
# --------------------------------------------------------------------------
SLIDES = {
    "home": [("paola-portrait.webp", "50% 24%"), ("hero-granules.webp", "50% 50%"), ("parental-hero.webp", "50% 40%"), ("insomnie.webp", "40% 40%")],
    "homeo": [("hero-granules.webp", "50% 55%"), ("famille.webp", "50% 40%"), ("enfant-granules.webp", "50% 50%"), ("femme-mains.webp", "50% 50%")],
    "enfant": [("spec-enfant.webp", "50% 40%"), ("enfant-bebe.webp", "50% 50%"), ("enfant-dentition.webp", "50% 35%"), ("enfant-enfants.webp", "50% 35%"), ("enfant-ado.webp", "50% 30%"), ("hh-adolescence.webp", "50% 30%")],
    "femme": [("femme-mains.webp", "50% 50%"), ("femme-fertilite.webp", "50% 35%"), ("femme-grossesse.webp", "50% 30%"), ("onco-apres.webp", "50% 30%")],
    "orl": [("orl-allergies.webp", "50% 40%"), ("orl-garcon.webp", "50% 35%"), ("orl-famille.webp", "50% 50%"), ("orl-libre.webp", "50% 40%")],
    "onco": [("spec-onco.webp", "50% 45%"), ("onco-mains.webp", "50% 50%"), ("onco-main-enfant.webp", "50% 50%"), ("onco-plage.webp", "50% 40%")],
    "insomnie": [("insomnie.webp", "40% 35%"), ("onco-plage.webp", "50% 40%"), ("orl-libre.webp", "50% 40%")],
    "sommeil": [("sommeil-enfant.webp", "50% 40%"), ("enfant-bebe.webp", "50% 50%"), ("bebe-main.webp", "50% 50%"), ("sommeil-fillette.webp", "50% 45%")],
    "allaitement": [("allaitement.webp", "50% 35%"), ("allaitement-2.webp", "50% 30%"), ("bebe-main.webp", "50% 50%"), ("enfant-parents.webp", "50% 40%")],
    "parental": [("parental-hero.webp", "50% 45%"), ("tdah-hero.webp", "50% 40%"), ("tdah-feedback.webp", "50% 40%"), ("allaitement.webp", "50% 35%")],
    "barkley": [("tdah-hero.webp", "50% 40%"), ("tdah-feedback.webp", "50% 40%"), ("tdah-accompagnement.webp", "50% 40%"), ("parental-hero.webp", "50% 45%")],
    "tdah-homeo": [("tdah-accompagnement.webp", "50% 40%"), ("hh-concentration.webp", "50% 35%"), ("tdah-devoirs.webp", "50% 40%"), ("tdah-concentration.webp", "50% 40%"), ("granules-bleu.webp", "50% 50%")],
    "about": [("paola-portrait.webp", "50% 24%"), ("paola-gaikwad.webp", "50% 30%"), ("paola-cabinet.webp", "50% 30%"), ("paola-parental.webp", "50% 25%")],
    "pully": [("pully-1.webp", "50% 50%"), ("pully-2.webp", "50% 50%"), ("pully-3.webp", "50% 50%")],
    "fribourg": [("fribourg-1.webp", "50% 50%"), ("fribourg-2.webp", "50% 50%"), ("fribourg-accueil-1.webp", "50% 50%"), ("fribourg-accueil-2.webp", "50% 50%")],
    "tarifs": [("pully-1.webp", "50% 50%"), ("hero-granules.webp", "50% 55%"), ("tdah-feedback.webp", "50% 40%")],
    "faq": [("famille.webp", "50% 40%"), ("hero-granules.webp", "50% 55%")],
    "legal": [("pully-1.webp", "50% 50%"), ("hero-granules.webp", "50% 55%")],
    "rdv": [("pully-1.webp", "50% 50%"), ("fribourg-1.webp", "50% 50%")],  # seulement les deux cabinets
    "papa": [("onco-mains.webp", "50% 50%"), ("onco-main-enfant.webp", "50% 50%"), ("onco-plage.webp", "50% 50%")],
    "tdah-article": [("tdah-concentration.webp", "50% 40%"), ("hh-concentration.webp", "50% 35%"), ("tdah-devoirs.webp", "50% 40%"), ("tdah-accompagnement.webp", "50% 40%"), ("granules-bleu.webp", "50% 50%")],
    "blog": [("tdah.webp", "50% 50%"), ("papa.webp", "50% 35%"), ("hero-granules.webp", "50% 55%")],
}
_SIZES = {}


def _img_size(name):
    if name not in _SIZES:
        from PIL import Image
        with Image.open(ROOT / "assets" / "img" / name) as im:
            _SIZES[name] = im.size
    return _SIZES[name]


def slides(root, key, framed=False, alt=""):
    out = []
    for i, (f, pos) in enumerate(SLIDES[key]):
        w, h = _img_size(f)
        cls = "slide is-on" if i == 0 else "slide"
        if not framed:
            cls = "phero-bg " + cls
        a = alt if (framed and i == 0) else ""
        load = ' fetchpriority="high"' if i == 0 else ' loading="lazy"'
        out.append(f'<img class="{cls}" src="{root}assets/img/{f}" alt="{a}" width="{w}" height="{h}"{load} style="object-position:{pos}">')
    return "\n  ".join(out)


# Héro de l'accueil : une photo par prestation, mélangées, avec l'étiquette de la spécialité
HHEAD = [
    ("otite", "50% 40%", "Otites à répétition", "Recurrent ear infections", "homeo"),
    ("insomnie-femme", "60% 50%", "Insomnie chronique", "Chronic insomnia", "insomnie"),
    ("famille-sereine", "50% 40%", "TDAH / TOP", "ADHD / ODD", "parent"),
    ("spm", "50% 30%", "Syndrome prémenstruel", "Premenstrual syndrome", "homeo"),
    ("bebe", "40% 50%", "Bébé & nourrisson", "Babies & infants", "homeo"),
    ("reveil-repose", "50% 40%", "Retrouver le sommeil", "Sleeping well again", "insomnie"),
    ("pere-fille", "55% 40%", "Renforcement positif", "Positive reinforcement", "parent"),
    ("rhume-foins", "50% 45%", "Rhume des foins", "Hay fever", "homeo"),
    ("couple-sommeil", "60% 50%", "Nuits apaisées", "Peaceful nights", "insomnie"),
    ("grossesse", "50% 30%", "Grossesse", "Pregnancy", "homeo"),
    ("parents-epuises", "50% 45%", "Parents épuisés", "Exhausted parents", "parent"),
    ("menopause", "55% 35%", "Ménopause", "Menopause", "homeo"),
    ("reveil-nocturne", "40% 40%", "Réveils nocturnes", "Waking up at night", "insomnie"),
    ("concentration", "60% 30%", "Attention & concentration", "Attention & focus", "parent"),
    ("adolescence", "50% 40%", "Adolescence", "Teenagers", "homeo"),
    ("dentition", "50% 40%", "Poussées dentaires", "Teething", "homeo"),
    ("oncologie", "50% 50%", "Soins de support en oncologie", "Supportive care in oncology", "homeo"),
    ("eczema", "50% 40%", "Eczéma & peau", "Eczema & skin", "homeo"),
]
HHEAD_PART = {
    "homeo": ("Homéopathie", "Homeopathy"),
    "parent": ("Coaching parental", "Parent coaching"),
    "insomnie": ("Coaching en sommeil", "Sleep coaching"),
}

# Texte alternatif des photos du héros de l'accueil : ce que montre la photo, puis le thème de son étiquette
HHEAD_ALT = {
    "otite": ("Fillette qui se tient l’oreille, gênée par une otite – otites à répétition, homéopathie",
              "Little girl holding her ear, bothered by an ear infection – recurrent ear infections, homeopathy"),
    "insomnie-femme": ("Femme éveillée dans son lit en pleine nuit, à côté de son réveil – insomnie chronique, coaching en sommeil",
                       "Woman lying awake in bed at night, next to her alarm clock – chronic insomnia, sleep coaching"),
    "famille-sereine": ("Parents et enfants assis en tailleur, calmes, les yeux fermés – coaching parental TDAH / TOP",
                        "Parents and children sitting cross-legged, calm, eyes closed – ADHD / ODD parent coaching"),
    "spm": ("Femme, les mains sur les tempes, devant un tableau des symptômes du syndrome prémenstruel – homéopathie",
            "Woman with her hands on her temples in front of a board of premenstrual syndrome symptoms – homeopathy"),
    "bebe": ("Nouveau-né endormi, blotti dans les mains de ses parents – homéopathie pour bébé et nourrisson",
             "Newborn asleep, nestled in his parents’ hands – homeopathy for babies and infants"),
    "reveil-repose": ("Femme qui s’étire au réveil dans un lit blanc – coaching en sommeil",
                      "Woman stretching as she wakes up in a white bed – sleep coaching"),
    "pere-fille": ("Un père tape dans la main de sa fille pendant les devoirs – renforcement positif, coaching parental",
                   "A father high-fives his daughter during homework – positive reinforcement, parent coaching"),
    "rhume-foins": ("Femme qui éternue dans un champ de fleurs, rhume des foins – homéopathie",
                    "Woman sneezing in a field of flowers, hay fever – homeopathy"),
    "couple-sommeil": ("Couple qui dort paisiblement – nuits apaisées, insomnie, coaching en sommeil",
                       "Couple sleeping peacefully – peaceful nights, insomnia, sleep coaching"),
    "grossesse": ("Femme enceinte en robe légère – homéopathie pendant la grossesse",
                  "Pregnant woman in a light dress – homeopathy during pregnancy"),
    "parents-epuises": ("Parents épuisés sur le canapé pendant que les enfants courent autour – coaching parental",
                        "Exhausted parents on the sofa while the children run around – parent coaching"),
    "menopause": ("Femme fatiguée qui s’évente pendant une bouffée de chaleur – ménopause, homéopathie",
                  "Tired woman fanning herself during a hot flush – menopause, homeopathy"),
    "reveil-nocturne": ("Parent épuisé réveillé en pleine nuit, l’enfant endormi derrière lui – réveils nocturnes, insomnie",
                        "Exhausted parent woken up in the night, the child asleep behind him – waking up at night, insomnia"),
    "concentration": ("Garçon rêveur à son bureau d’école, la tête dans la main – attention et concentration, coaching parental TDAH",
                      "Daydreaming boy at his school desk, head in his hand – attention and focus, ADHD parent coaching"),
    "adolescence": ("Groupe d’adolescents souriants, classeurs d’école à la main – homéopathie pour adolescents",
                    "Group of smiling teenagers holding school folders – homeopathy for teenagers"),
    "dentition": ("Bébé qui mordille un anneau de dentition dans les bras de sa maman – poussées dentaires, homéopathie",
                  "Baby chewing a teething ring in his mother’s arms – teething, homeopathy"),
    "oncologie": ("Deux mains qui se tendent l’une vers l’autre – soins de support en oncologie",
                  "Two hands reaching out to each other – supportive care in oncology"),
    "eczema": ("Femme qui se gratte le cou à cause d’un eczéma – homéopathie",
               "Woman scratching her neck because of eczema – homeopathy"),
}

# Texte alternatif des autres photos décoratives (menu, fonds de héros, diaporamas, vignettes) :
# elles restent ignorées des lecteurs d'écran (aria-hidden), mais Google et les outils SEO lisent leur description.
IMG_ALT = {
    "hero-granules.webp": ("Granules homéopathiques et fleurs blanches – homéopathie classique",
                           "Homeopathic pills and white flowers – classical homeopathy"),
    "parental-hero.webp": ("Parents et enfants assis en tailleur, calmes, les yeux fermés – coaching parental",
                           "Parents and children sitting cross-legged, calm, eyes closed – parent coaching"),
    "insomnie.webp": ("Femme joyeuse, les bras ouverts au soleil – insomnie, coaching en sommeil",
                      "Joyful woman with open arms in the sunshine – insomnia, sleep coaching"),
    "paola-cabinet.webp": ("Paola Orlando, homéopathe, dans son cabinet devant ses diplômes",
                           "Paola Orlando, homeopath, in her practice in front of her diplomas"),
    "paola-tete.webp": ("Paola Orlando, homéopathe, coach parentale et coach en sommeil",
                        "Paola Orlando, homeopath, parent coach and sleep coach"),
    "paola-bleu.webp": ("Paola Orlando, homéopathe, coach parentale et coach en sommeil",
                        "Paola Orlando, homeopath, parent coach and sleep coach"),
    "emblem.webp": ("HOMEOMED – Paola Orlando", "HOMEOMED – Paola Orlando"),
    "pully-1.webp": ("Salle de consultation lumineuse du cabinet HOMEOMED à Pully",
                     "Bright consultation room at the HOMEOMED practice in Pully"),
    "pully-2.webp": ("Espace de consultation du cabinet HOMEOMED à Pully", "Consultation area at the HOMEOMED practice in Pully"),
    "pully-3.webp": ("Bureau de consultation du cabinet HOMEOMED à Pully", "Consultation desk at the HOMEOMED practice in Pully"),
    "pully-4.webp": ("Salle d’attente du cabinet HOMEOMED à Pully", "Waiting room at the HOMEOMED practice in Pully"),
    "fribourg-1.webp": ("Salle de consultation du cabinet HOMEOMED à Fribourg",
                        "Consultation room at the HOMEOMED practice in Fribourg"),
    "fribourg-2.webp": ("Cabinet HOMEOMED au Centre ITS, Fribourg", "HOMEOMED practice at Centre ITS, Fribourg"),
    "fribourg-accueil-1.webp": ("Accueil du Centre ITS Centre-Ville, Fribourg", "Reception at Centre ITS City Centre, Fribourg"),
    "fribourg-accueil-2.webp": ("Salle d’attente du Centre ITS, Fribourg", "Waiting room at Centre ITS, Fribourg"),
    "famille.webp": ("Famille souriante allongée dans l’herbe", "Smiling family lying in the grass"),
    "enfant-parents.webp": ("Parents qui tiennent tendrement leur nouveau-né", "Parents tenderly holding their newborn"),
    "enfant-granules.webp": ("Enfant malade au lit, une main lui tend des tubes de granules",
                             "A sick child in bed, a hand holding out tubes of granules"),
    "granules-bleu.webp": ("Tube bleu et granules homéopathiques renversés", "Blue tube and spilled homeopathic granules"),
    "orl-garcon.webp": ("Garçon qui se mouche dans un champ de fleurs – rhume des foins",
                        "Boy blowing his nose in a field of flowers – hay fever"),
    "onco-mains.webp": ("Mains qui se tiennent en signe de soutien", "Hands held together in support"),
    "onco-main-enfant.webp": ("Deux mains qui se tendent l’une vers l’autre – soins de support en oncologie",
                              "Two hands reaching out to each other – supportive care in oncology"),
    "onco-plage.webp": ("Femme sereine, les bras ouverts face à la mer", "Serene woman with open arms facing the sea"),
    "papa.webp": ("Paola Orlando et son papa, Cosimo", "Paola Orlando and her father, Cosimo"),
    "tdah.webp": ("Tube bleu et granules homéopathiques renversés – TDAH et homéopathie",
                  "Blue tube and spilled homeopathic granules – ADHD and homeopathy"),
    "tdah-concentration.webp": ("Garçon devant des cubes en bois qui forment le mot TDAH",
                                "Boy in front of wooden blocks spelling TDAH, the French for ADHD"),
    "tdah-devoirs.webp": ("Maman qui aide sa fille à faire ses devoirs", "Mother helping her daughter with her homework"),
    "tdah-accompagnement.webp": ("Famille accompagnant un enfant dans ses devoirs", "Family helping a child with homework"),
    "tdah-feedback.webp": ("Un père tape dans la main de sa fille pendant les devoirs : le feed-back positif",
                           "A father high-fives his daughter during homework: positive feedback"),
    "domaines-complementaires.webp": ("Couple de seniors souriants, tête contre tête, en plein air",
                                      "Smiling older couple, heads together, outdoors"),
    "hh-famille-sereine.webp": ("Parents et enfants assis en tailleur sur le tapis, calmes, les yeux fermés",
                                "Parents and children sitting cross-legged on the mat, calm, eyes closed"),
    "hh-concentration.webp": ("Garçon rêveur à son bureau d’école, la tête dans la main",
                              "Daydreaming boy at his school desk, head in his hand"),
    # logos du bandeau (copie du défilement en boucle)
    "academy.webp": ("The Academy of Classical Homeopathy, Mumbai", "The Academy of Classical Homeopathy, Mumbai"),
    "asca.webp": ("ASCA – Fondation suisse pour les médecines complémentaires", "ASCA – Swiss Foundation for Complementary Medicine"),
    "rme.webp": ("RME – Registre de Médecine Empirique", "RME – Register of Empirical Medicine"),
    "visana.webp": ("Visana", "Visana"),
    "gustave-roussy.webp": ("Gustave Roussy – Cancer Campus Grand Paris", "Gustave Roussy – Cancer Campus Grand Paris"),
    "shisso.webp": ("SHISSO – Société Homéopathique Internationale de Soins de Support en Oncologie",
                    "SHISSO – International Homeopathic Society for Supportive Care in Oncology"),
    "aspedah.webp": ("ASPEDAH – Association suisse romande du TDAH", "ASPEDAH – French-speaking Swiss ADHD association"),
    "hug.webp": ("HUG – Hôpitaux universitaires de Genève", "HUG – Hôpitaux universitaires de Genève"),
    "ortra.webp": ("OrTra MA – Organisation du monde du travail de la médecine alternative suisse",
                   "OrTra MA – Swiss alternative medicine professional organisation"),
}

_IMG_EMPTY_ALT = re.compile(r'<img\b[^>]*\balt=""[^>]*>')


def fill_alts(doc, lang):
    """Donne une description aux images restées sans texte alternatif (alt=""), dans la langue de la page.
    Elles étaient décoratives : aria-hidden les garde hors des lecteurs d'écran, comme avant."""
    k = 1 if lang == "en" else 0

    def fix(m):
        tag = m.group(0)
        src = re.search(r'\bsrc="([^"]+)"', tag)
        alt = IMG_ALT.get(posixpath.basename(src.group(1))) if src else None
        if not alt:
            return tag
        new = f'alt="{html.escape(alt[k])}"' + ("" if "aria-hidden=" in tag else ' aria-hidden="true"')
        return tag.replace('alt=""', new, 1)
    return _IMG_EMPTY_ALT.sub(fix, doc)


_BRIGHT = {}


def _bright(name):
    """Photo claire derrière le texte ? (luminosité moyenne de la zone du texte, à gauche)"""
    if name not in _BRIGHT:
        from PIL import Image, ImageStat
        with Image.open(ROOT / "assets" / "img" / name) as im:
            g = im.convert("L")
            w, h = g.size
            _BRIGHT[name] = ImageStat.Stat(g.crop((0, int(h * .1), int(w * .55), int(h * .75)))).mean[0] >= 170
    return _BRIGHT[name]


def hhead_slides(root, en=False):
    imgs, tags = [], []
    for i, (f, pos, fr, eng, part) in enumerate(HHEAD):
        on = " is-on" if i == 0 else ""
        w, h = _img_size(f"hh-{f}.webp")
        load = ' fetchpriority="high"' if i == 0 else ' loading="lazy"'
        bright = " data-bright" if _bright(f"hh-{f}.webp") else ""
        alt = html.escape(HHEAD_ALT[f][1 if en else 0])
        imgs.append(f'<img class="slide{on}" src="{root}assets/img/hh-{f}.webp" alt="{alt}" width="{w}" height="{h}"{load}{bright} style="object-position:{pos}">')
        part_txt = HHEAD_PART[part][1 if en else 0]
        tags.append(f'<p class="slide-tag hh-tag ec-{part}{on}"><span class="hh-tag-name">{eng if en else fr}</span><span class="hh-tag-part">{part_txt}</span></p>')
    # voile un peu plus marqué quand la photo affichée est claire (le diaporama le met à jour)
    first = " is-bright" if _bright(f"hh-{HHEAD[0][0]}.webp") else ""
    return (f'<div class="hhead-slides slide-stack{first}" aria-hidden="true">\n  ' + "\n  ".join(imgs + tags) + "\n</div>")


def gcabinets(root, en=False):
    """Accueil : note Google + citation, et les deux fiches Google Business (Pully, Fribourg)."""
    T = (lambda fr, e: e if en else fr)
    days = {"pully": T("Du lundi au vendredi", "Monday to Friday"),
            "fribourg": T("Le 2e jeudi du mois", "2nd Thursday of the month")}
    detail = {"pully": T("1er étage, bâtiment Visilab", "1st floor, Visilab building"),
              "fribourg": T("Centre ITS, 3e étage", "ITS Centre, 3rd floor")}
    cards = []
    for k in ("pully", "fribourg"):
        L = LOCATIONS[k]
        cards.append(f"""    <article class="gcab">
      <a class="gcab-img" href="{root}{L['page']}"><img src="{root}assets/img/{L['img']}" alt="{T('Cabinet de', 'Practice in')} {L['short']}" loading="lazy" width="{_img_size(L['img'])[0]}" height="{_img_size(L['img'])[1]}"></a>
      <div class="gcab-body">
        <span class="gcab-g">{icon("google")}{T('Fiche Google', 'Google listing')}</span>
        <h3>{T('Cabinet de', 'Practice in')} {L['short']}</h3>
        <p class="gcab-line">{icon("pin")}<span>{L['street']}, {L['zip']} {L['city']}<br><small>{detail[k]}</small></span></p>
        <p class="gcab-line">{icon("calendar")}<span>{days[k]}</span></p>
        <div class="gcab-actions">
          <a class="btn btn-primary btn-sm" href="{L['maps']}" target="_blank" rel="noopener">{T('Voir sur Google', 'View on Google')}</a>
          <a class="gcab-link" href="{root}{L['page']}">{T('Le cabinet', 'The practice')} {icon("arrow")}</a>
        </div>
      </div>
    </article>""")
    quote = T("«&nbsp;Paola est une femme bienveillante, à l’écoute, passionnée et investie. Très à l’aise avec les enfants, elle permet un complément parfait au suivi pédiatrique.&nbsp;»",
              "“Paola is a kind, attentive, passionate and committed woman. Very much at ease with children, she is the perfect complement to paediatric care.”")
    who = T("Julian S., avis Google", "Julian S., Google review (translated from French)")
    return f"""<section class="gcabs" aria-labelledby="gcabs-title">
  <div class="container gcabs-in">
    <div class="gcabs-intro">
      <span class="eyebrow">{T('Mes deux cabinets', 'My two practices')}</span>
      <h2 id="gcabs-title">{T('Retrouvez-moi sur Google', 'Find me on Google')}</h2>
      <a class="gcabs-score" href="{GOOGLE_REVIEWS}" target="_blank" rel="noopener">{icon("google", "g-logo")}<span class="n">{T('4,9', '4.9')}</span><span class="m"><span class="stars">★★★★★</span><br>{T('17 avis Google', '17 Google reviews')}</span></a>
      <blockquote>{quote}</blockquote>
      <p class="gcabs-who">{who}</p>
      <a class="btn btn-ghost" href="{GOOGLE_WRITE_REVIEW}" target="_blank" rel="noopener">{T('Laisser un avis', 'Leave a review')}</a>
    </div>
    <div class="gcabs-cards">
{chr(10).join(cards)}
      <a class="gcab-local" href="{LOCALCH}" target="_blank" rel="noopener">
        <img src="{root}assets/img/local-ch.webp" alt="local.ch" width="56" height="56" loading="lazy">
        <span class="gcab-local-t">{T('Retrouvez-moi aussi sur local.ch', 'Also find me on local.ch')}</span>
        <span class="btn btn-primary btn-sm">{T('Voir sur local.ch', 'View on local.ch')}</span>
      </a>
    </div>
  </div>
</section>"""


# Accueil : ruban défilant sous le héro — pastilles avec icône couleur du service
MARQUEE = [
    ("shield", "homeo", "Homéopathe diplômée fédérale", "Swiss federally certified homeopath"),
    ("users", "parent", "Coaching parental · méthode Barkley®", "Parent coaching · Barkley® method"),
    ("moon", "insomnie", "Coach en sommeil pour adultes", "Sleep coach for adults"),
    ("google", "", "4,9 ★ sur Google", "4.9 ★ on Google"),
    ("child", "homeo", "Du nourrisson à l’adulte", "From newborns to adults"),
    ("heart", "parent", "TDAH / TOP : des outils concrets", "ADHD / ODD: practical tools"),
    ("leaf", "homeo", "Reconnue par les assurances médecines complémentaires", "Recognised by complementary medicine insurers"),
    ("pin", "", "Pully/Lausanne & Fribourg", "Pully/Lausanne & Fribourg"),
    ("video", "insomnie", "Aussi en visio", "Also by video call"),
]


TCCI_PILLS = [  # textes exacts de la maquette de Paola
    ("moon", "Formée à l’Introduction à la TCC-I – HUG, département de psychiatrie", "Trained in the Introduction to CBT-I – HUG, Department of Psychiatry"),
    ("pin", "Pully/Lausanne · Fribourg", "Pully/Lausanne · Fribourg"),
    ("video", "Visio partout en Suisse", "Video calls anywhere in Switzerland"),
    ("message", "Français · Italiano · English", "Français · Italiano · English"),
]


BARKLEY_PILLS = [  # repris des textes de la page coaching parental
    ("users", "Méthode Barkley®", "Barkley® method"),
    ("child", "Enfants de 6 à 12 ans", "Children aged 6 to 12"),
    ("steps", "8 à 10 séances pas à pas", "8 to 10 step-by-step sessions"),
    ("pin", "Pully/Lausanne · Fribourg", "Pully/Lausanne · Fribourg"),
    ("video", "Visio partout en Suisse", "Video calls anywhere in Switzerland"),
    ("message", "Français · Italiano · English", "Français · Italiano · English"),
]


HOMEO_PILLS = [  # repris des textes du site (homéopathie)
    ("shield", "Homéopathe diplômée fédérale", "Federally certified homeopath"),
    ("leaf", "Homéopathie classique", "Classical homeopathy"),
    ("users", "Bébés, enfants, femmes et adultes", "Babies, children, women and adults"),
    ("card", "Reconnue ASCA · RME · Visana", "Recognised by ASCA · RME · Visana"),
    ("pin", "Pully/Lausanne · Fribourg", "Pully/Lausanne · Fribourg"),
    ("message", "Français · Italiano · English", "Français · Italiano · English"),
]


# Pages « À propos », cabinets : mots-clés repris des textes du site
ABOUT_PILLS = {
    "about": [
        ("shield", "Homéopathe diplômée fédérale", "Swiss federally certified homeopath"),
        ("family", "Coach parentale · méthode Barkley", "Parent coach · Barkley method"),
        ("moon", "Coach en sommeil pour adultes", "Sleep coach for adults"),
        ("card", "Reconnue ASCA · RME · Visana", "Recognised by ASCA · RME · Visana"),
        ("pin", "Pully/Lausanne · Fribourg", "Pully/Lausanne · Fribourg"),
        ("message", "Français · Italiano · English", "Français · Italiano · English"),
    ],
    "pully": [
        ("pin", "Place Neuve 1, 1009 Pully", "Place Neuve 1, 1009 Pully"),
        ("calendar", "Du lundi au vendredi", "Monday to Friday"),
        ("elevator", "1er étage, bâtiment Visilab", "1st floor, Visilab building"),
        ("train", "Gare de Pully à 1 minute à pied", "Pully station, 1 minute on foot"),
        ("clock", "Sur rendez-vous uniquement", "By appointment only"),
        ("message", "Français · Italiano · English", "Français · Italiano · English"),
    ],
    "fribourg": [
        ("pin", "Rue de la Banque 4, 1700 Fribourg", "Rue de la Banque 4, 1700 Fribourg"),
        ("calendar", "Le 2e jeudi du mois", "2nd Thursday of the month"),
        ("elevator", "Centre ITS, 3e étage", "Centre ITS, 3rd floor"),
        ("train", "Gare de Fribourg à 3 minutes à pied", "Fribourg station, 3 minutes on foot"),
        ("clock", "Sur rendez-vous uniquement", "By appointment only"),
        ("message", "Français · Italiano · English", "Français · Italiano · English"),
    ],
}


def bstart_cta(root, img, alt="", title="Et si on commençait&nbsp;?",
               text="La première consultation permet de poser les bases d’un suivi structuré et individualisé. Je vous reçois à Pully/Lausanne et un jeudi par mois à Fribourg.",
               pos="50% 50%", phone=True):
    """Appel final en carte, avec ou sans photo (même bloc que la fin des pages coaching / homéopathie).
    phone=False : seulement le bouton de rendez-vous, sans le numéro de téléphone."""
    if img:
        w, h = _img_size(img)
        photo = f'\n      <figure class="bstart-photo"><img src="{root}assets/img/{img}" alt="{alt}" width="{w}" height="{h}" loading="lazy" style="object-position:{pos}"></figure>'
    else:
        photo = ""
    tel = f'<a class="btn btn-outline-light btn-lg" href="{PHONE_LINK}">{icon("phone")}{PHONE}</a>' if phone else ""
    return f"""<section class="section bstart-sec" id="rdv">
  <div class="container">
    <div class="bstart{' has-photo' if img else ''} reveal">{photo}
      <div class="bstart-txt">
      <h2>{title}</h2>
      <p>{text}</p>
      <div class="bbtns center">{rdv_btn(root, "Prendre rendez-vous", "btn btn-light btn-lg")}{tel}</div>
      </div>
    </div>
  </div>
</section>"""

def tcci_tape(en=False, pills=None):
    """Pages Coaching en sommeil et Barkley : mots-clés qui défilent lentement en bas du héro."""
    pills = pills or TCCI_PILLS
    pill = lambda ic, t, role: f'<span class="tp-pill"{role}><b>{icon(ic)}</b>{t}</span>'
    one = "".join(pill(ic, e if en else fr, ' role="listitem"') for ic, fr, e in pills)
    dup = "".join(pill(ic, e if en else fr, "") for ic, fr, e in pills)
    return (f'<div class="itape"><div class="itape-row"><div class="itape-track">'
            f'<div class="itape-set" role="list" aria-label="{"At a glance" if en else "En bref"}">{one}<span class="itape-rep" aria-hidden="true">{dup * 2}</span></div>'
            f'<div class="itape-set" aria-hidden="true">{dup * 3}</div></div></div></div>')


def marquee(en=False):
    items = "".join(f'<span class="mq-item{(" ec-" + c) if c else ""}"><b>{icon(ic)}</b>{e if en else fr}</span>' for ic, c, fr, e in MARQUEE)
    return (f'<div class="emarquee" aria-hidden="true">\n  <div class="emarquee-track">\n    {items}\n    {items}\n  </div>\n</div>')


def urgences(root, en=False):
    """Encart « Urgences homéopathiques » (accueil et page Homéopathie) : contact direct par WhatsApp."""
    T = (lambda fr, e: e if en else fr)
    sy = T(["Fièvre", "Otite", "Grippe", "Refroidissement", "Maux de gorge", "Sinusite", "Toux", "Poussée dentaire", "Cystite", "Gastro"],
           ["Fever", "Ear infection", "Flu", "Cold", "Sore throat", "Sinusitis", "Cough", "Teething", "Cystitis", "Stomach bug"])
    chips = "".join(f"<li>{x}</li>" for x in sy)
    return f"""<section class="urg-wrap">
  <div class="container">
    <div class="urg reveal">
      <div class="urg-ico" aria-hidden="true">{icon("medkit")}</div>
      <div class="urg-txt">
        <span class="urg-kicker">{T('Consultation rapide', 'Quick appointment')}</span>
        <h2>{T('Urgences homéopathiques', 'Homeopathic emergencies')}</h2>
        <p>{T('Besoin d’une consultation homéopathique rapide pour vous ou votre enfant&nbsp;?', 'Need a quick homeopathic consultation for yourself or your child?')}</p>
        <ul class="urg-chips">{chips}</ul>
        <p class="urg-note">{T('Ces consultations ne remplacent pas votre médecin de famille ou votre pédiatre. En cas d’urgence vitale, appelez le <strong>144</strong>.', 'These consultations do not replace your GP or paediatrician. In a life-threatening emergency, call <strong>144</strong>.')}</p>
      </div>
      <div class="urg-cta">
        <a class="btn urg-call" href="{WHATSAPP}" target="_blank" rel="noopener">{icon("whatsapp")}{T('Écrire sur WhatsApp', 'Message on WhatsApp')}</a>
        <a class="urg-link" href="{root}prendre-rdv/">{T('ou prendre rendez-vous en ligne', 'or book online')} {icon("arrow")}</a>
      </div>
    </div>
  </div>
</section>"""


def expand(body, root):
    """Remplace les gabarits {{...}} présents dans les pages."""
    def repl(m):
        key = m.group(1).strip()
        if key == "root":
            return root
        if key in ("urgences", "urgences-en"):
            return urgences(root, en=key.endswith("-en"))
        if key in ("tcci-tape", "tcci-tape-en"):
            return tcci_tape(key.endswith("-en"))
        if key in ("homeo-tape", "homeo-tape-en"):
            return tcci_tape(key.endswith("-en"), HOMEO_PILLS)
        if key.startswith(("w:", "h:")):
            w, h = _img_size(key[2:])
            return str(w if key[0] == "w" else h)
        if key.startswith("tape:"):
            k = key[5:]
            return tcci_tape(k.endswith("-en"), ABOUT_PILLS[k.removesuffix("-en")])
        if key.startswith("bstart:"):
            # {{bstart:image|alt|position}} ou {{bstart:image|alt|position|cab:pully}} (titre et texte du rendez-vous au cabinet)
            # Rendez-vous en ligne seulement (OneDoc) : plus de numéro de téléphone dans ce bloc (« sans-tel » reste accepté).
            parts = key[7:].split("|") + ["", "", ""]
            img, alt, pos, kind = parts[0], parts[1], parts[2] or "50% 50%", parts[3]
            if kind.startswith("cab:"):
                return bstart_cta(root, img, alt, "Votre rendez-vous à " + LOCATIONS[kind[4:]]["short"],
                                  "Réservez en ligne 24h/24 sur OneDoc.", pos, phone=False)
            return bstart_cta(root, img, alt, pos=pos, phone=False)
        if key in ("barkley-tape", "barkley-tape-en"):
            return tcci_tape(key.endswith("-en"), BARKLEY_PILLS)
        if key in ("marquee", "marquee-en"):
            return marquee(en=key.endswith("-en"))
        if key in ("gcabinets", "gcabinets-en"):
            return gcabinets(root, en=key.endswith("-en"))
        if key in ("hhead-slides", "hhead-slides-en"):
            return hhead_slides(root, en=key.endswith("-en"))
        if key.startswith("slides:"):
            return slides(root, key[7:])
        if key.startswith("slides-in:"):
            k, _, alt = key[10:].partition("|")
            return slides(root, k, framed=True, alt=alt)
        if key.startswith("icon:"):
            return icon(key[5:])
        if key == "rdv":
            return rdv_btn(root)
        if key.startswith("rdv:"):
            label, _, cls = key[4:].partition("|")  # {{rdv:Libellé}} ou {{rdv:Libellé|classes}}
            return rdv_btn(root, label, cls or "btn btn-primary")
        if key == "rdv-light":
            return rdv_btn(root, "Prendre rendez-vous", "btn btn-light btn-lg")
        if key == "rdv-teal":
            return rdv_btn(root, cls="btn btn-teal")
        if key == "cta":
            return cta_band(root)
        if key == "contact":
            return contact_block(root)
        if key == "reviews":
            return reviews_block()
        if key.startswith("include:"):
            return (ROOT / "src" / "partials" / f"{key[8:]}.html").read_text(encoding="utf-8")
        if key.startswith("funnel-cab:"):
            return cta_band(root, "Votre rendez-vous à " + LOCATIONS[key[11:]]["short"],
                            "Réservez en ligne 24h/24 sur OneDoc.")
        if key == "lieux" or key.startswith("lieux:"):
            return lieux_block(root, key.split(":", 1)[1] if ":" in key else "homeo")
        if key == "appel":
            return appel_btn(root)
        if key == "appel-light":
            return appel_btn(root, "btn btn-light btn-lg")
        if key in ("appel-tcci", "appel-tcci-light"):
            # Page Insomnie : l'appel découverte se demande sur sa page dédiée (questionnaire + créneau).
            cls = "btn btn-light btn-lg" if key.endswith("light") else "btn btn-primary btn-lg"
            return f'<a class="{cls}" href="{root}{APPEL_SOMMEIL_URL}">{icon("phone")}Réserver mon appel découverte gratuit</a>'
        if key.startswith("deco:"):
            return deco(key[5:])
        if key == "emblem-badge":
            return f'<span class="meetband-emblem">{emblem_img(root)}</span>'
        if key == "drop-crown":
            return drop_crown()
        if key == "signature" or key.startswith("signature:"):
            role = key.split(":", 1)[1] if ":" in key else ""
            name = "Paola Orlando" + (f" · {role}" if role else "")
            return (f'<div class="sig-wrap reveal"><div class="signature"><span class="sig" aria-hidden="true">Paola Orlando</span>'
                    f'<span class="sig-name">{name}</span></div>{emblem_img(root, "sig-emblem")}</div>')
        if key == "universes":
            return universe_cards(root)
        if key == "parent-cards":
            return parent_cards(root)
        if key.startswith("services-ville:"):
            return services_ville(root, key[15:])
        if key == "funnel" or key.startswith("funnel:"):
            return cta_band(root)
        if key == "funnel-card" or key.startswith("funnel-card:"):
            return funnel_illustration(root)
        if key == "faq-bubbles":
            return faq_bubbles()
        if key == "svc-filter":
            return svc_filter(root)
        if key == "svc-tiles":
            return svc_tiles(root)
        if key == "svc-tabs":
            return svc_tabs(root)
        if key == "svc-profiles":
            return svc_profiles(root)
        if key == "svc-catalog":
            return svc_catalog(root)
        if key == "disclaimer" or key.startswith("disclaimer:"):
            return disclaimer(key.split(":", 1)[1] if ":" in key else "all")
        if key == "hours":
            return hours_list()
        consts = {"phone": PHONE, "phone-link": PHONE_LINK, "email": EMAIL, "whatsapp": WHATSAPP,
                  "formaction": FORM_ENDPOINT, "formkey": WEB3FORMS_KEY, "site": SITE_URL,
                  "onedoc": ONEDOC, "map-pully": MAP_PULLY, "map-fribourg": MAP_FRIBOURG,
                  "gmaps-pully": GMAPS_PULLY, "gmaps-fribourg": GMAPS_FRIBOURG,
                  "google-reviews": GOOGLE_REVIEWS, "google-write": GOOGLE_WRITE_REVIEW, "rts-url": RTS_URL}
        if key in consts:
            return consts[key]
        raise KeyError(f"Gabarit inconnu : {{{{{key}}}}}")

    # deux passes : les blocs peuvent contenir eux-mêmes {{root}}
    for _ in range(3):
        body = re.sub(r"\{\{([^}]+)\}\}", repl, body)
    return body


# Anciennes adresses → nouvelles (301). Les anciennes pages WordPress étaient à la racine ;
# on couvre aussi /mes-specialites/<page>/ au cas où ces adresses existent encore ailleurs.
_HOMEO_MOVES = {
    "enfant-et-adolescent/": "homeopathie/#enfant-adolescent",
    "equilibre-feminin-et-hormonal/": "homeopathie/#feminin",
    "orl-allergies-peau/": "homeopathie/#orl",
    "homeopathie-soins-support-oncologie/": "homeopathie/#oncologie",
}
REDIRECTS = {
    "declaration-de-confidentialite/": "mentions-legales/",
    "politique-de-cookies-ue/": "mentions-legales/",
    "mes-specialites/": "homeopathie/",
    **_HOMEO_MOVES,
    **{"mes-specialites/" + o: n for o, n in _HOMEO_MOVES.items()},
    # Déc. 2026 : les quatre pages de l'homéopathie sont regroupées sur une seule page
    "homeopathie/enfant-et-adolescent/": "homeopathie/#enfant-adolescent",
    "homeopathie/equilibre-feminin-et-hormonal/": "homeopathie/#feminin",
    "homeopathie/orl-allergies-peau/": "homeopathie/#orl",
    "homeopathie/soins-support-oncologie/": "homeopathie/#oncologie",
    "en/homeopathy/children-and-teens/": "en/homeopathy/#enfant-adolescent",
    "en/homeopathy/womens-hormonal-health/": "en/homeopathy/#feminin",
    "en/homeopathy/ent-allergies-skin/": "en/homeopathy/#orl",
    "en/homeopathy/supportive-cancer-care/": "en/homeopathy/#oncologie",
    "tcc-sommeil/": "coaching-sommeil/",
    "insomnie-tcc-i/": "coaching-sommeil/",  # déc. 2026 : la TCC-I devient le coaching en sommeil
    "bebe-allaitement-sommeil/": "accompagnement-parental/",
    "cancer-et-homeopathie/": "soin-de-support-en-oncologie-histoire-personnelle/",
    # Version anglaise
    "en/specialties/": "en/homeopathy/",
    "en/children-and-teens/": "en/homeopathy/#enfant-adolescent",
    "en/womens-hormonal-health/": "en/homeopathy/#feminin",
    "en/ent-allergies-skin/": "en/homeopathy/#orl",
    "en/supportive-cancer-care/": "en/homeopathy/#oncologie",
    "en/cbt-for-insomnia/": "en/sleep-coaching/",
    "en/insomnia-cbt-i/": "en/sleep-coaching/",
    "en/baby-breastfeeding-sleep/": "en/parent-coaching/",
}
if BARKLEY_LIVE:
    REDIRECTS.update({
        "accompagnement-tdah/": "accompagnement-parental/",
        "en/adhd-support/": "en/parent-coaching/",
        "accompagnement-parental/tdah-methode-barkley/": "accompagnement-parental/",
        "en/parent-coaching/adhd-barkley-method/": "en/parent-coaching/",
    })


# ---------------------------------------------------------------------------
# Moteurs de recherche et assistants IA (ChatGPT, Google AI Overviews et Gemini, Copilot, Perplexity, Claude…)
#  - robots.txt : leurs robots sont nommément autorisés à lire tout le site public ;
#  - llms.txt : le plan du site pour les IA (format llmstxt.org) ; llms-full.txt : le texte intégral des pages.
# Rien n'est rédigé ici : titres, descriptions et textes sont repris tels quels des pages publiées.
# ---------------------------------------------------------------------------
AI_BOTS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User",          # OpenAI (ChatGPT)
           "Googlebot", "Google-Extended",                      # Google (recherche, AI Overviews, Gemini)
           "Bingbot",                                           # Microsoft (Bing, Copilot)
           "PerplexityBot", "Perplexity-User",                  # Perplexity
           "ClaudeBot", "Claude-SearchBot", "Claude-User",      # Anthropic (Claude)
           "Applebot", "Applebot-Extended",                     # Apple (Siri, Apple Intelligence)
           "Amazonbot", "meta-externalagent", "DuckAssistBot", "MistralAI-User", "CCBot"]


def robots_txt():
    bots = "".join(f"User-agent: {b}\n" for b in AI_BOTS)
    return ("# Moteurs de recherche et assistants IA : tout le site public peut être lu.\n"
            "User-agent: *\nAllow: /\n\n"
            f"{bots}Allow: /\n\n"
            f"# Résumé du site pour les assistants IA : {SITE_URL}llms.txt (texte intégral : {SITE_URL}llms-full.txt)\n"
            f"Sitemap: {SITE_URL}sitemap.xml\n")


class _PageText(HTMLParser):
    """Texte visible du <main> d'une page publiée, découpé en blocs (titres, paragraphes, listes)."""
    VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
    # Formulaires, boutons et liens-boutons, menus, images vectorielles et doublons décoratifs (aria-hidden, inert) : ignorés
    SKIP = {"script", "style", "svg", "noscript", "template", "form", "button", "select", "textarea", "iframe", "nav", "dialog"}
    BLOCK = {"h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "dt", "dd", "blockquote", "figcaption", "summary", "address", "tr", "caption"}
    WRAP = {"main", "div", "section", "article", "header", "footer", "aside", "figure", "ul", "ol", "dl", "details", "table", "tbody", "thead"}
    HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_main = self.skipping = 0
        self.stack, self.kinds, self.buf, self.blocks = [], [], [], []
        self.after_end = False

    def _space(self):
        if self.buf and not self.buf[-1][-1:].isspace():
            self.buf.append(" ")

    def flush(self):
        text = re.sub(r"\s+", " ", "".join(self.buf)).strip()
        self.buf = []
        if text:
            kind = self.kinds[-1] if self.kinds else "p"
            if kind == "p":  # paragraphe dans un élément de liste ou une citation
                kind = next((k for k in reversed(self.kinds) if k in ("li", "dd", "blockquote")), "p")
            self.blocks.append((kind, text))

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in self.VOID:
            if tag == "br" and self.in_main and not self.skipping:
                self._space()
            return
        cls = (a.get("class") or "").split()
        skip = (tag in self.SKIP or a.get("aria-hidden") == "true" or "hidden" in a or "inert" in a
                or any(c == "btn" or c.startswith("btn-") for c in cls))
        # petite ligne d'accroche placée dans un titre (accueil) : gardée comme ligne à part, avant le titre
        kicker = tag == "span" and "eyebrow" in cls and bool(self.kinds) and self.kinds[-1] in self.HEADINGS
        self.stack.append((tag, skip, kicker))
        if tag == "main":
            self.in_main += 1
        if skip:
            self.skipping += 1
        elif self.in_main and not self.skipping:
            if tag in self.BLOCK or tag in self.WRAP or kicker:
                self.flush()
                if tag in self.BLOCK or kicker:
                    self.kinds.append("p" if kicker else tag)
            elif self.after_end or tag == "small":  # deux éléments accolés (<span>…</span><span>…</span>) : séparés
                self._space()
            if tag in ("td", "th") and self.buf:
                self.buf.append("| ")
        self.after_end = False

    def handle_endtag(self, tag):
        if tag in self.VOID or not any(t == tag for t, _, _ in self.stack):
            return
        while self.stack:
            t, skip, kicker = self.stack.pop()
            if skip:
                self.skipping -= 1
            elif self.in_main and not self.skipping and (t in self.BLOCK or t in self.WRAP or kicker):
                self.flush()
                if t in self.BLOCK or kicker:
                    self.kinds.pop()
            if t == "main":
                self.in_main -= 1
            if t == tag:
                break
        self.after_end = True

    def handle_data(self, data):
        if self.in_main and not self.skipping:
            self.buf.append(data)
            self.after_end = False


def page_markdown(html_doc, seen):
    """Contenu d'une page en Markdown simple. Les longs passages déjà repris d'une autre page
    (avis, bandeaux d'appel, mentions répétées) ne sont pas répétés."""
    p = _PageText()
    p.feed(html_doc)
    p.close()
    lines = []
    for kind, text in p.blocks:
        if kind[0] == "h" and kind[1:].isdigit():
            lines.append(("h", int(kind[1]), text))
            continue
        if len(text) >= 80:
            if text in seen:
                continue
            seen.add(text)
        if kind == "dd" and lines and lines[-1][0] == "dt":
            lines[-1] = ("li", 0, f"{lines[-1][2]} – {text}")
        else:
            lines.append((kind, 0, text))
    # Titres restés sans contenu (leur section n'était faite que de passages déjà repris) : retirés
    keep = []
    for i, (kind, level, text) in enumerate(lines):
        if kind == "h":
            nxt = next(((k, l) for k, l, _ in lines[i + 1:]), None)
            if nxt is None or (nxt[0] == "h" and nxt[1] <= level):
                continue
        keep.append((kind, level, text))
    out = []
    for kind, level, text in keep:
        if kind == "h":
            out.append("\n" + "#" * min(level + 1, 6) + " " + text + "\n")
        elif kind in ("li", "dt"):
            out.append("- " + text)
        elif kind == "summary":
            out.append("\n**" + text + "**")
        elif kind == "blockquote":
            out.append("> " + text)
        else:
            out.append("\n" + text + "\n" if out and out[-1].startswith("- ") else text + "\n")
    md = "\n".join(out)
    return re.sub(r"\n{3,}", "\n\n", md).strip()


def _short_title(title):
    return re.sub(r"\s*[|–-]\s*HOMEOMED\b.*$", "", title).strip()


def _cabinet_days(html_doc):
    """Réponse de la FAQ du cabinet « Quels jours consultez-vous… » / « Which days do you see patients… »."""
    for m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', html_doc, re.S):
        data = json.loads(m.group(1))
        for item in (data.get("@graph", [data]) if isinstance(data, dict) else data):
            if isinstance(item, dict) and item.get("@type") == "FAQPage":
                for q in item.get("mainEntity", []):
                    if re.search(r"jours? consultez-vous|days? do you see patients", q.get("name", ""), re.I):
                        return q["acceptedAnswer"]["text"]
    return ""


def llms_files(built):
    """llms.txt (plan du site pour les IA) et llms-full.txt (texte intégral), à partir des pages publiées."""
    by_path = {meta["path"]: (meta, doc) for meta, doc in built}
    groups_fr = [("Homéopathie", ["homeopathie/", "faq/"]),
                 ("Coaching parental", ["accompagnement-parental/", "accompagnement-parental/appel-decouverte/"]),
                 ("Coaching en sommeil", ["coaching-sommeil/", "coaching-sommeil/appel-decouverte/"]),
                 ("Le cabinet", ["", "qui-suis-je/", "cabinet-pully/", "cabinet-fribourg/", "tarifs-remboursements/"]),
                 ("Blog", ["blog/"] + [m["path"] for m, _ in built if m.get("nav") == "blog" and m["path"] != "blog/" and not m["path"].startswith("en/")])]
    legal = [m["path"] for m, _ in built if not m.get("nav")]
    listed_fr = [p for _, paths in groups_fr for p in paths if p in by_path]
    rest_fr = [m["path"] for m, _ in built if not m["path"].startswith("en/") and m["path"] not in listed_fr + legal]
    order_en = []
    for p in listed_fr + rest_fr:
        en = PATHS.get(p)
        if en in by_path and en not in order_en:
            order_en.append(en)
    order_en += [m["path"] for m, _ in built if m["path"].startswith("en/") and m["path"] not in order_en and m["path"] not in legal]

    def link(p):
        meta = by_path[p][0]
        return f"- [{_short_title(meta['title'])}]({SITE_URL}{p}): {meta['description']}"

    home_fr, home_en = by_path[""][0], by_path.get("en/", ({}, ""))[0]
    rdv = by_path.get("prendre-rdv/", ({}, ""))[0]
    out = [f"# {ORGANISATION['name']}", "", f"> {home_fr['description']}", ""]
    if home_en:
        out += [home_en["description"], ""]
    out += ["## Contact", "",
            f"- Téléphone : {PHONE}",
            f"- E-mail : {EMAIL}",
            f"- WhatsApp : {WHATSAPP}"]
    if rdv:
        out.append(f"- [{_short_title(rdv['title'])}]({SITE_URL}prendre-rdv/): {rdv['description']}")
    for loc in LOCATIONS.values():
        days = _cabinet_days(by_path[loc["page"]][1]) if loc["page"] in by_path else ""
        out.append(f"- [{loc['name']}]({SITE_URL}{loc['page']}): {loc['street']}, {loc['zip']} {loc['city']} – {loc['detail']}. "
                   + (days or loc["days"] + "."))
    for title, paths in groups_fr:
        out += ["", f"## {title}", ""] + [link(p) for p in paths if p in by_path]
    out += ["", "## English", ""] + [link(p) for p in order_en]
    out += ["", "## Optional", ""] + [link(p) for p in legal]
    (ROOT / "llms.txt").write_text("\n".join(out) + "\n", encoding="utf-8")

    seen = set()
    full = [f"# {ORGANISATION['name']}", "", f"> {home_fr['description']}", "",
            f"Plan du site : {SITE_URL}llms.txt", ""]
    order = listed_fr + rest_fr + order_en + legal
    for p in order:
        meta, doc = by_path[p]
        full += ["", "---", "", f"# {meta['title']}", "", f"Source : {SITE_URL}{p}", "", f"> {meta['description']}", "",
                 page_markdown(doc, seen)]
    (ROOT / "llms-full.txt").write_text(re.sub(r"\n{3,}", "\n\n", "\n".join(full)).strip() + "\n", encoding="utf-8")
    return len(order)


def main():
    pages = []
    built = []  # pages publiques (méta, HTML) : llms.txt et llms-full.txt
    sources = [(f, "fr") for f in sorted(SRC.glob("*.html"))] + [(f, "en") for f in sorted(SRC_EN.glob("*.html"))]
    for f, lang in sources:
        raw = f.read_text(encoding="utf-8")
        m = re.match(r"\s*<!--meta\s+(\{.*?\})\s*-->\s*", raw, re.S)
        if not m:
            raise SystemExit(f"{f.name} : bloc meta manquant")
        meta = json.loads(m.group(1))
        meta.setdefault("lang", lang)
        if meta.get("retire_if") == "barkley" and BARKLEY_LIVE:
            continue  # remplacée par la page Barkley (redirection 301)
        out = page(meta, raw[m.end():])
        path = meta["path"]
        dest = ROOT / (path if path.endswith(".html") else path + "index.html")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(out, encoding="utf-8")
        if path != "404.html" and not meta.get("noindex"):
            pages.append(path)
            built.append((meta, out))
        print("✓", dest.relative_to(ROOT))

    # Redirections des anciennes adresses WordPress
    for old, new in REDIRECTS.items():
        d = ROOT / old
        d.mkdir(parents=True, exist_ok=True)
        up = "../" * (old.strip("/").count("/") + 1)
        (d / "index.html").write_text(
            f'<!doctype html><html lang="fr-CH"><head><meta charset="utf-8"><title>Redirection…</title>'
            f'<meta name="robots" content="noindex"><link rel="canonical" href="{SITE_URL}{new}">'
            f'<meta http-equiv="refresh" content="0; url={up}{new}"></head>'
            f'<body><p><a href="{up}{new}">Cette page a été déplacée.</a></p></body></html>\n', encoding="utf-8")
    # « 301! » : force la redirection même si une page de repli existe à l'ancienne adresse (Netlify)
    # Code du serveur et sources du site : jamais servis tels quels.
    hidden = ["/netlify/*", "/node_modules/*", "/src/*", "/package.json", "/package-lock.json", "/build.py",
              "/i18n.py", "/README.md", "/__pycache__/*", "/shots/*", "/wordpress/*"]
    # Espace admin à l'adresse du cabinet : admin.homeomed.ch (domaine ajouté sur Netlify) ouvre /admin/.
    (ROOT / "_redirects").write_text(
        f"https://{ADMIN_HOST}/ /admin/ 301!\n" +
        "".join(f"{h} /404.html 404!\n" for h in hidden) +
        "".join(f"/{o} /{n} 301!\n/{o.rstrip('/')} /{n} 301!\n" for o, n in REDIRECTS.items()), encoding="utf-8")
    print(f"✓ {len(REDIRECTS)} redirections")


    (ROOT / "assets" / "css" / "themes.css").write_text(themes_css() + "\n", encoding="utf-8")
    print(f"✓ assets/css/themes.css ({len(THEMES)} univers de service)")

    today = date.today().isoformat()
    def alt(p):
        fr = PATHS_EN2FR.get(p, p)
        en = PATHS.get(fr)
        if en is None or en not in pages:
            return ""
        return (f'<xhtml:link rel="alternate" hreflang="fr-CH" href="{SITE_URL}{fr}"/>'
                f'<xhtml:link rel="alternate" hreflang="en" href="{SITE_URL}{en}"/>')
    urls = "\n".join(f"  <url><loc>{SITE_URL}{p}</loc><lastmod>{today}</lastmod>{alt(p)}</url>" for p in pages)
    (ROOT / "sitemap.xml").write_text(
        f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n{urls}\n</urlset>\n',
        encoding="utf-8")
    (ROOT / "robots.txt").write_text(robots_txt(), encoding="utf-8")
    print(f"✓ sitemap.xml ({len(pages)} pages)")
    print(f"✓ robots.txt, llms.txt et llms-full.txt ({llms_files(built)} pages)")


if __name__ == "__main__":
    main()
