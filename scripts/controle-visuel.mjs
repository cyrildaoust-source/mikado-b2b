// Contrôle visuel de l'outil pro : ouvre chaque page sur ordinateur, iPad et
// téléphone et relève les défauts de mise en page qu'un œil voit tout de suite.
//
//   npm run controle:visuel -- [--base http://localhost:3001] [--admin http://localhost:3000]
//                              [--pages /app,/app/devis] [--formats ordi,ipad,tel]
//                              [--devis <id>] [--partage <jeton de page client>]
//                              [--devis-admin 22,20,3] (fiches devis vues par l'admin)
//                              [--langue nl-BE] (langue du navigateur, fr-BE par défaut)
//
// Défauts relevés (une ligne par défaut, code de sortie 1 s'il y en a) :
//   coin-coupe      un texte touche le coin arrondi d'un cadre qui masque ce qui dépasse
//   texte-coupe     un texte dépasse de son cadre masqué sans points de suspension
//   recouvert       un bouton, un lien ou un champ est caché par un autre élément
//   debord-page     la page défile de côté
//   hauteurs        des boutons alignés sur une même ligne n'ont pas la même hauteur
//   decentre        le libellé d'un bouton n'est pas centré en hauteur dans sa pilule
//   rangee          deux commandes côte à côte ont la même boîte, mais le texte ou
//                   l'icône de l'une est plus haut ou plus bas que chez l'autre
//   survol-choisi   sous la souris, un choix sélectionné perd son marquage (sur ordinateur)
//   champ-style     des champs à remplir d'une même page n'ont pas le même fond
//   deborde-boite   un montant sort de sa carte ou un libellé de son bouton
//                   (scrollWidth > clientWidth, texte hors de la boîte de contenu)
//   ponctuation     point doublé (« 23 nov.. ») ou points de suspension « ... »
//   texte-deborde   le libellé d'un bouton dépasse du bouton et passe sur ses voisins
//   hors-ecran      un bouton, un lien ou un champ sort de l'écran sur le côté, même
//                   quand la page masque ce qui dépasse (barre du haut coupée à 1280 px)
//   tronque         un texte est coupé par des points de suspension ou limité en lignes
//                   (sauf data-coupe-admise="raison" : barre compacte, nom entier ailleurs)
//   chevauche       deux textes d'une même couche sont posés l'un sur l'autre
//   chevauche-boite à 400 px et moins, la boîte d'un badge, d'un montant ou
//                   d'un bouton coupe celle d'un autre (relecture 4, défaut 1 :
//                   « Contresignature en retard » cachait « public 1 008,00 € »
//                   sans que rien ne déborde)
//   mot-coupe       un mot est partagé sur deux lignes
//   ligne-haute     une ligne de tableau dépasse 96 px à 1440 px et plus, ou
//                   112 px de 1024 à 1439 px (relecture 8, défauts 1 et 2)
//   chiffres        un montant en euros n'est pas en chiffres de largeur fixe
//   chiffres-texte  un texte sans chiffre (un nom) est en chiffres de largeur
//                   fixe : ses traits d'union s'élargissent (relecture 8, défaut 4)
//   menu-bord       un menu ou un popover ouvert touche le bord de l'écran
//                   (moins de 8 px ; relecture 8, défaut 6)
//   page-erreur     la page répond en erreur ou affiche la page d'erreur de l'outil
//   redirection     la page renvoie ailleurs (rôle erroné, session absente)
//   attendu         un contenu attendu manque (titre, message du lien expiré)
//   action-absente  le bouton d'un état à ouvrir est introuvable
//   devis-absent    aucun devis : les pages de devis n'ont pas été contrôlées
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
import { chromium, devices } from "playwright";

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
  // Portables 13 pouces et petits écrans : la barre du haut y manquait de place.
  portable: { viewport: { width: 1280, height: 800 } },
  "petit-ordi": { viewport: { width: 1024, height: 768 } },
  tel: devices["iPhone 13"],
  // Les cinq largeurs demandées par Cyril (10/12/2026) : petit téléphone, grand écran.
  "tel-320": { ...devices["iPhone SE"], viewport: { width: 320, height: 568 } },
  "grand-ecran": { viewport: { width: 1920, height: 1080 } },
  // Relecture 3 : les montants et les boutons à 300 px (défauts 2 et 3).
  "tel-300": { ...devices["iPhone SE"], viewport: { width: 300, height: 640 } },
};

const PAGES_ARCHI = [
  "/app",
  "/app/devis",
  "/app/catalogue",
  "/app/catalogue/:fiche",
  "/app/quotes/:devis",
  "/app/quotes/:devis/moodboard",
  "/app/quotes/:devis/carnet",
  "/app/carnets",
  "/app/marques",
  "/app/selection",
  "/app/echantillons",
  // /app/showroom : masqué le 11/12/2026 (SHOWROOM_ENABLED), à remettre avec lui.
  "/app/parrainage",
  "/app/cabinet",
  "/app/compte",
];
// Pages publiques : connexion, mot de passe oublié (et lien expiré), inscription, page client d'un devis partagé (--partage <jeton>).
const PAGES_PUBLIQUES = ["/connexion", "/mot-de-passe-oublie", "/nouveau-mot-de-passe/lien-expire", "/inscription", "/conditions", ...(args.partage ? [`/d/${args.partage}`] : [])];
// États à ouvrir en plus de la page telle qu'elle arrive : [page, formats, clic].
const TELS = ["tel", "tel-320", "tel-300"];
const LARGES = Object.keys(FORMATS).filter((f) => !TELS.includes(f));
const ETATS = [
  ["/app", ["tel", "tel-320"], ".shell-menu"],
  ["/app/catalogue/:fiche", null, ".product-photo-open"],
  // Téléphone : la barre du devis arrive repliée (relecture 6, défaut 5) ; on
  // la déplie d'abord si elle l'est encore. Plusieurs clics à la suite se
  // séparent par « ;; » ; un clic précédé de « ? » est facultatif.
  ["/app/catalogue", LARGES, ".dock-pick-quote > .dock-pick-trigger"],
  ["/app/catalogue", LARGES, ".dock-pick-room > .dock-pick-trigger"],
  ["/app/catalogue", TELS, "?.catalogue-dock.is-folded .dock-fold ;; .dock-pick-quote > .dock-pick-trigger"],
  ["/app/catalogue", TELS, "?.catalogue-dock.is-folded .dock-fold ;; .dock-pick-room > .dock-pick-trigger"],
  // Prix affichés : le menu déroulant du catalogue et de la fiche.
  ["/app/catalogue", null, ".price-view-trigger"],
  ["/app/catalogue/:fiche", null, ".price-view-trigger"],
];
// Vues dont le contenu est vérifié : la page attendue, pas une autre.
const ATTENDUS = {
  "/nouveau-mot-de-passe/lien-expire": /expir|verlopen|niet meer geldig/i,
  "/connexion": /connexion|mot de passe|aanmelden|wachtwoord|sign in|password/i,
};
if (args.etat) ETATS.push([args.etat.split(",")[0], null, args.etat.split(",").slice(1).join(",")]);
// Fenêtre d'une marque : le bouton « Modifier » de la carte (tour 5, l'ancien
// .brand-edit-open a été remplacé par un Button shadcn sans classe propre).
const ETATS_ADMIN = [["/app/marques", null, 'button:text-is("Modifier")']];
const PAGES_ADMIN = ["/app", "/app/parrainage", "/app/marques", "/app/activite", "/app/matieres", "/app/utilisateurs", "/app/commandes", "/app/a-facturer", "/app/devis", "/app/catalogue", "/app/echantillons", "/app/reglages", ...(args["devis-admin"] ? args["devis-admin"].split(",").map((id) => `/app/quotes/${id}`) : [])];

const only = args.pages ? args.pages.split(",") : null;
const formats = (args.formats ?? Object.keys(FORMATS).join(",")).split(",");
const targets = [];
if (args.base !== "-") targets.push(["archi", args.base ?? "http://localhost:3001", PAGES_ARCHI]);
if (args.admin && args.admin !== "-") targets.push(["admin", args.admin, PAGES_ADMIN]);
// Pages publiques : un serveur de démo renvoie vers /app, ce qui est signalé.
// « --public - » les exclut explicitement ; --public <url> vise un serveur sans démo.
if (args.public !== "-") targets.push(["public", args.public ?? targets[0]?.[1] ?? "http://localhost:3001", PAGES_PUBLIQUES]);
if (args.ajouter) targets[0][2] = [...targets[0][2], ...args.ajouter.split(",")];

// Tout ce qui suit tourne dans la page.
function inspect() {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const label = (e) => {
    const t = (e.innerText || e.value || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ");
    const cls = [...e.classList].slice(0, 2).join(".");
    return `${e.tagName.toLowerCase()}${cls ? "." + cls : ""}${t ? ` « ${t.slice(0, 40)} »` : ""}`;
  };
  // Fenêtre modale ouverte : le reste de la page est inerte, on ne contrôle qu'elle.
  const modal = [...document.querySelectorAll("dialog[open]")].find((d) => d.matches(":modal"));
  // Masqués pour l'œil, lus par les lecteurs d'écran : sr-only de Tailwind v4
  // (clip-path: inset(50%)), y compris posé par une variante (max-sm:sr-only),
  // ou l'ancien clip: rect(0 0 0 0). L'en-tête de tableau d'À facturer, masqué
  // ainsi sur téléphone, passait pour « recouvert » par la ligne de groupe.
  const unseen = [...document.querySelectorAll("body *")].filter((e) => {
    const c = getComputedStyle(e);
    return c.clipPath === "inset(50%)" || /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(c.clip);
  });
  const visible = (e) => {
    if (modal && !modal.contains(e)) return false;
    if (unseen.some((h) => h.contains(e))) return false;
    const cs = getComputedStyle(e);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return false;
    if (e.closest("dialog:not([open]), details:not([open]) > :not(summary), [hidden], .visually-hidden, .sr-only")) return false;
    return true;
  };
  const textRects = (root) => {
    const rects = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.trim() || !n.parentElement || !visible(n.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1) rects.push({ r, node: n.parentElement });
    }
    return rects;
  };

  // 1. coins arrondis qui coupent, textes qui dépassent d'un cadre masqué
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
    // Rayon réellement dessiné : une pilule (rounded-full, 33 554 400 px
    // calculés) est ramenée à la moitié de sa hauteur, comme le fait le
    // navigateur (CSS Backgrounds, « overlapping curves »).
    const W = b.width, H = b.height;
    const f = Math.min(1, W / (radius.tl + radius.tr || 1), W / (radius.bl + radius.br || 1), H / (radius.tl + radius.bl || 1), H / (radius.tr + radius.br || 1));
    for (const k of Object.keys(radius)) radius[k] *= f;
    let reported = false;
    for (const { r, node } of textRects(e)) {
      if (reported) break;
      if (node !== e && node.closest("[style*='overflow'], .ellipsis")) continue;
      // ignorer ce qui est sous un autre cadre masquant plus proche (il est contrôlé à son tour)
      let p = node, inner = false;
      while (p && p !== e) { const pc = getComputedStyle(p); if (p !== node && [pc.overflowX, pc.overflowY].some((v) => v === "hidden" || v === "clip")) { inner = true; break; } if (pc.textOverflow === "ellipsis") { inner = true; break; } p = p.parentElement; }
      if (inner) continue;
      // texte hors du cadre (horizontalement : c'est une coupure)
      const tol = 1.5;
      if ((cs.overflowX === "hidden" || cs.overflowX === "clip") && (r.left < box.l - tol || r.right > box.r + tol) && r.right > box.l && r.left < box.r) {
        out.push(["texte-coupe", `${label(node)} dépasse de ${label(e)}`]);
        reported = true; continue;
      }
      // coin arrondi : le coin du texte tombe hors de l'arc
      const corners = [
        ["tl", box.l, box.t, r.left, r.top, 1, 1],
        ["tr", box.r, box.t, r.right, r.top, -1, 1],
        ["bl", box.l, box.b, r.left, r.bottom, 1, -1],
        ["br", box.r, box.b, r.right, r.bottom, -1, -1],
      ];
      for (const [k, cx, cy, tx, ty, sx, sy] of corners) {
        const rad = radius[k];
        if (!rad || rad < 3) continue;
        // centre de l'arc
        const ox = cx + sx * rad, oy = cy + sy * rad;
        const inSquare = (tx - cx) * sx < rad && (ty - cy) * sy < rad && (tx - cx) * sx > -tol && (ty - cy) * sy > -tol;
        if (!inSquare) continue;
        // point du texte le plus engagé dans le coin, resserré de la marge interne des glyphes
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

  // 2. textes coupés dans un bouton, une étiquette, une cellule
  for (const e of document.querySelectorAll("button, a, label, summary, th, td, h1, h2, h3, h4, .pill, .badge, [class*='status']")) {
    if (!visible(e)) continue;
    const cs = getComputedStyle(e);
    if (cs.textOverflow === "ellipsis") continue;
    if (![cs.overflowX].some((v) => v === "hidden" || v === "clip")) continue;
    if (e.scrollWidth > e.clientWidth + 2) out.push(["texte-coupe", `${label(e)} : ${e.scrollWidth - e.clientWidth}px de texte masqué`]);
  }

  // 2 bis. libellé plus large que son bouton, sans masque : il déborde sur les
  // voisins (« Nouveau lien » et « Passer en compte… » superposés sur Accès).
  for (const e of document.querySelectorAll("button, a.button, summary")) {
    if (!visible(e)) continue;
    const cs = getComputedStyle(e);
    if (cs.overflowX !== "visible" || cs.textOverflow === "ellipsis") continue;
    const boxed = cs.borderTopWidth !== "0px" || !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor);
    if (!boxed) continue;
    // Zone de clic agrandie (::after en absolu, case à cocher, infobulle) :
    // elle élargit scrollWidth sans qu'aucun libellé ne déborde.
    if (["::before", "::after"].some((x) => getComputedStyle(e, x).position === "absolute")) continue;
    if (e.scrollWidth > e.clientWidth + 2) out.push(["texte-deborde", `${label(e)} : libellé plus large que le bouton de ${e.scrollWidth - e.clientWidth}px`]);
  }

  // 2 ter. montants et boutons plus larges que leur boîte (relecture 3, défauts
  // 2 et 3 : « 24 939,50 € » hors de sa carte KPI, « Télécharger le PDF » plus
  // large que son bouton à 300 px). La page ne déborde pas : seule la boîte
  // déborde, ce que debord-page ne voit pas. On compare scrollWidth et
  // clientWidth, puis le texte avec la boîte de contenu (padding retiré) et,
  // pour un montant, avec la carte qui le porte.
  const MONTANT = /\d[\d\s  .,]*\s?€|€\s?\d/;
  const contentBox = (e) => {
    const cs = getComputedStyle(e);
    const b = e.getBoundingClientRect();
    return { l: b.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), r: b.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) };
  };
  const textSpan = (e) => {
    let l = Infinity, r = -Infinity;
    for (const { r: t } of textRects(e)) { l = Math.min(l, t.left); r = Math.max(r, t.right); }
    return r > l ? { l, r } : null;
  };
  const card = (e) => {
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const pc = getComputedStyle(p);
      if (pc.borderRightWidth !== "0px" || !/rgba\(0, 0, 0, 0\)|transparent/.test(pc.backgroundColor)) return p;
    }
    return null;
  };
  for (const e of document.querySelectorAll("button, a.button, [data-slot=button], [role=button]")) {
    if (!visible(e)) continue;
    const cs = getComputedStyle(e);
    if (cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none") continue;
    if (e.querySelector("[class*=truncate], [class*=line-clamp]")) continue;
    const span = textSpan(e);
    const box = contentBox(e);
    if (!span) continue;
    // Une zone de clic agrandie (::after en absolu) élargit scrollWidth sans
    // que rien ne déborde : seul le texte compte alors.
    const hit = ["::before", "::after"].some((x) => getComputedStyle(e, x).position === "absolute");
    const over = Math.max(hit ? 0 : e.scrollWidth - e.clientWidth, span.r - box.r, box.l - span.l);
    if (over > 1.5) out.push(["deborde-boite", `${label(e)} : libellé plus large que le bouton de ${Math.round(over)}px`]);
  }
  for (const e of document.querySelectorAll("body *")) {
    if (e.children.length || !MONTANT.test(e.textContent || "") || (e.textContent || "").length > 40) continue;
    if (!visible(e) || e.closest("button, a.button, [data-slot=button]")) continue;
    const cs = getComputedStyle(e);
    if (cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none") continue;
    const span = textSpan(e);
    if (!span) continue;
    const box = card(e);
    const lim = box ? contentBox(box) : { l: 0, r: vw };
    const over = Math.max(e.scrollWidth - e.clientWidth, span.r - lim.r, lim.l - span.l);
    if (over > 1.5) out.push(["deborde-boite", `montant ${label(e)} sort de ${box ? label(box).slice(0, 50) : "l'écran"} de ${Math.round(over)}px`]);
  }

  // 2 quater. ponctuation (relecture 3, défauts 9 et 29) : « 23 nov.. », « cheminée ... ».
  {
    const seenText = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (!p || p.closest("script, style, textarea, input, code, pre") || !visible(p)) continue;
      const txt = (p.innerText || "").replace(/\s+/g, " ");
      if (seenText.has(txt)) continue;
      const m = /[^.]\.\.(?!\.)|\s\.\.\./.exec(txt);
      if (m) { seenText.add(txt); out.push(["ponctuation", `${label(p)} : « ${txt.slice(Math.max(0, m.index - 20), m.index + 6)} »`]); }
    }
  }

  // 3. commandes recouvertes (testé au centre, dans la zone visible)
  for (const e of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, summary")) {
    if (!visible(e)) continue;
    const cs = getComputedStyle(e);
    if (cs.pointerEvents === "none") continue;
    const r = e.getBoundingClientRect();
    const x = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1), y = r.top + r.height / 2;
    if (y < 0 || y > vh || r.right < 0 || r.left > vw) continue;
    if (["checkbox", "radio", "file", "range"].includes(e.type) && cs.opacity !== "1") continue;
    // hors de la partie visible d'une zone qui défile (bande de côté, volet en hauteur) :
    // on la fait défiler pour l'atteindre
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
    // Un menu déroulant ouvert passe par-dessus la page : c'est son rôle.
    const menu = top.closest("details[open]");
    if (menu && !menu.contains(e) && getComputedStyle(top).position !== "static") continue;
    if (menu && !menu.contains(e) && [...menu.querySelectorAll(":scope > :not(summary)")].some((p) => p.contains(top) && ["absolute", "fixed"].includes(getComputedStyle(p).position))) continue;
    // Même chose pour un menu ou un popover de l'outil (Radix, posé hors de la
    // page dans un calque) : il passe par-dessus ce qui est sous lui.
    const layer = top.closest("[data-radix-popper-content-wrapper]");
    if (layer && !layer.contains(e)) continue;
    // Un bandeau collant (menu, barre du bas) passe au-dessus du contenu qui défile :
    // ce n'est un défaut que si le défilement ne peut plus dégager la commande.
    const pinned = (() => { for (let p = top; p; p = p.parentElement) { const pos = getComputedStyle(p).position; if (pos === "fixed" || pos === "sticky") return p; } return null; })();
    // Un panneau collant étroit (le volet « Devis ouvert » de la fiche) suit le
    // défilement : il recouvre toujours la même commande. Seuls les bandeaux qui
    // occupent presque toute la largeur sont excusés (PR 91, fiche produit), et
    // le pied collant d'un volet qui défile lui-même (le volet les dégage).
    // Une barre basse posée au bord de l'écran (barre du catalogue, centrée et
    // moins large que la page à 1920 px) compte aussi comme bandeau.
    const pr0 = pinned?.getBoundingClientRect();
    const band = pinned && (pr0.width >= vw * 0.6 || (pr0.height < vh * 0.3 && (pr0.top < 24 || pr0.bottom > vh - 24)));
    if (pinned && !pinned.contains(e)) {
      // tout conteneur qui défile entre la commande et la page peut la dégager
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

  // 3 bis. un seul style de champ à remplir : même fond (celui du champ ou de
  // l'enveloppe qui le porte, comme le − 1 + d'une quantité). Les recherches
  // (pilules), les valeurs figées et les titres modifiables sur place (nom du
  // projet, d'une pièce) sont à part.
  const fields = [...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]):not([type=search]), select, textarea")]
    .filter((e) => visible(e) && !e.readOnly && !e.disabled && !e.closest("h1, h2, h3, h4, .lot-heading, .lot-row .product-name, .catalogue-filters, .list-toolbar, .catalog-filters, .catalogue-search, .brands-search"));
  // Champ shadcn (data-slot) : son propre fond, transparent par dessin, quel
  // que soit le fond de la ligne qui le porte.
  const fill = (e) => {
    if (e.dataset.slot) return getComputedStyle(e).backgroundColor;
    for (let x = e, i = 0; x && i < 3; x = x.parentElement, i++) {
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

  // 3 ter. commandes qui sortent de l'écran sur le côté. La page peut masquer ce
  // qui dépasse (overflow-x: clip) : le défilement horizontal ne le voit pas.
  for (const e of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, summary")) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.right <= vw + 1 && r.left >= -1) continue;
    if (r.right <= 0 || r.left >= vw) continue; // posé hors écran exprès (champ piège, lien d'évitement)
    let scroller = false;
    for (let sc = e.parentElement; sc && sc !== document.body; sc = sc.parentElement) {
      const o = getComputedStyle(sc).overflowX;
      if ((o === "auto" || o === "scroll") && sc.scrollWidth > sc.clientWidth + 1) { scroller = true; break; }
    }
    if (scroller) continue;
    if (getComputedStyle(e).position === "fixed" && (r.right < 0 || r.left > vw)) continue; // volet replié hors écran
    out.push(["hors-ecran", `${label(e)} sort de l'écran (${Math.round(r.left)}–${Math.round(r.right)} px pour ${vw} px)`]);
  }

  // 4. défilement horizontal de la page
  const sw = document.documentElement.scrollWidth;
  if (sw > vw + 1) {
    const wide = [...document.querySelectorAll("body *")].filter((e) => visible(e) && e.getBoundingClientRect().right > vw + 1)
      .filter((e) => { let p = e.parentElement; while (p) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return false; p = p.parentElement; } return true; })
      .slice(-1);
    out.push(["debord-page", `la page défile de ${sw - vw}px de côté${wide.length ? ` (${label(wide[0])})` : ""}`]);
  }

  // 5. boutons d'une même rangée de hauteurs différentes
  const btns = [...document.querySelectorAll("button, a.button, label.button, summary")].filter((e) => {
    if (!visible(e)) return false;
    const cs = getComputedStyle(e);
    const boxed = cs.borderTopWidth !== "0px" || !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor);
    // Une case à cocher, un interrupteur ou un bouton radio n'est pas un
    // bouton de la rangée : sa hauteur est celle de son dessin.
    return boxed && !e.closest(".text-button, nav [role=tablist]") && !e.classList.contains("text-button") && !e.matches("[role=checkbox], [role=switch], [role=radio]");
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
  // Lignes réellement affichées : un bloc limité en lignes (line-clamp) garde
  // dans getClientRects() les lignes qu'il masque sous son bord. Elles ne se
  // voient pas et ne comptent pas pour le centrage (faux « decentre » de
  // 8 px sur le sélecteur de devis du catalogue, contrôle du 15/12/2026).
  const shownLine = ({ r, node }, root) => {
    for (let p = node; p && p !== root.parentElement; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (c.overflowY === "visible") continue;
      const b = p.getBoundingClientRect();
      // Moins de la moitié de la ligne dans le cadre : elle est masquée.
      if (Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) < r.height / 2) return false;
    }
    return true;
  };
  // 6. libellé décentré en hauteur dans un bouton à cadre ou à fond
  for (const e of btns) {
    const r = e.getBoundingClientRect();
    if (r.height > 64) continue;
    const lines = textRects(e).filter((x) => !x.node.closest("svg") && shownLine(x, e));
    if (!lines.length) continue;
    const top = Math.min(...lines.map(({ r }) => r.top)), bottom = Math.max(...lines.map(({ r }) => r.bottom));
    const cs = getComputedStyle(e);
    const boxTop = r.top + parseFloat(cs.borderTopWidth), boxBottom = r.bottom - parseFloat(cs.borderBottomWidth);
    const gap = (top - boxTop) - (boxBottom - bottom);
    if (Math.abs(gap) > 4) out.push(["decentre", `${label(e)} : libellé ${gap > 0 ? "trop bas" : "trop haut"} de ${Math.round(Math.abs(gap) / 2)}px`]);
  }

  // 7. contenus décalés sur une rangée : deux commandes dont les cadres sont
  // centrés sur la même ligne, mais dont le contenu visible (texte, icône) ne
  // l'est pas. Le logo du menu et l'icône du panneau avaient la même boîte,
  // mais une marge intérieure basse remontait le logo de 8 px (Cyril,
  // 08/12/2026) : ni « hauteurs » ni « decentre » ne le voyaient, le logo
  // n'ayant ni cadre ni fond.
  const inner = (e) => {
    const parts = textRects(e).filter((x) => !x.node.closest("svg") && shownLine(x, e)).map(({ r }) => r);
    for (const g of e.querySelectorAll("svg, img")) if (visible(g)) { const r = g.getBoundingClientRect(); if (r.width > 1 && r.height > 1) parts.push(r); }
    if (!parts.length) return null;
    return (Math.min(...parts.map((r) => r.top)) + Math.max(...parts.map((r) => r.bottom))) / 2;
  };
  const ctrls = [...document.querySelectorAll("button, a[href], summary")].filter((e) => visible(e) && e.getBoundingClientRect().height <= 64)
    .map((e) => { const r = e.getBoundingClientRect(); return { e, r, mid: (r.top + r.bottom) / 2, c: inner(e) }; })
    .filter((x) => x.c !== null);
  const seenRow = new Set();
  for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
    const a = ctrls[i], b = ctrls[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    if (Math.abs(a.mid - b.mid) > 1 || Math.abs(a.r.height - b.r.height) > 16) continue;
    if (a.r.right > b.r.left && b.r.right > a.r.left) continue; // pas côte à côte
    const d = Math.abs(a.c - b.c);
    if (d <= 2) continue;
    // Seul celui dont le contenu s'écarte du centre de sa boîte est en cause.
    const off = [a, b].filter((x) => Math.abs(x.c - x.mid) > 2);
    for (const x of off) {
      if (seenRow.has(x.e)) continue;
      seenRow.add(x.e);
      out.push(["rangee", `${label(x.e)} : contenu ${x.c < x.mid ? "trop haut" : "trop bas"} de ${Math.round(Math.abs(x.c - x.mid))}px par rapport à ${label((x === a ? b : a).e)} sur la même rangée`]);
    }
  }

  // 8. noms coupés par des points de suspension. Le nom du devis tronqué dans le
  // sélecteur du catalogue (Cyril, 10/12/2026) passait : un texte qui finit en
  // « … » était tenu pour voulu. Un nom, une adresse, un montant se lisent en
  // entier ; seul un élément marqué data-coupe-admise="raison" peut couper.
  for (const e of document.querySelectorAll("body *")) {
    if (!visible(e) || e.closest("[data-coupe-admise]")) continue;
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

  // 8 bis. lignes de tableau trop hautes (relecture 7, défauts 3 et 7) : sur
  // ordinateur (1440 px et plus), une ligne de liste tient en 96 px ; de 1024
  // à 1439 px, en 112 px (relecture 8, défauts 1 et 2) ; au-delà, une colonne
  // trop étroite empile le texte.
  if (vw >= 1024) {
    const max = vw >= 1440 ? 96 : 112;
    for (const tr of document.querySelectorAll("table tbody tr")) {
      if (!visible(tr) || getComputedStyle(tr).display !== "table-row" || tr.closest("[data-coupe-admise], .paper, .doc-page, dialog, [role=dialog]")) continue;
      const h = tr.getBoundingClientRect().height;
      if (h > max) out.push(["ligne-haute", `${label(tr.closest("table"))} : ligne de ${Math.round(h)}px (« ${(tr.innerText || "").trim().replace(/\s+/g, " ").slice(0, 50)} »)`]);
    }
  }

  // 8 ter. montants en chiffres de largeur fixe (relecture 7, défaut 8) : un
  // texte qui porte un montant en euros est en tabular-nums, sinon
  // « 1 008,00 € » se lit « 1008,00 € ».
  {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seenNum = new Set();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !/\d[\d\s\u202f\u00a0]*,\d{2}[\s\u202f\u00a0]?€/.test(n.textContent) || !visible(el) || el.closest("svg, script, style, input, textarea, .paper, .doc-page, [data-coupe-admise]")) continue;
      if (getComputedStyle(el).fontVariantNumeric.includes("tabular-nums")) continue;
      const k = label(el);
      if (seenNum.has(k)) continue;
      seenNum.add(k);
      out.push(["chiffres", `${k} : montant en chiffres proportionnels`]);
    }
  }

  // 8 quater. chiffres de largeur fixe sur un texte sans chiffre (relecture 8,
  // défaut 4) : « Anne-Sophie » en tabular-nums s'écrit « Anne - Sophie ».
  {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seenTxt = new Set();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = (n.textContent || "").trim();
      const el = n.parentElement;
      if (!el || t.length < 3 || /\d/.test(t) || !/[A-Za-zÀ-ÿ]-[A-Za-zÀ-ÿ]/.test(t) || !visible(el) || el.closest("svg, script, style, input, textarea, .paper, .doc-page, [data-coupe-admise]")) continue;
      if (!getComputedStyle(el).fontVariantNumeric.includes("tabular-nums")) continue;
      const k = label(el);
      if (seenTxt.has(k)) continue;
      seenTxt.add(k);
      out.push(["chiffres-texte", `${k} : texte sans chiffre en tabular-nums (« ${t.slice(0, 50)} »)`]);
    }
  }

  // 9. textes qui se chevauchent : deux textes de blocs différents posés l'un
  // sur l'autre (un titre long qui passe sous un total, une étiquette sur un prix).
  // Un texte masqué par son cadre (points de suspension, défilement) ne compte
  // que pour sa partie visible : on rogne chaque rectangle aux cadres qui masquent.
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
  // Un bandeau collant passe au-dessus de ce qui défile dessous : c'est voulu,
  // seuls deux textes d'une même couche comptent.
  const layer = new Map();
  const layerOf = (e) => {
    // Couche : bandeau collant, ou panneau posé par-dessus (menu ouvert, info-bulle).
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
    // Recouvrement net : au moins un tiers de la hauteur de ligne et 4 px de large.
    if (w < 4 || h < Math.min(a.r.height, b.r.height) / 3) continue;
    // Les deux sont-ils vraiment visibles à cet endroit (pas l'un caché sous un fond) ?
    const x = Math.max(a.r.left, b.r.left) + w / 2, y = Math.max(a.r.top, b.r.top) + h / 2;
    const top = document.elementFromPoint(x, y);
    if (!top || !(a.node.contains(top) || top.contains(a.node) || b.node.contains(top) || top.contains(b.node))) continue;
    const k = `${label(a.node)}|${label(b.node)}`;
    if (seenOver.has(k)) continue;
    seenOver.add(k);
    out.push(["chevauche", `${label(a.node)} passe sur ${label(b.node)}`]);
  }

  // 9 bis. boîtes qui se coupent sur téléphone (relecture 4, défaut 1) : un
  // badge posé sur un montant, un bouton sur un badge. Ni la page ni l'élément
  // ne débordent, et le texte caché ne se mesure pas : on compare les boîtes
  // des badges et des boutons, et la portée du texte des montants. Deux
  // éléments dont l'un contient l'autre, ou de couches différentes (menu
  // ouvert, barre collante), ne comptent pas ; 1,5 px de tolérance pour les
  // bords partagés d'un groupe de boutons.
  if (vw <= 400) {
    const boxes = [];
    const onScreen = (r) => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    for (const e of document.querySelectorAll("[data-slot=badge], .badge, button, a.button, [data-slot=button], [role=button]")) {
      if (!visible(e) || e.closest("svg, [data-coupe-admise]")) continue;
      const r = clipRect(e.getBoundingClientRect(), e.parentElement || e);
      if (onScreen(r)) boxes.push({ e, r, kind: e.matches("[data-slot=badge], .badge") ? "badge" : "bouton" });
    }
    for (const e of document.querySelectorAll("body *")) {
      if (e.children.length || !MONTANT.test(e.textContent || "") || (e.textContent || "").length > 40) continue;
      if (!visible(e) || e.closest("button, a.button, [data-slot=button], [role=button], [data-slot=badge], .badge, svg, [data-coupe-admise]")) continue;
      const span = textRects(e).map(({ r }) => r);
      if (!span.length) continue;
      const u = { left: Math.min(...span.map((r) => r.left)), top: Math.min(...span.map((r) => r.top)), right: Math.max(...span.map((r) => r.right)), bottom: Math.max(...span.map((r) => r.bottom)) };
      const r = clipRect({ ...u, width: u.right - u.left, height: u.bottom - u.top }, e);
      if (onScreen(r)) boxes.push({ e, r, kind: "montant" });
    }
    const seenBox = new Set();
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      if (layerOf(a.e) !== layerOf(b.e)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w <= 1.5 || h <= 1.5) continue;
      const k = `${label(a.e)}|${label(b.e)}`;
      if (seenBox.has(k)) continue;
      seenBox.add(k);
      out.push(["chevauche-boite", `${a.kind} ${label(a.e)} et ${b.kind} ${label(b.e)} se coupent sur ${Math.round(w)} × ${Math.round(h)} px`]);
    }
  }

  // 10. mots coupés en fin de ligne (« Ouvrir le de/vis ») : colonne trop étroite
  // ou césure forcée. Un mot sur deux lignes sans trait d'union est un défaut.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seenWord = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.textContent.trim() || !visible(el) || el.closest("svg, script, style, [data-coupe-admise]")) continue;
    const r0 = el.getBoundingClientRect();
    if (r0.bottom < 0 || r0.top > vh) continue;
    for (const m of n.textContent.matchAll(/[\p{L}\p{N}]{4,}/gu)) {
      const range = document.createRange();
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top)));
      if (tops.size < 2) continue;
      const k = `${label(el)}|${m[0]}`;
      if (seenWord.has(k)) continue;
      seenWord.add(k);
      out.push(["mot-coupe", `« ${m[0]} » est coupé sur deux lignes dans ${label(el)}`]);
    }
  }
  return out;
}

// Choix sélectionnés : pastille d'option, onglet, filtre, lien de la page en cours.
const CHOISIS = '[aria-pressed="true"], [aria-current]:not([aria-current="false"]), [aria-selected="true"], button.active, a.active, .is-active, label:has(> input:checked)';

// Sous la souris, un choix sélectionné doit rester lisible comme sélectionné :
// son fond et son texte ne virent pas (noir qui passe au blanc, par exemple).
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
      // Un fond transparent compte comme le blanc de la page.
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

// Premier devis de la liste, sauf --devis <id> ; sans devis, ses pages sont sautées.
let devis = args.devis;
// Fiches du catalogue de démo (fictif ou réaliste, APP_DEMO_CATALOGUE=reel) :
// la première sert de fiche contrôlée, les sept premières de devis de départ.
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
  // Base de démo vide : un devis de sept lignes est créé depuis le catalogue, pour
  // contrôler aussi le devis, la planche et la fiche produit avec le volet « Devis
  // ouvert » (sans devis, le recouvrement de la PR 91 passait inaperçu).
  if (!devis && !args["sans-devis"]) {
    for (const id of fiches.slice(0, 7)) {
      await p.goto(`${targets[0][1]}/app/catalogue/${id}`, { waitUntil: "networkidle" }).catch(() => null);
      const add = p.locator(".product-add button.primary").first();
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
for (const e of ETATS) e[0] = e[0].replace(":fiche", fiches[0]);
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
      // Souris hors du menu : sur grand écran, il s'ouvre au survol.
      await page.mouse.move((page.viewportSize()?.width ?? 1200) - 5, (page.viewportSize()?.height ?? 800) - 5);
      await page.waitForTimeout(300);
      if (await page.locator(".error-page").count()) { defaut("page-erreur", "page d'erreur de l'outil affichée", `${role} ${path}`, f); continue; }
      const arrived = new URL(page.url()).pathname;
      if (arrived !== path.split("?")[0]) { defaut("redirection", `renvoyé vers ${arrived}`, `${role} ${path}`, f); continue; }
      const text = await page.locator("body").innerText().catch(() => "");
      if (ATTENDUS[path] && !ATTENDUS[path].test(text)) defaut("attendu", `contenu attendu absent (${ATTENDUS[path]})`, `${role} ${path}`, f);
      if (!(await page.locator("h1:visible, h2:visible").count().catch(() => 0))) defaut("attendu", "aucun titre visible", `${role} ${path}`, f);
      if (click) {
        let missing = null;
        for (const raw of click.split(" ;; ")) {
          const optional = raw.startsWith("?");
          const step = optional ? raw.slice(1) : raw;
          const target = page.locator(step).first();
          if (!(await target.isVisible().catch(() => false))) {
            if (optional) continue;
            missing = step;
            break;
          }
          await target.click();
          await page.waitForTimeout(400);
        }
        if (missing) { defaut("action-absente", `${missing} introuvable`, `${role} ${path}`, f); continue; }
        // Menus de l'outil (relecture 7, défaut 2) : le déclencheur dit qu'il
        // est ouvert, et le calque du menu tient dans l'écran.
        const last = page.locator(click.split(" ;; ").at(-1).replace(/^\?/, "")).first();
        const expanded = await last.getAttribute("aria-expanded").catch(() => null);
        if (expanded === "false") defaut("action-absente", `${click} : le menu ne s'ouvre pas`, `${role} ${path}`, f);
        const hors = await page.evaluate(() => [...document.querySelectorAll("[data-radix-popper-content-wrapper]")].some((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && (r.left < -1 || r.top < -1 || r.right > document.documentElement.clientWidth + 1 || r.bottom > innerHeight + 1);
        }));
        if (hors) defaut("debordement", `${click} : le menu sort de l'écran`, `${role} ${path}`, f);
        // Marge entre le calque et le bord de l'écran (relecture 8, défaut 6) :
        // un menu plus étroit que l'écran garde 8 px de chaque côté.
        const bord = await page.evaluate(() => [...document.querySelectorAll("[data-radix-popper-content-wrapper]")].some((e) => {
          const r = e.getBoundingClientRect(), vw = document.documentElement.clientWidth;
          return r.width > 0 && r.width < vw - 16 && (r.left < 8 || r.right > vw - 8);
        }));
        if (bord) defaut("menu-bord", `${click} : le menu touche le bord de l'écran`, `${role} ${path}`, f);
      }
      pagesSeen++;
      const seen = new Set();
      const label = click ? `${path} (${click} ouvert)` : path;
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
