#!/usr/bin/env python3
"""Construit le thème WordPress « HOMEOMED » à partir du site déjà généré.

    python3 build.py                 # 1. le site (pages FR/EN, sitemap, redirections…)
    python3 wordpress/build_theme.py # 2. le thème : wordpress/dist/homeomed/ et le .zip à téléverser

Le thème sert sur le WordPress de homeomed.ch exactement les mêmes pages que la version Netlify :
mêmes adresses, même design, mêmes balises SEO, redirections des anciennes adresses.
Chaque page est rangée dans site/pages/<id>.php (texte HTML intact, illisible directement depuis le web) ;
les images, styles et scripts sont dans assets/. Le code PHP commun est dans wordpress/theme/.

Repères remplacés par le thème au moment d'afficher une page :
  %%HM_ASSETS%%  dossier assets du thème        %%HM_HOME%%   adresse du site WordPress
  %%HM_API%%     serveur Netlify (créneaux)      %%HM_MAIN%%   contenu de la page (<main>)
  %%HM_FAQ_LD%%  données FAQ pour Google         <!--hm-->     séparation entre deux sections (blocs modifiables)
"""
import argparse
import datetime
import html
import json
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
THEME_SRC = ROOT / "wordpress" / "theme"
SITE = "https://homeomed.ch/"
API_DEFAULT = "https://homeomedv2.netlify.app"
SLUG = "homeomed"
# Dossiers du dépôt qui ne sont pas des pages du site
NOT_PAGES = {"node_modules", "src", "admin", "netlify", "wordpress", "shots", "__pycache__", ".git", "assets"}
# Fichiers servis à la racine du site
ROOT_FILES = {
    "/robots.txt": ("robots.txt", "text/plain; charset=utf-8", {}),
    "/sitemap.xml": ("sitemap.xml", "application/xml; charset=utf-8", {}),
    "/llms.txt": ("llms.txt", "text/plain; charset=utf-8", {"X-Robots-Tag": "noindex"}),
    "/llms-full.txt": ("llms-full.txt", "text/plain; charset=utf-8", {"X-Robots-Tag": "noindex"}),
}
# En-têtes propres à certaines pages (mêmes règles que _headers sur Netlify)
PAGE_HEADERS = {
    "/mon-rendez-vous/": {"X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer", "Cache-Control": "no-cache"},
}
# Noms des pages sans fil d'Ariane
SHORT_LABELS = {"/": "Accueil", "/en/": "Home", "/mon-rendez-vous/": "Mon rendez-vous", "__404": "Page introuvable (404)"}
# Pages qui ne deviennent pas des pages modifiables (application ou page d'erreur)
NOT_EDITABLE = {"/mon-rendez-vous/", "__404"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
TOKEN = re.compile(r"<!--.*?-->|<(script|style|textarea)\b[^>]*>.*?</\1\s*>|<(/?)([a-zA-Z][\w:-]*)\b(?:[^>\"']|\"[^\"]*\"|'[^']*')*?(/?)>", re.S)


def fail(msg):
    sys.exit("Erreur : " + msg)


def markers(s, version):
    """Remplace les adresses du site Netlify par les repères du thème."""
    s = re.sub(r'(=")(?:\.\./)*assets/', r"\1%%HM_ASSETS%%/", s)       # ../assets/… (pages) et assets/… (accueil)
    s = s.replace('="/assets/', '="%%HM_ASSETS%%/')                     # /assets/… (page 404)
    s = s.replace(SITE + "assets/", "%%HM_ASSETS%%/")                   # images de partage et données structurées
    s = re.sub(r'((?:href|src|action)=")/(?!/)', r"\1%%HM_HOME%%/", s)  # liens /… (page 404)
    s = s.replace(SITE, "%%HM_HOME%%/")                                 # adresses absolues du site
    # Styles et scripts : la version du thème dans l'adresse, pour que les navigateurs prennent les nouveaux fichiers
    s = re.sub(r'(%%HM_ASSETS%%/(?:css|js)/[\w.-]+\.(?:css|js))"', r'\1?ver=' + version + '"', s)
    return s


def top_level_chunks(inner):
    """Découpe le contenu de <main> en éléments de premier niveau (une section = un bloc modifiable)."""
    chunks, depth, start, stack = [], 0, None, []
    for m in TOKEN.finditer(inner):
        tok = m.group(0)
        if tok.startswith("<!--") or m.group(1):   # commentaire, script, style : un tout
            if depth == 0:
                chunks.append((m.start(), m.end()))
            continue
        closing, name, selfclose = m.group(2) == "/", m.group(3).lower(), m.group(4) == "/"
        if closing:
            if not stack or stack[-1] != name:
                fail(f"balise </{name}> inattendue dans <main>")
            stack.pop()
            depth -= 1
            if depth == 0:
                chunks.append((start, m.end()))
        elif name in VOID or selfclose:
            if depth == 0:
                chunks.append((m.start(), m.end()))
        else:
            if depth == 0:
                start = m.start()
            stack.append(name)
            depth += 1
    if depth:
        fail("balise non fermée dans <main> : " + "/".join(stack))
    # Texte entre deux éléments : rattaché à l'élément suivant (le dernier garde la fin)
    out, pos = [], 0
    for _, b in chunks:
        out.append(inner[pos:b])
        pos = b
    if out:
        out[-1] += inner[pos:]
    return [c.strip("\n") for c in out if c.strip()]


def nowdoc(value, tag):
    if tag in value:
        fail("repère de fin présent dans le texte")
    return f"<<<'{tag}'\n{value}\n{tag}\n"


def php_array(d, tag):
    """Tableau PHP dont les longs textes sont en nowdoc (rien n'y est interprété par PHP)."""
    parts = ["<?php\n// Fichier généré par wordpress/build_theme.py : ne pas modifier à la main.\ndefined('ABSPATH') || exit;\nreturn array(\n"]
    for k, v in d.items():
        parts.append(f"'{k}' => " + nowdoc(v, tag) + ",\n")
    parts.append(");\n")
    return "".join(parts)


def php_string(value, tag):
    """Fichier PHP qui renvoie un texte (robots.txt, sitemap.xml…)."""
    return ("<?php\n// Fichier généré par wordpress/build_theme.py : ne pas modifier à la main.\n"
            "defined('ABSPATH') || exit;\nreturn " + nowdoc(value, tag).rstrip("\n") + ";\n")


def php_value(v, ind=0):
    pad = "\t" * ind
    if isinstance(v, dict):
        if not v:
            return "array()"
        inner = ",\n".join(f"{pad}\t{php_value(k)} => {php_value(x, ind + 1)}" for k, x in v.items())
        return "array(\n" + inner + ",\n" + pad + ")"
    if isinstance(v, (list, tuple)):
        return "array(" + ", ".join(php_value(x, ind) for x in v) + ")"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, int):
        return str(v)
    s = str(v)
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"


def git_rev():
    try:
        return subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        return "?"


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default=str(ROOT / "wordpress" / "dist"), help="dossier de sortie")
    args = ap.parse_args()
    out_dir = pathlib.Path(args.out).resolve()
    theme = out_dir / SLUG
    now = datetime.datetime.now()
    version = now.strftime("%Y.%m.%d.%H%M")
    tag = "HMEND_" + secrets.token_hex(6).upper()

    if not (ROOT / "sitemap.xml").exists() or not (ROOT / "_redirects").exists():
        fail("site non généré : lancer d'abord python3 build.py")

    # Redirections permanentes des anciennes adresses (mêmes règles que _redirects sur Netlify)
    redirects = {}
    for line in (ROOT / "_redirects").read_text(encoding="utf-8").splitlines():
        p = line.split()
        if len(p) >= 3 and p[2].startswith("301") and p[0].endswith("/"):
            redirects[p[0]] = p[1]

    sitemap_order = ["/" + u for u in re.findall(r"<loc>https://homeomed\.ch/([^<]*)</loc>", (ROOT / "sitemap.xml").read_text(encoding="utf-8"))]

    # Pages
    sources = []
    for f in sorted(ROOT.rglob("index.html")):
        rel = f.relative_to(ROOT).as_posix()
        if rel.split("/")[0] in NOT_PAGES:
            continue
        path = "/" + rel[: -len("index.html")]
        if path in redirects:
            continue  # page de repli d'une ancienne adresse : remplacée par une vraie redirection
        sources.append((path, f))
    sources.append(("__404", ROOT / "404.html"))
    known = {p for p, _ in sources}
    missing = [p for p in sitemap_order if p not in known]
    if missing:
        fail("pages du sitemap introuvables : " + ", ".join(missing))

    if theme.exists():
        shutil.rmtree(theme)
    (theme / "site" / "pages").mkdir(parents=True)
    (theme / "site" / "files").mkdir(parents=True)

    pages = {}
    # Ordre dans l'administration : pages françaises (accueil d'abord), puis anglaises, par adresse
    for n, (path, f) in enumerate(sorted(sources, key=lambda x: (x[0].startswith("/en/"), x[0] not in ("/", "/en/"), x[0]))):
        s = f.read_text(encoding="utf-8")
        m = re.search(r'(<main id="contenu">)(.*?)(</main>)', s, re.S)
        if not m:
            fail(f"{path} : <main id=\"contenu\"> introuvable")
        title = html.unescape(re.search(r"<title>(.*?)</title>", s, re.S).group(1)).strip()
        lang = re.search(r'<html lang="([^"]+)"', s).group(1)
        noindex = bool(re.search(r'<meta name="robots" content="[^"]*noindex', s))
        chunks = top_level_chunks(m.group(2))
        main_html = "\n<!--hm-->\n".join(chunks)
        shell = s[: m.start(2)] + "\n%%HM_MAIN%%\n" + s[m.end(2):]
        faq = ""
        fm = re.search(r'<script type="application/ld\+json">(\{"@context": "https://schema\.org", "@type": "FAQPage".*?)</script>', shell, re.S)
        if fm:
            faq = fm.group(0)
            shell = shell.replace(faq, "%%HM_FAQ_LD%%", 1)
        shell = re.sub(r"<html([^>]*)>", r'<html\1 data-api="%%HM_API%%">', shell, count=1)
        shell, main_html, faq = (markers(x, version) for x in (shell, main_html, faq))
        for x in (shell, main_html):
            if re.search(r'(?:href|src)="(?:\.\./)*assets/|(?:href|src)="/[^/]', x):
                fail(f"{path} : adresse d'image ou de style non convertie")
        pid = "accueil" if path == "/" else ("erreur-404" if path == "__404" else path.strip("/").replace("/", "--"))
        if not re.fullmatch(r"[a-z0-9-]+", pid):
            fail(f"identifiant de page invalide : {pid}")
        (theme / "site" / "pages" / f"{pid}.php").write_text(php_array({"shell": shell, "main": main_html, "faq": faq}, tag), encoding="utf-8")
        # Nom court de la page dans l'administration : celui du fil d'Ariane (« Coaching en sommeil », « Tarifs »…)
        crumb = re.search(r'<nav class="breadcrumbs"[^>]*>.*?<li aria-current="page">(.*?)</li>', s, re.S)
        label = (html.unescape(re.sub(r"<[^>]+>", "", crumb.group(1))).strip() if crumb else
                 SHORT_LABELS.get(path) or re.sub(r"\s+[|–-]\s+HOMEOMED$", "", title))
        pages[path] = {
            "id": pid, "label": ("EN · " if lang == "en" else "") + label, "lang": "en" if lang == "en" else "fr",
            "order": n, "noindex": noindex, "editable": path not in NOT_EDITABLE,
            "headers": PAGE_HEADERS.get(path, {}), "sections": len(chunks),
        }

    files = {}
    for url, (name, ctype, headers) in ROOT_FILES.items():
        body = (ROOT / name).read_text(encoding="utf-8").replace(SITE, "%%HM_HOME%%/")
        php_name = name.replace(".", "-") + ".php"
        (theme / "site" / "files" / php_name).write_text(php_string(body, tag), encoding="utf-8")
        files[url] = {"file": php_name, "type": ctype, "headers": headers, "binary": False}
    shutil.copy2(ROOT / "favicon.ico", theme / "favicon.ico")
    files["/favicon.ico"] = {"file": "favicon.ico", "type": "image/x-icon", "headers": {}, "binary": True}

    site_map = {"version": version, "built": now.strftime("%d.%m.%Y %H:%M"), "commit": git_rev(), "api": API_DEFAULT,
                "pages": pages, "redirects": redirects, "files": files}
    (theme / "site" / "map.php").write_text(
        "<?php\n// Fichier généré par wordpress/build_theme.py : ne pas modifier à la main.\ndefined('ABSPATH') || exit;\nreturn "
        + php_value(site_map) + ";\n", encoding="utf-8")

    # Code du thème, images, styles, scripts
    for f in THEME_SRC.rglob("*"):
        if f.is_file():
            dest = theme / f.relative_to(THEME_SRC)
            dest.parent.mkdir(parents=True, exist_ok=True)
            if f.suffix in (".php", ".css", ".txt"):
                dest.write_text(f.read_text(encoding="utf-8").replace("{{VERSION}}", version).replace("{{COMMIT}}", site_map["commit"]), encoding="utf-8")
            else:
                shutil.copy2(f, dest)
    # Seulement les fichiers utilisés par les pages, les styles ou les scripts (plus les licences des polices)
    used_text = "".join(f.read_text(encoding="utf-8") for _, f in sources)
    used_text += "".join(f.read_text(encoding="utf-8") for f in (ROOT / "assets").rglob("*") if f.suffix in (".css", ".js"))
    skipped = []
    for f in sorted((ROOT / "assets").rglob("*")):
        if not f.is_file() or f.name == ".DS_Store":
            continue
        rel = f.relative_to(ROOT / "assets").as_posix()
        if f.suffix not in (".css", ".js") and not f.name.startswith("LICENSE") and rel not in used_text:
            skipped.append(rel)
            continue
        dest = theme / "assets" / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, dest)
    for d in [theme / "site", theme / "site" / "pages", theme / "site" / "files", theme / "inc"]:
        (d / "index.php").write_text("<?php\n// Silence.\n", encoding="utf-8")

    # .zip à téléverser (dossier homeomed/ à la racine du zip, comme WordPress l'attend)
    out_dir.mkdir(parents=True, exist_ok=True)
    zpath = out_dir / f"homeomed-wordpress-{now:%Y-%m-%d}.zip"
    if zpath.exists():
        zpath.unlink()
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in sorted(theme.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(out_dir).as_posix())
    n_pages = sum(1 for p in pages if p != "__404")
    print(f"Thème {SLUG} {version} : {n_pages} pages + 404, {len(redirects)} redirections, "
          f"{sum(p['sections'] for p in pages.values())} sections, {len(skipped)} fichiers inutilisés laissés de côté")
    print(f"→ {zpath} ({zpath.stat().st_size / 1e6:.1f} Mo)")


if __name__ == "__main__":
    main()
