// Contrôle visuel de l'outil pro : ouvre chaque page sur ordinateur, iPad et
// téléphone et relève les défauts de mise en page qu'un œil voit tout de suite.
//
//   npm run controle:visuel -- [--base http://localhost:3001] [--admin http://localhost:3000]
//                              [--pages /app,/app/devis] [--formats ordi,ipad,tel]
//                              [--devis <id>] [--partage <jeton de page client>]
//                              [--langue nl-BE] (langue du navigateur, fr-BE par défaut)
//
// Défauts relevés (une ligne par défaut, code de sortie 1 s'il y en a) :
//   coin-coupe      un texte touche le coin arrondi d'un cadre qui masque ce qui dépasse
//   texte-coupe     un texte dépasse de son cadre masqué sans points de suspension
//   recouvert       un bouton, un lien ou un champ est caché par un autre élément
//   debord-page     la page défile de côté : un élément sort de la fenêtre (liste
//                   des éléments fautifs ; html et body ne masquent plus rien)
//   hauteurs        des boutons alignés sur une même ligne n'ont pas la même hauteur
//   decentre        le libellé d'un bouton n'est pas centré en hauteur dans sa pilule
//   rangee          deux commandes côte à côte ont la même boîte, mais le texte ou
//                   l'icône de l'une est plus haut ou plus bas que chez l'autre
//   survol-choisi   sous la souris, un choix sélectionné perd son marquage (sur ordinateur)
//   champ-style     des champs à remplir d'une même page n'ont pas le même fond
//   cible-tactile   une commande du panneau admin fait moins de 44 px au doigt
//   zoom-saisie     un champ admin sous 16 px risque de provoquer un zoom à la saisie
//   texte-deborde   le libellé d'un bouton dépasse du bouton et passe sur ses voisins
//   hors-ecran      un bouton, un lien ou un champ sort de l'écran sur le côté, même
//                   quand la page masque ce qui dépasse (barre du haut coupée à 1280 px)
//   tronque         un texte est coupé par des points de suspension ou limité en lignes
//                   (sauf data-coupe-admise="raison" : barre compacte, nom entier ailleurs)
//   chevauche       deux textes d'une même couche sont posés l'un sur l'autre
//   mot-coupe       un mot est partagé sur deux lignes (sauf un mot plus large que sa colonne)
//   ligne-longue    une ligne de texte dépasse la mesure du design system (--mesure)
//   (data-apercu : page de carnet ou planche dessinée, textes posés librement,
//   exclue des contrôles de texte)
//   page-erreur     la page répond en erreur ou affiche la page d'erreur de l'outil
//   redirection     la page renvoie ailleurs (rôle erroné, session absente)
//   attendu         un contenu attendu manque (titre, message du lien expiré)
//   action-absente  le bouton d'un état à ouvrir est introuvable
//   devis-absent    aucun devis : les pages de devis n'ont pas été contrôlées
//   axe             violation d'accessibilité sérieuse ou critique relevée par axe-core
//                   (WCAG 2.2 A et AA) ; --axe - saute ce contrôle
//
// Un contrôle qui saute une vue échoue (audit, constat 85). Pour vérifier le
// contrôle lui-même : --ajouter <page,…> ajoute des pages, --etat <page,sélecteur>
// ajoute un état à ouvrir ; une page en erreur ou un bouton absent le fait échouer.
//
// Base aux noms longs et deux serveurs de démo en une commande, comme sur chaque
// PR : npm run controle:visuel:complet (scripts/controle-visuel-complet.sh).
//
// Le serveur doit tourner en mode démo (APP_DEMO_MODE=true). --base sert la vue
// architecte (APP_DEMO_AS), --admin la vue Mikado Deco ; l'un ou l'autre peut manquer.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium, devices } from "playwright";

// Constat 28 (audit du 14/12/2026) : axe-core tourne sur chaque vue.
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Violations sérieuses ou critiques de la vue ouverte, une ligne par règle. */
async function accessibilite(page) {
  // Évalué par le protocole du navigateur : la CSP de l'outil ne s'y applique pas.
  await page.evaluate(AXE);
  const violations = await page.evaluate(
    (tags) => window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] }).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")) }))),
    AXE_TAGS,
  );
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ["axe", `${v.id} (${v.impact}) : ${v.help} · ${v.nodes.slice(0, 3).join(", ")}${v.nodes.length > 3 ? ` et ${v.nodes.length - 3} autres` : ""}`]);
}

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);

const FORMATS = {
  ordi: { viewport: { width: 1440, height: 900 } },
  ipad: { ...devices["iPad Mini"], viewport: { width: 820, height: 1180 } },
  "ipad-paysage": { ...devices["iPad Mini landscape"], viewport: { width: 1180, height: 820 } },
  portable: { viewport: { width: 1280, height: 800 } },
  "petit-ordi": { viewport: { width: 1024, height: 768 } },
  tel: devices["iPhone 13"],
  "tel-300": { ...devices["iPhone SE"], viewport: { width: 300, height: 568 } },
  "tel-320": { ...devices["iPhone SE"], viewport: { width: 320, height: 568 } },
  "grand-ecran": { viewport: { width: 1920, height: 1080 } },
};

const PAGES_ARCHI = [
  "/app",
  "/app/devis",
  "/app/catalogue",
  "/app/catalogue?devis=:devis",
  "/app/catalogue/:fiche",
  "/app/quotes/:devis",
  "/app/quotes/:devis/moodboard",
  "/app/quotes/:devis/journal",
  "/app/quotes/:devis/carnet",
  "/app/carnets",
  "/app/marques",
  ...(process.env.ARCHITECT_SAMPLES === "true" ? ["/app/echantillons?onglet=selection"] : []),
  ...(process.env.ARCHITECT_SAMPLES === "true" ? ["/app/echantillons"] : []),
  "/app/parrainage",
  "/app/cabinet",
  "/app/compte",
];
const PAGES_PUBLIQUES = ["/connexion", "/mot-de-passe-oublie", "/nouveau-mot-de-passe/lien-expire", "/inscription", "/conditions", ...(args.partage ? [`/d/${args.partage}`] : [])];
const ETATS = [
  ["/app/quotes/:devis/journal", null, ".project-journal header button"],
  ["/app", ["tel", "tel-320", "ipad"], ".pro-nav-toggle"],
  ["/app/catalogue/:fiche", null, ".product-photo-open"],
  ["/app/catalogue", null, ".dock-pick-quote > button"],
  ["/app/catalogue?devis=:devis", null, ".dock-pick-room > button"],
  ["/app/catalogue", null, ".price-view-menu > button"],
  ["/app/catalogue/:fiche", null, ".price-view-menu > button"],
];
const ATTENDUS = {
  "/nouveau-mot-de-passe/lien-expire": /expir|verlopen|niet meer geldig/i,
  "/connexion": /connexion|mot de passe|aanmelden|wachtwoord|sign in|password/i,
};
if (args.etat) ETATS.push([args.etat.split(",")[0], null, args.etat.split(",").slice(1).join(",")]);
const ETATS_ADMIN = [
  ["/app/admin", ["ordi", "ipad", "tel-320"], "#admin-daily > [data-slot=collapsible-trigger]"],
  ["/app/marques", null, ".brand-edit-open"],
  ["/app/a-facturer", null, 'button:has-text("Comparer un CSV")'],
  ["/app/utilisateurs", ["ordi", "tel-320"], ".access-people .row-menu > button"],
  ["/app/utilisateurs", null, ".access-create > [data-slot=collapsible-trigger]"],
  ["/app/utilisateurs", ["ordi", "tel-320"], ".class-card > [data-slot=collapsible-trigger]"],
];
const PAGES_ADMIN = ["/app", "/app/admin", "/app/statistiques", "/app/parrainage", "/app/marques", "/app/activite", "/app/matieres", "/app/utilisateurs", "/app/commandes", "/app/a-facturer", "/app/devis", "/app/demandes", "/app/compte"];

const only = args.pages ? args.pages.split(",") : null;
const formats = (args.formats ?? Object.keys(FORMATS).join(",")).split(",");
const targets = [];
if (args.base !== "-") targets.push(["archi", args.base ?? "http://localhost:3001", PAGES_ARCHI]);
if (args.admin && args.admin !== "-") targets.push(["admin", args.admin, PAGES_ADMIN]);
if (args.public !== "-") targets.push(["public", args.public ?? targets[0]?.[1] ?? "http://localhost:3001", PAGES_PUBLIQUES]);
if (args.ajouter) targets[0][2] = [...targets[0][2], ...args.ajouter.split(",")];

function inspect() {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const label = (e) => {
    const t = (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ");
    const cls = [...e.classList].slice(0, 2).join(".");
    return `${e.tagName.toLowerCase()}${cls ? "." + cls : ""}${t ? ` « ${t.slice(0, 40)} »` : ""}`;
  };
  const modal = [...document.querySelectorAll('dialog:modal, [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')].at(-1);
  const visible = (e) => {
    if (modal && !modal.contains(e)) return false;
    // Menu de navigation ouvert (constat 52) : la page derrière est inerte, hors
    // d'atteinte comme derrière une fenêtre modale. Elle n'est pas contrôlée.
    if (e.closest("[inert]")) return false;
    const cs = getComputedStyle(e);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return false;
    if (e.closest("dialog:not([open]), details:not([open]) > :not(summary), [hidden], .visually-hidden, .sr-only")) return false;
    return true;
  };
  const panel = document.querySelector('[data-espace-pro="admin"] .admin-panel');
  if (panel && matchMedia("(pointer: coarse)").matches) {
    const controls = panel.querySelectorAll(
      '.orders-tabs a, [data-slot="button"], button[data-size="icon"], [data-slot="toggle-group-item"], [data-slot="collapsible-trigger"]',
    );
    for (const el of controls) {
      if (!visible(el)) continue;
      const { width, height } = el.getBoundingClientRect();
      if (width < 44 || height < 44)
        out.push(["cible-tactile", `${label(el)} mesure ${Math.round(width)} × ${Math.round(height)} px`]);
    }
    for (const el of panel.querySelectorAll('[data-slot="input"], [data-slot="native-select"], [data-slot="textarea"]')) {
      if (!visible(el)) continue;
      const size = getComputedStyle(el).fontSize;
      if (parseFloat(size) < 16) out.push(["zoom-saisie", `${label(el)} en ${size}`]);
    }
  }
  for (const badge of document.querySelectorAll(".mk-logo-pro")) {
    if (!visible(badge)) continue;
    const mark = badge.closest(".mk-logo").querySelector(".mk-logo-mark");
    const center = (el) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2;
    };
    if (Math.abs(center(mark) - center(badge)) > 1)
      out.push(["logo", "le cadre Pro est décalé par rapport au logo Mikado"]);
  }
  const textRects = (root) => {
    const rects = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.trim() || !n.parentElement || !visible(n.parentElement)) continue;
      // Page de carnet, planche : textes posés librement par l'architecte.
      if (n.parentElement.closest("[data-apercu]")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1) rects.push({ r, node: n.parentElement });
    }
    return rects;
  };

  for (const e of document.querySelectorAll("body *")) {
    if (!visible(e)) continue;
    const cs = getComputedStyle(e);
    const clips = [cs.overflowX, cs.overflowY].some((v) => v === "hidden" || v === "clip");
    if (!clips) continue;
    if (cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none") continue;
    const b = e.getBoundingClientRect();
    const bl = parseFloat(cs.borderLeftWidth), bt = parseFloat(cs.borderTopWidth);
    const br = parseFloat(cs.borderRightWidth), bb = parseFloat(cs.borderBottomWidth);
    const box = { l: b.left + bl, t: b.top + bt, r: b.right - br, b: b.bottom - bb };
    const radius = {
      tl: parseFloat(cs.borderTopLeftRadius), tr: parseFloat(cs.borderTopRightRadius),
      bl: parseFloat(cs.borderBottomLeftRadius), br: parseFloat(cs.borderBottomRightRadius),
    };
    const scale = Math.min(1,
      b.width / (radius.tl + radius.tr), b.width / (radius.bl + radius.br),
      b.height / (radius.tl + radius.bl), b.height / (radius.tr + radius.br),
    );
    let reported = false;
    for (const { r, node } of textRects(e)) {
      if (reported) break;
      if (node !== e && node.closest("[style*='overflow'], .ellipsis")) continue;
      // ignorer ce qui est sous un autre cadre masquant plus proche (il est contrôlé à son
      // tour) ou dans une zone qui défile (on y fait défiler le texte jusqu'à soi)
      let p = node, inner = false;
      while (p && p !== e) { const pc = getComputedStyle(p); if (p !== node && [pc.overflowX, pc.overflowY].some((v) => v !== "visible")) { inner = true; break; } if (pc.textOverflow === "ellipsis") { inner = true; break; } p = p.parentElement; }
      if (inner) continue;
      const tol = 1.5;
      if ((cs.overflowX === "hidden" || cs.overflowX === "clip") && (r.left < box.l - tol || r.right > box.r + tol) && r.right > box.l && r.left < box.r) {
        out.push(["texte-coupe", `${label(node)} dépasse de ${label(e)}`]);
        reported = true; continue;
      }
      const corners = [
        ["tl", box.l, box.t, r.left, r.top, 1, 1],
        ["tr", box.r, box.t, r.right, r.top, -1, 1],
        ["bl", box.l, box.b, r.left, r.bottom, 1, -1],
        ["br", box.r, box.b, r.right, r.bottom, -1, -1],
      ];
      for (const [k, cx, cy, tx, ty, sx, sy] of corners) {
        const rad = radius[k] * scale;
        if (!rad || rad < 3) continue;
        const ox = cx + sx * rad, oy = cy + sy * rad;
        const inSquare = (tx - cx) * sx < rad && (ty - cy) * sy < rad && (tx - cx) * sx > -tol && (ty - cy) * sy > -tol;
        if (!inSquare) continue;
        const px = tx + sx * 1, py = ty + sy * Math.min(3, r.height * 0.2);
        if ((px - ox) * sx >= 0 || (py - oy) * sy >= 0) continue;
        if (Math.hypot(px - ox, py - oy) > rad + 0.5) {
          out.push(["coin-coupe", `${label(node)} est rogné par le coin arrondi (${rad}px) de ${label(e)}`]);
          reported = true;
          break;
        }
      }
    }
  }

  for (const e of document.querySelectorAll("button, a, label, summary, th, td, h1, h2, h3, h4, .pill, .badge, [class*='status']")) {
    if (!visible(e)) continue;
    const cs = getComputedStyle(e);
    if (cs.textOverflow === "ellipsis") continue;
    if (![cs.overflowX].some((v) => v === "hidden" || v === "clip")) continue;
    if (e.scrollWidth > e.clientWidth + 2) out.push(["texte-coupe", `${label(e)} : ${e.scrollWidth - e.clientWidth}px de texte masqué`]);
  }

  for (const e of document.querySelectorAll("button, a.button, summary")) {
    if (!visible(e)) continue;
    const cs = getComputedStyle(e);
    if (cs.overflowX !== "visible" || cs.textOverflow === "ellipsis") continue;
    const boxed = cs.borderTopWidth !== "0px" || !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor);
    if (!boxed) continue;
    if (e.scrollWidth > e.clientWidth + 2) out.push(["texte-deborde", `${label(e)} : libellé plus large que le bouton de ${e.scrollWidth - e.clientWidth}px`]);
  }

  for (const e of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, summary")) {
    if (!visible(e)) continue;
    const cs = getComputedStyle(e);
    if (cs.pointerEvents === "none") continue;
    const r = e.getBoundingClientRect();
    const x = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1), y = r.top + r.height / 2;
    if (y < 0 || y > vh || r.right < 0 || r.left > vw) continue;
    if (["checkbox", "radio", "file", "range"].includes(e.type) && cs.opacity !== "1") continue;
    let offStrip = false;
    for (let sc = e.parentElement; sc && sc !== document.body; sc = sc.parentElement) {
      const cs2 = getComputedStyle(sc);
      const sr = sc.getBoundingClientRect();
      if ((cs2.overflowX === "auto" || cs2.overflowX === "scroll") && sc.scrollWidth > sc.clientWidth + 1)
        if (x < sr.left + 4 || x > sr.right - 4) offStrip = true;
      if ((cs2.overflowY === "auto" || cs2.overflowY === "scroll") && sc.scrollHeight > sc.clientHeight + 1)
        if (y < sr.top + 4 || y > sr.bottom - 4) offStrip = true;
    }
    if (offStrip) continue;
    const top = document.elementFromPoint(x, y);
    if (!top || e.contains(top) || top.contains(e)) continue;
    if (top.tagName === "LABEL" && (top.control === e || top.contains(e))) continue;
    if (e.labels && [...e.labels].some((l) => l.contains(top))) continue;
    const dropdown = top.closest('[data-slot="dropdown-menu-content"][data-state="open"]');
    if (dropdown && !dropdown.contains(e)) continue;
    const popper = top.closest("[data-radix-popper-content-wrapper]");
    if (popper?.querySelector('[role="menu"][data-state="open"]') && !popper.contains(e)) continue;
    const menu = top.closest("details[open]");
    if (menu && !menu.contains(e) && getComputedStyle(top).position !== "static") continue;
    if (menu && !menu.contains(e) && [...menu.querySelectorAll(":scope > :not(summary)")].some((p) => p.contains(top) && ["absolute", "fixed"].includes(getComputedStyle(p).position))) continue;
    const pinned = (() => { for (let p = top; p; p = p.parentElement) { const pos = getComputedStyle(p).position; if (pos === "fixed" || pos === "sticky") return p; } return null; })();
    const pr0 = pinned?.getBoundingClientRect();
    const band = pinned && (pr0.width >= vw * 0.6 || (pr0.height < vh * 0.3 && (pr0.top < 24 || pr0.bottom > vh - 24)));
    if (pinned && !pinned.contains(e)) {
      const scrollers = [];
      for (let sc = e.parentElement; sc && sc !== document.body; sc = sc.parentElement) {
        const o = getComputedStyle(sc).overflowY;
        if ((o === "auto" || o === "scroll") && sc.scrollHeight > sc.clientHeight + 1 && (band || sc.contains(pinned))) scrollers.push(sc);
      }
      if (band) scrollers.push(document.scrollingElement);
      const pr = pinned.getBoundingClientRect();
      const coversTop = pr.top + pr.height / 2 < vh / 2;
      const canReveal = scrollers.some((sc) => coversTop ? sc.scrollTop > 1 : sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1);
      if (canReveal) continue;
    }
    out.push(["recouvert", `${label(e)} est caché par ${label(top)}`]);
  }

  const fields = [...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]):not([type=search]), select, textarea")]
    .filter((e) => visible(e) && !e.readOnly && !e.disabled && !e.closest("h1, h2, h3, h4, .lot-heading, .lot-row .product-name, .catalogue-filters, .list-toolbar, .catalog-filters, .catalogue-search, .brands-search"));
  const fill = (e) => {
    for (let x = e; x; x = x.parentElement) {
      const bg = getComputedStyle(x).backgroundColor;
      if (!/rgba\(.*,\s*0\)$/.test(bg) && bg !== "transparent") return bg;
    }
    return "transparent";
  };
  const styles = new Map();
  for (const e of fields) {
    const k = fill(e);
    if (!styles.has(k)) styles.set(k, []);
    styles.get(k).push(e);
  }
  if (styles.size > 1) {
    const [, main] = [...styles].sort((a, b) => b[1].length - a[1].length)[0];
    for (const [, list] of styles) if (list !== main) for (const e of list.slice(0, 3))
      out.push(["champ-style", `${label(e)}${e.name ? ` (${e.name})` : ""} n'a pas le fond des autres champs`]);
  }

  for (const e of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, summary")) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.right <= vw + 1 && r.left >= -1) continue;
    if (r.right <= 0 || r.left >= vw) continue;
    let scroller = false;
    for (let sc = e.parentElement; sc && sc !== document.body; sc = sc.parentElement) {
      const o = getComputedStyle(sc).overflowX;
      if ((o === "auto" || o === "scroll") && sc.scrollWidth > sc.clientWidth + 1) { scroller = true; break; }
    }
    if (scroller) continue;
    if (getComputedStyle(e).position === "fixed" && (r.right < 0 || r.left > vw)) continue;
    out.push(["hors-ecran", `${label(e)} sort de l'écran (${Math.round(r.left)}–${Math.round(r.right)} px pour ${vw} px)`]);
  }

  // 4. défilement horizontal de la page (constat 9) : html et body ne masquent
  // plus ce qui dépasse, la page défile dès qu'un élément sort de la fenêtre.
  // On nomme les éléments fautifs les plus hauts (pas leurs enfants), hors des
  // zones qui défilent ou masquent elles-mêmes.
  const sw = document.documentElement.scrollWidth;
  if (sw > window.innerWidth) {
    const contained = (e) => {
      for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return true;
      }
      return false;
    };
    const over = (e) => visible(e) && e.getBoundingClientRect().right > window.innerWidth + 1 && !contained(e);
    const wide = [...document.querySelectorAll("body *")].filter((e) => over(e) && !(e.parentElement && over(e.parentElement)));
    const list = wide.slice(0, 5).map((e) => `${label(e)} jusqu'à ${Math.round(e.getBoundingClientRect().right)} px`);
    out.push([
      "debord-page",
      `la page défile de ${sw - window.innerWidth}px de côté${list.length ? ` : ${list.join(" ; ")}${wide.length > 5 ? ` (+ ${wide.length - 5})` : ""}` : ""}`,
    ]);
  }

  const btns = [...document.querySelectorAll("button, a.button, label.button, summary")].filter((e) => {
    if (!visible(e)) return false;
    const cs = getComputedStyle(e);
    const boxed = cs.borderTopWidth !== "0px" || !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor);
    return boxed && !e.closest(".text-button, nav [role=tablist]") && !e.classList.contains("text-button");
  });
  const rows = new Map();
  for (const e of btns) {
    const r = e.getBoundingClientRect();
    let parent = e.parentElement;
    for (let i = 0; i < 2 && parent && getComputedStyle(parent).display.includes("contents"); i++) parent = parent.parentElement;
    const key = `${Math.round((r.top + r.bottom) / 2 / 3)}`;
    const k = parent;
    if (!rows.has(k)) rows.set(k, new Map());
    const m = rows.get(k);
    if (!m.has(key)) m.set(key, []);
    m.get(key).push([e, Math.round(r.height)]);
  }
  for (const m of rows.values()) for (const list of m.values()) {
    const hs = [...new Set(list.map(([, h]) => h))];
    if (list.length > 1 && Math.max(...hs) - Math.min(...hs) > 2) {
      out.push(["hauteurs", list.map(([e, h]) => `${label(e)} ${h}px`).join(" / ")]);
    }
  }
  for (const e of btns) {
    const r = e.getBoundingClientRect();
    if (r.height > 64) continue;
    const lines = textRects(e).filter(({ node }) => !node.closest("svg"));
    if (!lines.length) continue;
    const top = Math.min(...lines.map(({ r }) => r.top)), bottom = Math.max(...lines.map(({ r }) => r.bottom));
    const cs = getComputedStyle(e);
    const boxTop = r.top + parseFloat(cs.borderTopWidth), boxBottom = r.bottom - parseFloat(cs.borderBottomWidth);
    const gap = (top - boxTop) - (boxBottom - bottom);
    if (Math.abs(gap) > 4) out.push(["decentre", `${label(e)} : libellé ${gap > 0 ? "trop bas" : "trop haut"} de ${Math.round(Math.abs(gap) / 2)}px`]);
  }

  const inner = (e) => {
    const parts = textRects(e).filter(({ node }) => !node.closest("svg")).map(({ r }) => r);
    for (const g of e.querySelectorAll("svg, img")) if (visible(g) && !g.closest("[data-apercu]")) { const r = g.getBoundingClientRect(); if (r.width > 1 && r.height > 1) parts.push(r); }
    if (!parts.length) return null;
    return (Math.min(...parts.map((r) => r.top)) + Math.max(...parts.map((r) => r.bottom))) / 2;
  };
  const ctrls = [...document.querySelectorAll("button, a[href], summary")].flatMap((e) => {
    if (!visible(e) || e.getBoundingClientRect().height > 64) return [];
    const r = e.getBoundingClientRect();
    const c = inner(e);
    return c === null ? [] : [{ e, r, mid: (r.top + r.bottom) / 2, c }];
  });
  const seenRow = new Set();
  for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
    const a = ctrls[i], b = ctrls[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    if (Math.abs(a.mid - b.mid) > 1 || Math.abs(a.r.height - b.r.height) > 16) continue;
    if (a.r.right > b.r.left && b.r.right > a.r.left) continue;
    const d = Math.abs(a.c - b.c);
    if (d <= 2) continue;
    const off = [a, b].filter((x) => Math.abs(x.c - x.mid) > 2);
    for (const x of off) {
      if (seenRow.has(x.e)) continue;
      seenRow.add(x.e);
      out.push(["rangee", `${label(x.e)} : contenu ${x.c < x.mid ? "trop haut" : "trop bas"} de ${Math.round(Math.abs(x.c - x.mid))}px par rapport à ${label((x === a ? b : a).e)} sur la même rangée`]);
    }
  }

  for (const e of document.querySelectorAll("body *")) {
    if (!visible(e) || e.closest("[data-coupe-admise], [data-apercu]")) continue;
    const cs = getComputedStyle(e);
    const ellipsis = cs.textOverflow === "ellipsis" && [cs.overflowX].some((v) => v === "hidden" || v === "clip");
    const clamp = cs.webkitLineClamp !== "none" && cs.webkitLineClamp !== "" && cs.overflowY !== "visible";
    if (!ellipsis && !clamp) continue;
    // Chrome borne aussi scrollHeight d'un bloc limité en lignes : on mesure
    // sa hauteur sans la limite, puis on la remet.
    const fullHeight = () => {
      const before = e.style.webkitLineClamp, h = e.clientHeight;
      e.style.webkitLineClamp = "none";
      const free = e.scrollHeight;
      e.style.webkitLineClamp = before;
      return free > h + 1;
    };
    const cut = (ellipsis && e.scrollWidth > e.clientWidth + 1) || (clamp && (e.scrollHeight > e.clientHeight + 1 || fullHeight()));
    if (cut) out.push(["tronque", `${label(e)} : texte coupé par des points de suspension (« ${(e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 70)} »)`]);
  }

  const clipRect = (r, node) => {
    let { left, top, right, bottom } = r;
    for (let p = node; p && p !== document.body; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (![c.overflowX, c.overflowY].some((v) => v !== "visible")) continue;
      const b = p.getBoundingClientRect();
      if (c.overflowX !== "visible") { left = Math.max(left, b.left); right = Math.min(right, b.right); }
      if (c.overflowY !== "visible") { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); }
    }
    return { left, top, right, bottom, width: right - left, height: Math.min(r.height, bottom - top) };
  };
  const vis = textRects(document.body)
    .map(({ r, node }) => ({ r: clipRect(r, node), node }))
    .filter(({ r, node }) => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < vh && !node.closest("svg, [data-coupe-admise]"));
  const seenOver = new Set();
  const layer = new Map();
  const layerOf = (e) => {
    const over = (p) => { const c = getComputedStyle(p); return ["fixed", "sticky"].includes(c.position) || (c.position === "absolute" && c.zIndex !== "auto") || p.matches("dialog[open], [popover]"); };
    if (!layer.has(e)) { let p = e; while (p && !over(p)) p = p.parentElement; layer.set(e, p); }
    return layer.get(e);
  };
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    const a = vis[i], b = vis[j];
    if (a.node === b.node || a.node.contains(b.node) || b.node.contains(a.node)) continue;
    if (a.r.right < b.r.left || b.r.right < a.r.left || a.r.bottom < b.r.top || b.r.bottom < a.r.top) continue;
    if (layerOf(a.node) !== layerOf(b.node)) continue;
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w < 4 || h < Math.min(a.r.height, b.r.height) / 3) continue;
    const x = Math.max(a.r.left, b.r.left) + w / 2, y = Math.max(a.r.top, b.r.top) + h / 2;
    const top = document.elementFromPoint(x, y);
    if (!top || !(a.node.contains(top) || top.contains(a.node) || b.node.contains(top) || top.contains(b.node))) continue;
    const k = `${label(a.node)}|${label(b.node)}`;
    if (seenOver.has(k)) continue;
    seenOver.add(k);
    out.push(["chevauche", `${label(a.node)} passe sur ${label(b.node)}`]);
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seenWord = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.textContent.trim() || !visible(el) || el.closest("svg, script, style, [data-coupe-admise], [data-apercu]")) continue;
    const r0 = el.getBoundingClientRect();
    if (r0.bottom < 0 || r0.top > vh) continue;
    for (const m of n.textContent.matchAll(/[\p{L}\p{N}]{4,}/gu)) {
      const range = document.createRange();
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0.5);
      const tops = new Set(rects.map((r) => Math.round(r.top)));
      if (tops.size < 2) continue;
      // Un mot saisi plus large que sa colonne doit passer à la ligne (constat 9).
      let box = el;
      while (box.parentElement && getComputedStyle(box).display.startsWith("inline")) box = box.parentElement;
      if (rects.reduce((w, r) => w + r.width, 0) > box.clientWidth + 1) continue;
      const k = `${label(el)}|${m[0]}`;
      if (seenWord.has(k)) continue;
      seenWord.add(k);
      out.push(["mot-coupe", `« ${m[0]} » est coupé sur deux lignes dans ${label(el)}`]);
    }
  }

  // 11. lignes trop longues (Cyril, 14/12/2026 : « un texte qui s'étale sur une
  // longueur aussi grande, c'est pas responsive »). Une ligne de texte ne passe
  // pas la mesure du design system (--mesure, en ch de sa propre police).
  const mesure = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--mesure")) || 60;
  const seenLong = new Set();
  const unCh = new Map();
  const lines = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = lines.nextNode(); n; n = lines.nextNode()) {
    const el = n.parentElement;
    // Le texte posé sur une planche (mood board) et sa miniature est mis en page
    // par l'architecte.
    if (!el || n.textContent.trim().length < mesure || !visible(el) || el.closest("svg, script, style, [data-planche], .mood-board, .mbe-page-thumb")) continue;
    // 1ch tel que le navigateur le compte pour cet élément (le « 0 » de sa police).
    let ch = unCh.get(el);
    if (ch === undefined) {
      const sonde = document.createElement("span");
      sonde.style.cssText = "display:inline-block;flex:none;width:1ch;min-width:1ch;height:0;padding:0;border:0;margin:0";
      el.append(sonde);
      ch = sonde.getBoundingClientRect().width || 8;
      sonde.remove();
      unCh.set(el, ch);
    }
    // Le texte coupé par son bloc (une ligne et des points de suspension) ne
    // s'affiche que sur la largeur du bloc.
    let boite = el;
    while (boite.parentElement && getComputedStyle(boite).display.startsWith("inline")) boite = boite.parentElement;
    const largeur = boite.getBoundingClientRect().width;
    const range = document.createRange();
    range.selectNodeContents(n);
    // Largeur de chaque ligne : les rectangles d'un même haut forment une ligne.
    const parLigne = new Map();
    for (const r of range.getClientRects()) {
      const k = Math.round(r.top);
      parLigne.set(k, (parLigne.get(k) ?? 0) + r.width);
    }
    const plus = Math.min(largeur, Math.max(0, ...parLigne.values()));
    if (plus / ch <= mesure + 2) continue;
    const bloc = el.closest("p, li, dd, dt, td, th, label, h1, h2, h3, h4, blockquote, figcaption, div, section, small, span") ?? el;
    const k = label(bloc);
    if (seenLong.has(k)) continue;
    seenLong.add(k);
    out.push(["ligne-longue", `${label(bloc)} : ligne de ${Math.round(plus / ch)} ch, la mesure est ${mesure} ch (max-width: var(--mesure))`]);
  }
  return out;
}

const CHOISIS = '[aria-pressed="true"], [aria-current]:not([aria-current="false"]), [aria-selected="true"], button.active, a.active, .is-active, label:has(> input:checked)';

async function survolChoisis(page) {
  const out = [];
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; animation: none !important; }" });
  const marks = await page.evaluate((sel) => {
    const list = [];
    for (const e of document.querySelectorAll(sel)) {
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || getComputedStyle(e).visibility === "hidden") continue;
      const id = `choisi-${list.length}`;
      e.setAttribute("data-controle", id);
      list.push(id);
    }
    return list;
  }, CHOISIS);
  const look = (id) => page.evaluate((id) => {
    const e = document.querySelector(`[data-controle="${id}"]`);
    const s = getComputedStyle(e);
    const lum = (c) => {
      const m = c.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0];
      const a = m.length > 3 ? m[3] : 1;
      const [r, g, b] = m.slice(0, 3).map((v) => (v * a + 255 * (1 - a)) / 255);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const name = (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
    return { bg: lum(s.backgroundColor), fg: lum(s.color), name };
  }, id);
  for (const id of marks) {
    const loc = page.locator(`[data-controle="${id}"]`);
    if (!(await loc.isVisible().catch(() => false))) continue;
    await page.mouse.move(0, 0);
    const before = await look(id);
    await loc.hover({ timeout: 1500 }).catch(() => null);
    const after = await look(id);
    if (Math.abs(before.bg - after.bg) > 0.3 || Math.abs(before.fg - after.fg) > 0.3)
      out.push(["survol-choisi", `« ${before.name} » : sélectionné, il change d'aspect sous la souris`]);
  }
  await page.mouse.move(0, 0);
  return out;
}

async function scrollSteps(page) {
  return page.evaluate(() => {
    const h = document.documentElement.scrollHeight, vh = window.innerHeight;
    const steps = [];
    for (let y = 0; y < h; y += Math.max(200, vh - 120)) steps.push(y);
    const out = steps.slice(0, 12);
    out.push(h - vh);
    return out;
  });
}

const browser = await chromium.launch();

let devis = args.devis;
let fiches = [];
if (targets[0]?.[0] === "archi") {
  const p = await browser.newPage();
  await p.goto(targets[0][1] + "/app/catalogue", { waitUntil: "networkidle" }).catch(() => null);
  fiches = [
    ...new Set(
      (await p.locator('a[href^="/app/catalogue/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")))).flatMap(
        (h) => h?.match(/^\/app\/catalogue\/(\d+)/)?.[1] || [],
      ),
    ),
  ];
  await p.close();
}
if (!devis && targets[0]?.[0] === "archi") {
  const p = await browser.newPage();
  await p.goto(targets[0][1] + "/app/devis", { waitUntil: "networkidle" }).catch(() => null);
  const href = await p.locator('a[href^="/app/quotes/"]').first().getAttribute("href").catch(() => null);
  devis = href?.match(/\/app\/quotes\/(\d+)/)?.[1];
  if (!devis && !args["sans-devis"]) {
    for (const id of fiches.slice(0, 7)) {
      await p.goto(`${targets[0][1]}/app/catalogue/${id}`, { waitUntil: "networkidle" }).catch(() => null);
      const add = p.locator('#product-add button:not([type="button"]):enabled').first();
      if (!(await add.count())) break;
      await add.evaluate((b) => b.click());
      await p.waitForLoadState("networkidle").catch(() => null);
      await p.waitForTimeout(800);
    }
    await p.goto(targets[0][1] + "/app/devis", { waitUntil: "networkidle" }).catch(() => null);
    const created = await p.locator('a[href^="/app/quotes/"]').first().getAttribute("href").catch(() => null);
    devis = created?.match(/\/app\/quotes\/(\d+)/)?.[1];
    if (devis) console.log(`devis de démonstration créé : ${devis}`);
  }
  await p.close();
}
for (const t of targets)
  t[2] = t[2]
    .filter((x) => (devis || !x.includes(":devis")) && (fiches[0] || !x.includes(":fiche")))
    .map((x) => x.replace(":devis", devis).replace(":fiche", fiches[0]));
for (const e of ETATS) e[0] = e[0].replace(":devis", devis).replace(":fiche", fiches[0]);
const found = new Map();
const defaut = (kind, msg, where, f) => {
  const k = `${kind}|${msg}`;
  if (!found.has(k)) found.set(k, { kind, msg, where: new Map() });
  const w = found.get(k).where;
  if (!w.has(where)) w.set(where, []);
  if (!w.get(where).includes(f)) w.get(where).push(f);
};
if (!devis && targets[0]?.[0] === "archi")
  defaut("devis-absent", "aucun devis dans la base de démo : pages de devis et de planche non contrôlées", "archi /app/devis", "tous");
let pagesSeen = 0;
for (const [role, base, pages] of targets) {
  for (const f of formats) {
    const ctx = await browser.newContext({ ...FORMATS[f], deviceScaleFactor: 1, locale: args.langue ?? "fr-BE" });
    const page = await ctx.newPage();
    const visits = [];
    for (const path of pages) {
      visits.push([path, null]);
      for (const [p, fs, click] of role === "archi" ? ETATS : role === "admin" ? ETATS_ADMIN : []) if (p === path && (!fs || fs.includes(f))) visits.push([path, click]);
    }
    for (const [path, click] of visits) {
      if (only && !only.includes(path)) continue;
      const res = await page.goto(base + path, { waitUntil: "networkidle" }).catch(() => null);
      if (!res || res.status() >= 400) { defaut("page-erreur", `réponse ${res?.status() ?? "injoignable"}`, `${role} ${path}`, f); continue; }
      // La page reprend la position de défilement de la visite précédente : chaque
      // vue part du haut, sinon le résultat dépend de l'ordre des visites.
      await page.evaluate(() => window.scrollTo(0, 0));
      // Souris hors du menu : sur grand écran, il s'ouvre au survol.
      await page.mouse.move((page.viewportSize()?.width ?? 1200) - 5, (page.viewportSize()?.height ?? 800) - 5);
      await page.waitForTimeout(300);
      if (await page.locator(".error-page").count()) { defaut("page-erreur", "page d'erreur de l'outil affichée", `${role} ${path}`, f); continue; }
      const arrived = new URL(page.url()).pathname;
      if (arrived !== path.split("?")[0]) { defaut("redirection", `renvoyé vers ${arrived}`, `${role} ${path}`, f); continue; }
      if (role === "admin" && path === "/app/activite" && !only) {
        const profile = await page.locator('.activity-people a[href^="/app/activite/"]').evaluateAll((links) => links[0]?.getAttribute("href"));

        if (profile) visits.push([profile, null]);
      }
      const text = await page.locator("body").innerText().catch(() => "");
      if (ATTENDUS[path] && !ATTENDUS[path].test(text)) defaut("attendu", `contenu attendu absent (${ATTENDUS[path]})`, `${role} ${path}`, f);
      if (!(await page.locator("h1:visible, h2:visible").count().catch(() => 0))) defaut("attendu", "aucun titre visible", `${role} ${path}`, f);
      if (click) {
        const target = page.locator(click).first();
        if (!(await target.isVisible().catch(() => false))) { defaut("action-absente", `${click} introuvable`, `${role} ${path}`, f); continue; }
        await target.click();
        await page.waitForTimeout(400);
      }
      pagesSeen++;
      const seen = new Set();
      const label = click ? `${path} (${click} ouvert)` : path;
      if (args.axe !== "-")
        for (const [kind, msg] of await accessibilite(page).catch((e) => [["axe", `axe n'a pas tourné : ${e.message.split("\n")[0]}`]]))
          defaut(kind, msg, `${role} ${label}`, f);
      for (const y of click ? [null] : await scrollSteps(page)) {
        if (y !== null) await page.evaluate((y) => window.scrollTo(0, y), y);
        await page.waitForTimeout(120);
        for (const [kind, msg] of await page.evaluate(inspect)) {
          const k = `${kind}|${msg}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const where = `${role} ${label}`;
          if (!found.has(k)) found.set(k, { kind, msg, where: new Map() });
          const w = found.get(k).where;
          if (!w.has(where)) w.set(where, []);
          w.get(where).push(f);
        }
      }
      if (f === "ordi" && !click) {
        await page.evaluate(() => window.scrollTo(0, 0));
        for (const [kind, msg] of await survolChoisis(page)) {
          const k = `${kind}|${msg}`;
          const where = `${role} ${label}`;
          if (!found.has(k)) found.set(k, { kind, msg, where: new Map() });
          const w = found.get(k).where;
          if (!w.has(where)) w.set(where, []);
          if (!w.get(where).includes(f)) w.get(where).push(f);
        }
      }
    }
    await ctx.close();
  }
}
await browser.close();

const sorted = [...found.values()].sort((a, b) => a.kind.localeCompare(b.kind));
for (const d of sorted) {
  const where = [...d.where].map(([w, fs]) => `${w} [${fs.join(", ")}]`).join(" ; ");
  console.log(`${d.kind.padEnd(12)} ${d.msg}\n${" ".repeat(13)}${where}`);
}
console.log(`\n${pagesSeen} vues contrôlées, ${sorted.length} défaut${sorted.length > 1 ? "s" : ""}.`);
process.exit(sorted.length || !pagesSeen ? 1 : 0);
