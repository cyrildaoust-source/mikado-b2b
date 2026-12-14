// Audit de l'interface noté sur 100, écran par écran et largeur par largeur.
//
//   npm run audit:ui -- [--base http://localhost:3001] [--admin http://localhost:3000]
//                       [--largeurs 320,390,820,1024,1280,1440] [--pages /app,/app/devis]
//                       [--sortie /tmp/audit-ui] [--devis <id>] [--partage <jeton>] [--sans-etats]
//
// Grille (100 points par vue, 5 points retirés par défaut distinct, plancher 0
// par rubrique) :
//   cadre         25  rien ne sort de l'écran ni de son cadre, rien ne se chevauche
//   alignement    20  bords alignés dans une pile, centres et hauteurs égaux sur une rangée
//   coherence     20  tailles de texte, hauteurs et rayons des commandes pris dans la charte
//   etats         15  focus visible au clavier, survol qui répond, commande inactive lisible
//   accessibilite 20  axe-core (WCAG 2.2 AA) : contrastes, noms, cibles
//
// Complète scripts/controle-visuel.mjs (coins coupés, commandes recouvertes).
// Le serveur tourne en démo, comme pour le contrôle visuel. Code de sortie 1
// tant qu'une vue n'a pas 100.
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]?.startsWith("--") ? "1" : (all[i + 1] ?? "1")]);
    return acc;
  }, []),
);
const out = args.sortie ?? "/tmp/audit-ui";
mkdirSync(out, { recursive: true });
const WIDTHS = (args.largeurs ?? "320,390,820,1024,1280,1440").split(",").map(Number);
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

const MAX = { cadre: 25, alignement: 20, coherence: 20, etats: 15, accessibilite: 20 };
// Charte : tailles de texte, hauteurs et rayons admis pour une commande.
const CHARTE = {
  fonts: [11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44, 48],
  heights: [24, 28, 30, 32, 34, 36, 40, 44, 48, 52, 56],
  radii: [0, 4, 6, 8, 10, 12, 14, 16],
  // Une seule échelle d'espacement entre les blocs (marges et gaps).
  spaces: [1, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64],
};

const PAGES = {
  archi: [
    "/app",
    "/app/devis",
    "/app/catalogue",
    "/app/catalogue/:fiche",
    "/app/selection",
    "/app/quotes/:devis",
    "/app/quotes/:devis/moodboard",
    "/app/quotes/:devis/carnet",
    "/app/carnets",
    "/app/marques",
    "/app/compte",
    "/app/compte?onglet=parrainage",
    "/app/cabinet",
  ],
  admin: [
    "/app",
    "/app/devis",
    "/app/commandes",
    "/app/a-facturer",
    "/app/marques",
    "/app/matieres",
    "/app/activite",
    "/app/utilisateurs",
    "/app/parrainage",
  ],
  public: ["/connexion", "/mot-de-passe-oublie", "/nouveau-mot-de-passe/lien-expire", "/inscription", "/conditions", "/mentions-legales", ...(args.partage ? [`/d/${args.partage}`] : [])],
};
// États à ouvrir : [rôle, page, largeurs (null = toutes), sélecteur à cliquer, nom].
const ETATS = args["sans-etats"]
  ? []
  : [
      ["archi", "/app", [320, 390, 820, 1024], ".pro-nav-toggle", "menu"],
      ["archi", "/app/catalogue", null, ".price-view-menu > summary", "prix"],
      ["archi", "/app/catalogue/:fiche", null, ".price-view-menu > summary", "prix"],
      ["archi", "/app/quotes/:devis", null, ".header-actions .action-menu > summary", "autres-actions"],
      ["archi", "/app/catalogue", null, ".dock-pick-quote > summary", "dock-devis"],
      ["admin", "/app", [320, 390, 820, 1024], ".pro-nav-toggle", "menu"],
      // Menu replié en icônes : en dernier, le choix reste dans le navigateur.
      ["archi", "/app", [1280, 1440], ".nav-collapse", "menu-replie"],
      ["admin", "/app", [1280, 1440], ".nav-collapse", "menu-replie"],
    ];

/* ------------------------------------------------------------------ */
/* Dans la page                                                        */
/* ------------------------------------------------------------------ */
function inspect(CHARTE) {
  const found = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const add = (cat, kind, msg) => found.push([cat, kind, msg]);
  const label = (e) => {
    const t = (e.innerText || e.value || e.getAttribute?.("aria-label") || "").trim().replace(/\s+/g, " ");
    const cls = [...(e.classList ?? [])].slice(0, 2).join(".");
    return `${e.tagName.toLowerCase()}${cls ? "." + cls : ""}${t ? ` « ${t.slice(0, 32)} »` : ""}`;
  };
  const modal = [...document.querySelectorAll("dialog[open]")].find((d) => d.matches(":modal"));
  const styleOf = (() => {
    const cache = new WeakMap();
    return (e) => cache.get(e) ?? (cache.set(e, getComputedStyle(e)), cache.get(e));
  })();
  const hiddenUp = new WeakMap();
  const visible = (e) => {
    if (modal && !modal.contains(e)) return false;
    if (hiddenUp.has(e)) return hiddenUp.get(e);
    let v = true;
    const cs = styleOf(e);
    const r = e.getBoundingClientRect();
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) v = false;
    else if (r.width < 2 || r.height < 2) v = false;
    else if (e.closest("dialog:not([open]), details:not([open]) > :not(summary), [hidden], [inert], .visually-hidden, .sr-only, .skip-link")) v = false;
    else if (cs.clipPath !== "none" && r.width <= 2) v = false;
    else if (e.parentElement && e.parentElement !== document.body && !visible(e.parentElement)) v = false;
    hiddenUp.set(e, v);
    return v;
  };
  const transparent = (c) => !c || c === "transparent" || /rgba\(.*,\s*0\)$/.test(c);
  const framed = (e) => {
    const cs = styleOf(e);
    const sides = ["Top", "Right", "Bottom", "Left"].filter((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== "none" && !transparent(cs[`border${s}Color`]));
    if (sides.length >= 3) return true;
    if (cs.boxShadow !== "none" && !/inset/.test(cs.boxShadow) && sides.length === 0 && !transparent(cs.backgroundColor)) return true;
    if (!transparent(cs.backgroundColor)) {
      let p = e.parentElement;
      while (p && transparent(styleOf(p).backgroundColor)) p = p.parentElement;
      const pbg = p ? styleOf(p).backgroundColor : "rgb(255, 255, 255)";
      return pbg !== cs.backgroundColor;
    }
    return false;
  };
  const clips = (e) => {
    const cs = styleOf(e);
    return ["hidden", "clip", "auto", "scroll"].includes(cs.overflowX) || ["hidden", "clip", "auto", "scroll"].includes(cs.overflowY);
  };
  // Rectangle réellement visible d'un nœud : rogné par les ancêtres qui masquent.
  const clipped = (r, e) => {
    let { left, right, top, bottom } = r;
    for (let p = e; p && p !== document.documentElement; p = p.parentElement) {
      if (!clips(p)) continue;
      const pr = p.getBoundingClientRect();
      left = Math.max(left, pr.left); right = Math.min(right, pr.right);
      top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom);
    }
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  };
  const inView = (r) => r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;

  // Textes visibles, un rectangle par ligne.
  const texts = [];
  {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!n.textContent.trim() || !el || !visible(el)) continue;
      if (el.closest("svg, option, script, style, noscript")) continue;
      // Planche du mood board : une image à l'échelle, ses textes suivent sa taille.
      if (el.closest("[data-planche]")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 2 || r.height < 2) continue;
        const c = clipped(r, el);
        if (c.width < 2 || c.height < 2) continue;
        texts.push({ r, c, el });
      }
    }
  }
  const controls = [...document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button]")].filter(visible);

  /* ---------------- cadre ---------------- */
  if (document.documentElement.scrollWidth > vw + 1) add("cadre", "debord-page", `la page défile de côté (${document.documentElement.scrollWidth} px pour ${vw})`);
  // Hors de l'écran sur le côté.
  const outside = new Set();
  for (const { c, el } of texts) {
    if (!inView(c)) continue;
    if (c.right > vw + 1 || c.left < -1) outside.add(el);
  }
  for (const e of [...controls, ...document.querySelectorAll("img")]) {
    if (!visible(e)) continue;
    const c = clipped(e.getBoundingClientRect(), e.parentElement);
    if (c.width < 2 || !inView(c)) continue;
    if (c.right > vw + 1 || c.left < -1) outside.add(e);
  }
  for (const e of outside) {
    // Zone qui défile de côté exprès (bande d'onglets, tableau) : admis.
    let scroller = false;
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = styleOf(p).overflowX;
      if ((o === "auto" || o === "scroll") && p.scrollWidth > p.clientWidth + 1) scroller = true;
    }
    if (!scroller) add("cadre", "hors-ecran", `${label(e)} sort de l'écran`);
  }
  // Sort de son cadre : un texte ou une commande dépasse du premier cadre dessiné autour.
  const overflowFrame = (r, el, what) => {
    for (let p = el === what ? el.parentElement : el; p && p !== document.body; p = p.parentElement) {
      const cs = styleOf(p);
      if (framed(p) && cs.display !== "inline") {
        const pr = p.getBoundingClientRect();
        const dx = Math.max(pr.left - r.left, r.right - pr.right);
        const dy = Math.max(pr.top - r.top, r.bottom - pr.bottom);
        if (dx > 1.5 || dy > 1.5) {
          // Pastille posée exprès à cheval sur le bord (bouton + d'une photo, compteur).
          let hop = false;
          for (let q = what; q && q !== p; q = q.parentElement) if (["absolute", "fixed"].includes(styleOf(q).position)) hop = true;
          if (!hop) add("cadre", "sort-du-cadre", `${label(what)} dépasse de ${label(p)} de ${Math.round(Math.max(dx, dy))} px`);
        }
        return;
      }
      if (["absolute", "fixed", "sticky"].includes(cs.position)) return;
    }
  };
  for (const { c, el } of texts) if (inView(c)) overflowFrame(c, el, el);
  for (const e of controls) {
    const r = e.getBoundingClientRect();
    if (inView(r) && !["absolute", "fixed"].includes(styleOf(e).position)) overflowFrame(clipped(r, e.parentElement), e, e);
  }
  // Texte coupé sans points de suspension.
  for (const e of document.querySelectorAll("button, a, label, summary, th, td, h1, h2, h3, h4, p, span, strong, small, li, dt, dd")) {
    if (!visible(e) || !e.textContent.trim()) continue;
    const cs = styleOf(e);
    if (!["hidden", "clip"].includes(cs.overflowX) || cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none") continue;
    if (e.scrollWidth > e.clientWidth + 2 && inView(e.getBoundingClientRect())) add("cadre", "texte-coupe", `${label(e)} : ${e.scrollWidth - e.clientWidth} px de texte masqués sans « … »`);
  }
  // Chevauchement de deux textes lisibles.
  {
    const top = (t) => {
      const x = (t.c.left + t.c.right) / 2, y = (t.c.top + t.c.bottom) / 2;
      if (x < 0 || x >= vw || y < 0 || y >= vh) return false;
      const hit = document.elementFromPoint(x, y);
      return !!hit && (hit === t.el || t.el.contains(hit) || hit.contains(t.el));
    };
    const LAYER = "details[open] > :not(summary), dialog[open], .pro-nav-links, [role=dialog], [role=listbox]";
    const shown = texts.filter((t) => inView(t.c) && top(t));
    const seen = new Set();
    for (let i = 0; i < shown.length; i++) {
      for (let j = i + 1; j < shown.length; j++) {
        const a = shown[i], b = shown[j];
        if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        // Menu ouvert ou tiroir : il passe par-dessus la page, c'est son rôle.
        const la = a.el.closest(LAYER), lb = b.el.closest(LAYER);
        if (la !== lb) continue;
        const w = Math.min(a.c.right, b.c.right) - Math.max(a.c.left, b.c.left);
        const h = Math.min(a.c.bottom, b.c.bottom) - Math.max(a.c.top, b.c.top);
        if (w < 3 || h < 4) continue;
        const k = label(a.el) + "|" + label(b.el);
        if (seen.has(k)) continue;
        seen.add(k);
        add("cadre", "chevauchement", `${label(a.el)} et ${label(b.el)} se chevauchent (${Math.round(w)} × ${Math.round(h)} px)`);
      }
    }
  }

  /* ---------------- alignement ---------------- */
  const boxed = (e) => {
    const cs = styleOf(e);
    return parseFloat(cs.borderTopWidth) > 0 && !transparent(cs.borderTopColor) ? true : !transparent(cs.backgroundColor);
  };
  const firstText = (e) => {
    let best = null;
    for (const t of texts) if (e.contains(t.el) && (!best || t.r.top < best.r.top - 1 || (Math.abs(t.r.top - best.r.top) <= 1 && t.r.left < best.r.left))) best = t;
    return best;
  };
  // Actions en double (Cyril, 07/12/2026 : dans une carte du catalogue, le nom
  // et « Fiche produit » ouvraient la même page). Dans un même élément de
  // liste, deux liens visibles et libellés différemment vers la même adresse.
  for (const box of document.querySelectorAll("main li, main article, main tr")) {
    if (box.querySelector("li, article, tr")) continue;
    const byHref = new Map();
    for (const l of box.querySelectorAll("a[href]")) {
      if (!visible(l) || l.getAttribute("aria-hidden") === "true" || !l.textContent.trim()) continue;
      const h = l.getAttribute("href");
      if (!byHref.has(h)) byHref.set(h, new Set());
      byHref.get(h).add(l.textContent.trim().slice(0, 30));
    }
    for (const [h, names] of byHref) if (names.size > 1) { add("coherence", "action-en-double", `deux liens vers ${h} dans le même bloc : « ${[...names].join(" » et « ")} »`); break; }
  }
  // Axe du menu de gauche (Cyril, 07/12/2026 : logo, « + », icônes et pastille
  // du compte n'étaient pas centrés entre eux, et l'audit ne le voyait pas).
  // Replié : tous les repères ont le même centre. Ouvert : le même bord gauche.
  const rail = document.querySelector(".pro-nav");
  if (rail && innerWidth >= 1181) {
    const folded = rail.classList.contains("is-collapsed");
    const marks = [];
    const push = (name, left, right) => marks.push([name, folded ? (left + right) / 2 : left]);
    const wm = rail.querySelector(".mk-wordmark");
    if (wm) {
      // Le « M » est un pseudo-élément : on reconstitue sa boîte.
      const r = wm.getBoundingClientRect(), b = getComputedStyle(wm, "::before"), cs = getComputedStyle(wm);
      const bw = parseFloat(b.width) || 0, ml = parseFloat(b.marginLeft) || 0, mr = parseFloat(b.marginRight) || 0;
      const left = cs.justifyContent === "center" ? r.left + (r.width - (bw + ml + mr)) / 2 + ml : r.left + ml;
      push("logo", left, left + bw);
    }
    const plus = rail.querySelector(".pro-new-quote button");
    if (plus && folded) { const r = plus.getBoundingClientRect(); push("bouton +", r.left, r.right); }
    for (const i of rail.querySelectorAll(".pro-nav-links > a > .nav-icon")) { const r = i.getBoundingClientRect(); if (r.width) push("icône « " + (i.parentElement.title || i.parentElement.textContent.trim()) + " »", r.left, r.right); }
    const pill = rail.querySelector(".account-initials");
    if (pill) { const r = pill.getBoundingClientRect(); if (r.width) push("pastille du compte", r.left, r.right); }
    const ref = marks.find((m) => m[0].startsWith("icône"));
    if (ref) for (const [name, x] of marks) if (Math.abs(x - ref[1]) > 0.6) add("alignement", "axe-menu", `menu ${folded ? "replié" : "ouvert"} : ${name} à ${(x - ref[1]).toFixed(1)} px de l'axe des icônes`);
    const persons = [...rail.querySelectorAll(".pro-nav-links > a.nav-account")].filter((e) => e.getBoundingClientRect().width > 0);
    if (persons.length && pill) add("coherence", "compte-en-double", "le menu montre une entrée « Mon compte » et la pastille du compte");
  }
  // Bord gauche visible d'un bloc sans cadre : son premier texte, ou le cadre
  // (bouton, carte) qui contient ce texte. Le libellé d'un bouton ne se compare
  // pas au texte d'une carte : c'est le bord du bouton que l'œil aligne.
  const edgeOf = (kid, rect) => {
    const t = firstText(kid);
    if (!t) return rect.left;
    for (let n = t.el; n && n !== kid; n = n.parentElement) if (framed(n)) return n.getBoundingClientRect().left;
    return t.r.left;
  };
  const seenAlign = new Set();
  for (const parent of document.querySelectorAll("main, main *, .pro-nav, .pro-nav *, footer, dialog[open], dialog[open] *")) {
    if (!visible(parent) || parent.children.length < 2) continue;
    const pcs = styleOf(parent);
    if (pcs.display === "inline" || parent.closest("svg, table, select")) continue;
    const kids = [...parent.children].filter((k) => visible(k) && !["absolute", "fixed"].includes(styleOf(k).position) && styleOf(k).display !== "inline" && inView(k.getBoundingClientRect()));
    if (kids.length < 2) continue;
    const rects = kids.map((k) => k.getBoundingClientRect());
    // Pile : bords gauches presque alignés (1 à 4 px d'écart).
    for (let i = 0; i < kids.length - 1; i++) {
      const a = rects[i], b = rects[i + 1];
      if (b.top < a.bottom - 1) continue; // pas l'un sous l'autre
      const la = framed(kids[i]) ? a.left : edgeOf(kids[i], a);
      const lb = framed(kids[i + 1]) ? b.left : edgeOf(kids[i + 1], b);
      const ta = styleOf(kids[i]).textAlign, tb = styleOf(kids[i + 1]).textAlign;
      if (["center", "right", "end"].includes(ta) || ["center", "right", "end"].includes(tb)) continue;
      const d = Math.abs(la - lb);
      if (d > 0.9 && d <= 4) {
        const k = `pile|${label(kids[i])}|${label(kids[i + 1])}`;
        if (!seenAlign.has(k)) { seenAlign.add(k); add("alignement", "bord-gauche", `${label(kids[i])} et ${label(kids[i + 1])} : bords gauches décalés de ${d.toFixed(1)} px`); }
      }
      if (framed(kids[i]) && framed(kids[i + 1])) {
        const dr = Math.abs(a.right - b.right);
        if (dr > 0.9 && dr <= 4 && Math.abs(a.left - b.left) < 0.9) {
          const k = `pile-d|${label(kids[i])}|${label(kids[i + 1])}`;
          if (!seenAlign.has(k)) { seenAlign.add(k); add("alignement", "bord-droit", `${label(kids[i])} et ${label(kids[i + 1])} : bords droits décalés de ${dr.toFixed(1)} px`); }
        }
      }
    }
    // Rangée : commandes de hauteurs ou de centres presque égaux.
    for (let i = 0; i < kids.length - 1; i++) {
      const a = rects[i], b = rects[i + 1];
      const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlap < Math.min(a.height, b.height) * 0.6 || b.left < a.right - 1) continue;
      const ctl = (k) => k.matches("button, a.button, input:not([type=checkbox]):not([type=radio]), select, summary, details") && (k.matches("details") ? boxed(k.querySelector("summary") ?? k) : boxed(k));
      const box = (k, r) => (k.matches("details") ? (k.querySelector("summary")?.getBoundingClientRect() ?? r) : r);
      if (ctl(kids[i]) && ctl(kids[i + 1])) {
        const ra = box(kids[i], a), rb = box(kids[i + 1], b);
        const dh = Math.abs(ra.height - rb.height);
        const dc = Math.abs((ra.top + ra.bottom) / 2 - (rb.top + rb.bottom) / 2);
        if (dh > 0.9 && dh <= 8) add("alignement", "hauteurs", `${label(kids[i])} (${ra.height.toFixed(0)} px) et ${label(kids[i + 1])} (${rb.height.toFixed(0)} px) : hauteurs différentes sur une rangée`);
        else if (dc > 0.9 && dc <= 6) add("alignement", "centres", `${label(kids[i])} et ${label(kids[i + 1])} : centres décalés de ${dc.toFixed(1)} px sur une rangée`);
      } else if (!framed(kids[i]) && !framed(kids[i + 1])) {
        // Deux textes de même taille sur une rangée : même ligne de base.
        const ta = firstText(kids[i]), tb = firstText(kids[i + 1]);
        if (!ta || !tb) continue;
        const fa = styleOf(ta.el), fb = styleOf(tb.el);
        if (fa.fontSize !== fb.fontSize || fa.lineHeight !== fb.lineHeight) continue;
        if (kids[i].querySelector("img, svg, input, button") || kids[i + 1].querySelector("img, svg, input, button")) continue;
        // une seule ligne de chaque côté
        if (a.height > parseFloat(fa.fontSize) * 2.2 || b.height > parseFloat(fb.fontSize) * 2.2) continue;
        const d = Math.abs(ta.r.bottom - tb.r.bottom);
        if (d > 0.9 && d <= 5) add("alignement", "ligne-de-base", `${label(kids[i])} et ${label(kids[i + 1])} : textes décalés de ${d.toFixed(1)} px sur une rangée`);
      }
    }
  }
  // Libellé centré en hauteur dans sa commande.
  for (const e of controls) {
    if (!e.matches("button, a.button, summary") || !boxed(e) || e.querySelector("img, svg, small, input")) continue;
    const r = e.getBoundingClientRect();
    if (!inView(r)) continue;
    const ts = texts.filter((t) => e.contains(t.el));
    if (ts.length !== 1) continue;
    const d = Math.abs((ts[0].r.top + ts[0].r.bottom) / 2 - (r.top + r.bottom) / 2);
    if (d > 1.6) add("alignement", "decentre", `${label(e)} : libellé décentré de ${d.toFixed(1)} px en hauteur`);
  }

  /* ---------------- cohérence ---------------- */
  {
    const offFont = new Map();
    for (const { el, c } of texts) {
      if (!inView(c)) continue;
      // Page d'un carnet : le texte de l'architecte suit la taille de la page
      // (aperçu ou zoom), ce n'est pas une taille de l'interface.
      if (el.closest(".cn-sheet")) continue;
      const f = parseFloat(styleOf(el).fontSize);
      if (!CHARTE.fonts.includes(f)) offFont.set(f, offFont.get(f) ?? el);
    }
    for (const [f, el] of offFont) add("coherence", "taille-texte", `texte de ${f} px hors charte : ${label(el)}`);
    const offH = new Map(), offR = new Map();
    for (const e of controls) {
      if (!e.matches("button, a.button, summary, input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]), select") || !boxed(e)) continue;
      const r = e.getBoundingClientRect();
      if (!inView(r)) continue;
      const cs = styleOf(e);
      const h = Math.round(r.height * 10) / 10;
      // Bouton rond ou carré d'icône : sa taille est libre, son rayon aussi.
      const icon = Math.abs(r.width - r.height) < 1.5;
      if (!icon && e.matches("button, a.button, summary, select, input") && !CHARTE.heights.includes(h) && cs.whiteSpace !== "normal" && r.height < 60) offH.set(h, offH.get(h) ?? e);
      const rad = parseFloat(cs.borderTopLeftRadius);
      const pill = rad >= r.height / 2 - 0.5;
      if (!icon && !pill && !CHARTE.radii.includes(rad)) offR.set(rad, offR.get(rad) ?? e);
    }
    for (const [h, e] of offH) add("coherence", "hauteur-commande", `commande de ${h} px de haut hors charte : ${label(e)}`);
    for (const [r, e] of offR) add("coherence", "rayon", `rayon de ${r} px hors charte : ${label(e)}`);
    // Boutons pleins voisins : un seul rayon par rangée.
    for (const parent of new Set(controls.map((c) => c.parentElement))) {
      const row = [...parent.children].filter((k) => k.matches("button, a.button") && visible(k) && boxed(k));
      if (row.length < 2) continue;
      const radii = new Set(row.filter((k) => Math.abs(k.getBoundingClientRect().width - k.getBoundingClientRect().height) > 1.5).map((k) => styleOf(k).borderTopLeftRadius));
      if (radii.size > 1) add("coherence", "rayons-voisins", `boutons voisins de rayons différents (${[...radii].join(", ")}) : ${label(row[0])}`);
    }
  }

  /* ---------------- rythme et cadres ---------------- */
  {
    const all = [...document.querySelectorAll("body *")].filter((e) => !e.closest("svg, [data-planche], option, script, style") && visible(e));
    const px = (v) => Math.round(parseFloat(v) * 100) / 100 || 0;
    const kw = (e, prop) => { try { return String(e.computedStyleMap().get(prop)); } catch { return ""; } };
    const kidsOf = (e) => [...e.children].filter((k) => visible(k) && !["absolute", "fixed"].includes(styleOf(k).position));
    // Une seule échelle d'espacement entre les blocs.
    const offGap = new Map();
    const note = (v, e) => { if (v > 0 && !CHARTE.spaces.includes(v) && !offGap.has(v)) offGap.set(v, e); };
    for (const e of all) {
      const r = e.getBoundingClientRect();
      if (!inView(r)) continue;
      const cs = styleOf(e);
      const kids = kidsOf(e);
      if (/flex|grid/.test(cs.display) && kids.length > 1) {
        const col = /grid/.test(cs.display) || /column/.test(cs.flexDirection) || cs.flexWrap !== "nowrap";
        const row = /grid/.test(cs.display) || !/column/.test(cs.flexDirection);
        const tops = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top)));
        const lefts = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().left)));
        if (col && tops.size > 1) note(px(cs.rowGap), e);
        if (row && lefts.size > 1) note(px(cs.columnGap), e);
        // Un espace n'a qu'un propriétaire : pas de marge d'enfant en plus du gap.
        if (px(cs.rowGap) > 0 && tops.size > 1 && lefts.size === 1) {
          for (const k of kids) {
            const mt = kw(k, "margin-top"), mb = kw(k, "margin-bottom");
            // Un titre garde le droit d'ouvrir son groupe par plus d'air au-dessus.
            const titre = k.matches("h1, h2, h3, h4, legend, [role=heading]");
            if ((mt !== "auto" && px(mt) > 0 && k !== kids[0] && !titre) || (mb !== "auto" && px(mb) > 0 && k !== kids.at(-1))) {
              add("alignement", "marge-en-double", `${label(k)} ajoute une marge au gap de ${px(cs.rowGap)} px de ${label(e).slice(0, 40)}`);
              break;
            }
          }
        }
      }
      for (const prop of ["margin-top", "margin-bottom"]) {
        const v = kw(e, prop);
        if (v && v !== "auto" && !e.matches("input, button, select, textarea")) note(px(v), e);
      }
    }
    for (const [v, e] of offGap) add("coherence", "espacement", `espacement de ${v} px hors échelle : ${label(e)}`);
    // Un titre appartient à ce qui le suit.
    for (const h of all) {
      if (!h.matches("h1, h2, h3, h4")) continue;
      const sibs = kidsOf(h.parentElement);
      const i = sibs.indexOf(h);
      if (i <= 0 || i >= sibs.length - 1) continue;
      const r = h.getBoundingClientRect(), a = sibs[i - 1].getBoundingClientRect(), b = sibs[i + 1].getBoundingClientRect();
      if (!inView(r) || a.bottom > r.top + 1 || b.top < r.bottom - 1) continue;
      const above = r.top - a.bottom, below = b.top - r.bottom;
      if (above < below - 1) add("alignement", "titre-detache", `${label(h)} : ${above.toFixed(0)} px au-dessus, ${below.toFixed(0)} px en dessous, le titre est plus près du bloc précédent`);
    }
    // Pas de cadre dans un cadre.
    const card = (e) => {
      if (e.matches("button, a, input, select, textarea, summary, label, img, picture, td, th, tr, table, li, dialog, kbd, code, mark, span, small, b, strong") || e.closest("button, a, summary, label")) return false;
      const cs = styleOf(e), r = e.getBoundingClientRect();
      if (r.width < 120 || r.height < 48) return false;
      return ["Top", "Right", "Bottom", "Left"].every((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== "none" && !transparent(cs[`border${s}Color`]));
    };
    const seenCard = new Set();
    for (const e of all) {
      if (!inView(e.getBoundingClientRect()) || !card(e)) continue;
      let p = e.parentElement;
      while (p && p !== document.body && !card(p)) p = p.parentElement;
      if (!p || p === document.body) continue;
      const k = `${label(p).slice(0, 30)}|${[...e.classList].slice(0, 2).join(".")}`;
      if (seenCard.has(k)) continue;
      seenCard.add(k);
      add("cadre", "cadre-imbrique", `${label(e).slice(0, 44)} : cadre posé dans le cadre ${label(p).slice(0, 44)}`);
    }
    // Pas de grand bloc plein, sombre ou coloré : la couleur va à l'état et à l'action.
    for (const e of all) {
      if (e.matches("button, a, input, select, textarea, summary, img, picture, video, canvas") || e.closest("button, a, summary, [data-planche]")) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 240 || r.height < 100 || !inView(r)) continue;
      const m = styleOf(e).backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (!m || (m.length > 3 && m[3] < 0.5)) continue;
      const lum = (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255;
      const sat = Math.max(m[0], m[1], m[2]) - Math.min(m[0], m[1], m[2]);
      if (lum < 0.6 || sat > 60) add("coherence", "bloc-plein", `${label(e).slice(0, 44)} : grand bloc plein (${styleOf(e).backgroundColor})`);
    }
    // Montants : chiffres de largeur fixe.
    const loose = texts.find((t) => inView(t.c) && /\d[,.]\d{2}\s*€/.test(t.el.textContent) && !/tabular-nums/.test(styleOf(t.el).fontVariantNumeric));
    if (loose) add("coherence", "chiffres", `montant sans chiffres tabulaires : ${label(loose.el)}`);
  }

  /* ---------------- états (partie statique) ---------------- */
  for (const e of document.querySelectorAll("button:disabled, input:disabled, select:disabled")) {
    if (!visible(e)) continue;
    if (styleOf(e).cursor === "pointer") add("etats", "inactif", `${label(e)} est inactif mais garde le curseur de clic`);
  }
  return found;
}

/** Focus au clavier : chaque commande atteinte par Tab montre un contour. */
async function focusCheck(page) {
  return page.evaluate(async () => {
    const out = [];
    const label = (e) => {
      const t = (e.innerText || e.value || e.getAttribute?.("aria-label") || "").trim().replace(/\s+/g, " ");
      const cls = [...(e.classList ?? [])].slice(0, 2).join(".");
      return `${e.tagName.toLowerCase()}${cls ? "." + cls : ""}${t ? ` « ${t.slice(0, 32)} »` : ""}`;
    };
    const snap = (e) => {
      const cs = getComputedStyle(e);
      return [cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 ? cs.outlineWidth + cs.outlineColor : "", cs.boxShadow, cs.borderColor, cs.backgroundColor, cs.textDecorationLine].join("|");
    };
    const list = [...document.querySelectorAll("a[href], button:not(:disabled), input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex='-1'])")]
      .filter((e) => {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        return r.width > 2 && r.height > 2 && cs.visibility !== "hidden" && !e.closest("[inert], dialog:not([open]), details:not([open]) > :not(summary), .skip-link");
      })
      .slice(0, 80);
    const seen = new Set();
    // Champ déjà actif à l'ouverture (autoFocus) : on part d'une page sans focus.
    document.activeElement?.blur?.();
    for (const e of list) {
      const before = snap(e);
      // Le contour peut être porté par l'enveloppe (champ dans un cadre, case stylée).
      const wrap = e.closest("label, .field, .qty, .search, .password-field") ?? e.parentElement;
      const wrapBefore = wrap ? snap(wrap) : "";
      const sib = e.nextElementSibling;
      const sibBefore = sib ? snap(sib) : "";
      e.focus({ focusVisible: true });
      if (document.activeElement !== e) continue;
      const after = snap(e);
      const ok = after !== before || (wrap && snap(wrap) !== wrapBefore) || (sib && snap(sib) !== sibBefore);
      e.blur();
      if (!ok) {
        const k = e.tagName + "." + e.className;
        if (!seen.has(k)) { seen.add(k); out.push(["etats", "focus", `${label(e)} : aucun contour visible au clavier`]); }
      }
    }
    return out;
  });
}

/** Survol : un bouton ou un lien de menu répond sous la souris (ordinateur). */
async function hoverCheck(page) {
  const out = [];
  const handles = await page.$$("main button:not(:disabled), main a.button, main summary, .pro-nav a, .pro-nav button");
  const seen = new Set();
  let n = 0;
  for (const h of handles) {
    if (n >= 40) break;
    const info = await h.evaluate((e) => {
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      const vis = r.width > 2 && r.height > 2 && cs.visibility !== "hidden" && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && !e.closest("[inert], details:not([open]) > :not(summary)");
      const hit = vis && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { ok: vis && !!hit && (hit === e || e.contains(hit)), key: e.tagName + "." + e.className, sel: e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-current") || e.classList.contains("active") || e.classList.contains("primary") };
    }).catch(() => ({ ok: false }));
    // Choix en cours ou bouton principal : son marquage ne doit pas céder au survol.
    if (!info.ok || info.sel || seen.has(info.key)) continue;
    seen.add(info.key);
    n++;
    const snap = () => h.evaluate((e) => { const cs = getComputedStyle(e); return [cs.backgroundColor, cs.color, cs.borderColor, cs.boxShadow, cs.textDecorationLine, cs.opacity, cs.transform, cs.cursor].join("|"); });
    await page.mouse.move(1, 1);
    const before = await snap().catch(() => null);
    await h.hover({ timeout: 1500, force: true }).catch(() => null);
    await page.waitForTimeout(200);
    const after = await snap().catch(() => null);
    if (before === null || after === null) continue;
    const text = await h.evaluate((e) => `${e.tagName.toLowerCase()}${e.className ? "." + String(e.className).split(" ").slice(0, 2).join(".") : ""} « ${(e.innerText || e.getAttribute("aria-label") || "").trim().slice(0, 32)} »`);
    if (!after.endsWith("pointer")) out.push(["etats", "curseur", `${text} : pas de curseur de clic au survol`]);
    else if (before === after) out.push(["etats", "survol", `${text} : rien ne change au survol`]);
  }
  await page.mouse.move(1, 1);
  return out;
}

async function axeCheck(page) {
  await page.evaluate(axeSource);
  const res = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, resultTypes: ["violations"] });
    return r.violations.map((v) => [v.id, v.help, v.nodes.length, v.nodes.slice(0, 3).map((n) => n.target.join(" ") + (n.any?.[0]?.message ? ` (${n.any[0].message.slice(0, 90)})` : "")).join(" ; ")]);
  });
  return res.map(([id, help, n, where]) => ["accessibilite", id, `${help} — ${n} élément${n > 1 ? "s" : ""} : ${where}`]);
}

/* ------------------------------------------------------------------ */
const browser = await chromium.launch();
const base = { archi: args.base ?? "http://localhost:3001", admin: args.admin ?? "http://localhost:3000", public: args.public ?? args.base ?? "http://localhost:3001" };
const roles = (args.roles ?? "archi,admin,public").split(",");

// Fiche et devis de démonstration.
let fiche = args.fiche, devis = args.devis;
{
  const p = await browser.newPage();
  if (!fiche) {
    await p.goto(base.archi + "/app/catalogue", { waitUntil: "networkidle" }).catch(() => null);
    fiche = (await p.locator('a[href^="/app/catalogue/"]').first().getAttribute("href").catch(() => null))?.match(/(\d+)/)?.[1];
  }
  if (!devis) {
    await p.goto(base.archi + "/app/devis", { waitUntil: "networkidle" }).catch(() => null);
    devis = (await p.locator('a[href^="/app/quotes/"]').first().getAttribute("href").catch(() => null))?.match(/(\d+)/)?.[1];
  }
  await p.close();
}
const fill = (p) => p.replace(":fiche", fiche).replace(":devis", devis);
const only = args.pages ? args.pages.split(",") : null;

const views = [];
for (const role of roles) {
  for (const path of PAGES[role]) {
    if ((path.includes(":fiche") && !fiche) || (path.includes(":devis") && !devis)) continue;
    if (only && !only.includes(path)) continue;
    views.push({ role, path: fill(path), raw: path, click: null, name: "" });
  }
}
for (const [role, path, widths, click, name] of ETATS) {
  if (!roles.includes(role) || (only && !only.includes(path))) continue;
  views.push({ role, path: fill(path), raw: path, click, name, widths });
}

const slug = (v) => `${v.role}${v.raw.replace(/[/?=:]+/g, "-").replace(/-$/, "") || "-accueil"}${v.name ? "--" + v.name : ""}`;
const results = [];

async function runWidth(w) {
  const touch = w <= 1024 && w !== 1024 ? true : false;
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 700 ? 780 : w < 1100 ? 1000 : 900 }, deviceScaleFactor: 1, hasTouch: touch, isMobile: w < 700 });
  const page = await ctx.newPage();
  for (const v of views) {
    if (v.widths && !v.widths.includes(w)) continue;
    const res = await page.goto(base[v.role] + v.path, { waitUntil: "networkidle" }).catch(() => null);
    const entry = { vue: slug(v), role: v.role, page: v.raw, etat: v.name, largeur: w, defauts: [] };
    results.push(entry);
    if (!res || res.status() >= 400 || (await page.locator(".error-page").count())) { entry.defauts.push(["cadre", "page-erreur", `réponse ${res?.status() ?? "injoignable"}`]); continue; }
    if (new URL(page.url()).pathname !== v.path.split("?")[0]) { entry.defauts.push(["cadre", "redirection", `renvoyé vers ${new URL(page.url()).pathname}`]); continue; }
    await page.mouse.move(w - 3, 3);
    await page.waitForTimeout(250);
    if (v.click) {
      const t = page.locator(v.click).first();
      if (!(await t.isVisible().catch(() => false))) { entry.defauts.push(["cadre", "action-absente", `${v.click} introuvable`]); continue; }
      await t.click();
      await page.waitForTimeout(350);
    }
    await page.screenshot({ path: `${out}/${slug(v)}-${w}.png`, fullPage: !v.click && w >= 700 ? false : false }).catch(() => null);
    const seen = new Set();
    const push = (list) => { for (const d of list) { const k = d.join("|"); if (!seen.has(k)) { seen.add(k); entry.defauts.push(d); } } };
    const steps = v.click ? [null] : await page.evaluate(() => {
      const h = document.documentElement.scrollHeight, vh = innerHeight, s = [];
      for (let y = 0; y < h - vh; y += vh - 140) s.push(y);
      s.push(Math.max(0, h - vh));
      return s.slice(0, 10);
    });
    for (const y of steps) {
      if (y !== null) { await page.evaluate((y) => window.scrollTo(0, y), y); await page.waitForTimeout(100); }
      push(await page.evaluate(inspect, CHARTE).catch((e) => [["cadre", "erreur-audit", String(e).slice(0, 200)]]));
    }
    if (!v.click) await page.evaluate(() => window.scrollTo(0, 0));
    // Menu ouvert : les cibles qu'il recouvre ne comptent pas comme trop petites.
    push((await axeCheck(page).catch((e) => [["accessibilite", "erreur-audit", String(e).slice(0, 200)]])).filter((d) => !(v.click && d[1] === "target-size")));
    if (!v.click) {
      push(await focusCheck(page).catch((e) => [["etats", "erreur-audit", String(e).slice(0, 200)]]));
      if (w >= 1280) push(await hoverCheck(page).catch((e) => [["etats", "erreur-audit", String(e).slice(0, 200)]]));
    }
  }
  await ctx.close();
}
// Deux largeurs à la fois : le serveur de démo n'en sert pas plus sans ralentir.
for (let i = 0; i < WIDTHS.length; i += 2) await Promise.all(WIDTHS.slice(i, i + 2).map(runWidth));
await browser.close();

for (const r of results) {
  r.notes = {};
  for (const [cat, max] of Object.entries(MAX)) r.notes[cat] = Math.max(0, max - 5 * r.defauts.filter((d) => d[0] === cat).length);
  r.note = Object.values(r.notes).reduce((a, b) => a + b, 0);
}
writeFileSync(`${out}/rapport.json`, JSON.stringify(results, null, 1));

// Tableau : une ligne par vue, une colonne par largeur.
const byView = new Map();
for (const r of results) { if (!byView.has(r.vue)) byView.set(r.vue, new Map()); byView.get(r.vue).set(r.largeur, r.note); }
console.log(`${"vue".padEnd(46)}${WIDTHS.map((w) => String(w).padStart(6)).join("")}`);
for (const [vue, notes] of byView) console.log(`${vue.padEnd(46)}${WIDTHS.map((w) => String(notes.get(w) ?? "·").padStart(6)).join("")}`);
// Défauts regroupés : le même défaut sur plusieurs vues ne s'écrit qu'une fois.
const grouped = new Map();
for (const r of results) for (const [cat, kind, msg] of r.defauts) {
  const k = `${cat}|${kind}|${msg}`;
  if (!grouped.has(k)) grouped.set(k, { cat, kind, msg, where: new Map() });
  const w = grouped.get(k).where;
  if (!w.has(r.vue)) w.set(r.vue, []);
  w.get(r.vue).push(r.largeur);
}
console.log("");
for (const d of [...grouped.values()].sort((a, b) => (a.cat + a.kind).localeCompare(b.cat + b.kind))) {
  const where = [...d.where].slice(0, 4).map(([v, ws]) => `${v} [${ws.join(",")}]`).join(" ; ") + (d.where.size > 4 ? ` ; +${d.where.size - 4} vues` : "");
  console.log(`${d.cat.padEnd(14)}${d.kind.padEnd(18)}${d.msg}\n${" ".repeat(32)}${where}`);
}
const total = results.length ? Math.round((results.reduce((a, r) => a + r.note, 0) / results.length) * 10) / 10 : 0;
const perfect = results.filter((r) => r.note === 100).length;
console.log(`\n${results.length} vues, ${perfect} à 100/100, moyenne ${total}/100, ${grouped.size} défauts distincts.`);
process.exit(results.length && perfect === results.length ? 0 : 1);
