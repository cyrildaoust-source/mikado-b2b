// Mesure des sauts de mise en page côté architecte, page par page et
// interaction par interaction.
//
//   node scripts/mesure-cls.mjs [--base http://localhost:3001] [--largeurs 320,375,414,820,1100,1180,1440]
//                               [--sortie /tmp/cls] [--pages /app,/app/quotes/:devis]
//                               [--langue nl-BE]
//
// Le serveur tourne en démo architecte (voir scripts/controle-visuel-complet.sh).
// --pages prend les chemins tels qu'ils sont écrits dans PAGES, gabarits compris
// (/app/catalogue/:fiche, /app/quotes/:devis, /app/quotes/:ouvert : un devis
// qui s'ouvre avec le catalogue à côté).
//
// Mesures :
//   chargement   somme des layout-shift qui ne suivent pas un clic, page chargée
//                (somme simple, sans les fenêtres de session du CLS des Web Vitals :
//                elle est donc au moins égale au CLS) ; un bloc déplacé de plus de
//                8 px, ou un champ de recherche ou une liste de filtres de moins de
//                80 px de large (écrasé), est aussi un défaut
//   navigation   sauts pendant un passage d'une page à l'autre par le menu, par
//                les rayons du catalogue, ou vers une fiche ou un devis, clic
//                compris (le navigateur ne les compte pas dans le CLS parce qu'ils
//                suivent un clic, mais on les voit)
//   commandes    page descendue, chaque liste, menu et volet :
//                - menu ou liste (panneau posé sur la page) : ouvert en bas d'écran,
//                  il ne doit ni allonger la page, ni sortir de l'écran, ni être
//                  écrasé ; refermé, rien ne doit avoir bougé ;
//                - liste à cases (filtres du catalogue), page descendue jusqu'à
//                  la liste : une case cochée garde la page où elle est et ne
//                  déplace aucun filtre voisin ;
//                - menu des prix : un autre choix ne déplace rien ;
//                - liste déroulante native : ouverte, refermée, puis une autre valeur
//                  choisie et remise : rien ne bouge ;
//                - volet dépliant (« Client et conditions »…) : il s'ouvre dans la
//                  page et la pousse, c'est son rôle ; il est mesuré et affiché (·),
//                  mais ne compte pas comme un défaut.
//   sans-js      une liste ouverte avant le chargement du script reste visible
//   menu-reduit  menu réduit aux icônes (témoin) : rien ne bouge au chargement
//   marge        premier élément visible de chaque page à 28 px au moins du haut
//                (320, 390, 820, 1100, 1440)
//   clavier      Entrée dans les recherches (page descendue), Échap dans la
//                recherche d'une liste, Échap avec le tiroir du menu ouvert
//   photo        fiche : photo d'attente et grande photo dans le même cadre, et la
//                photo qui voyage depuis la carte est ce cadre (géométrie seule :
//                l'allure du fondu se regarde, ralenti, à l'œil)
// Une page qui ne répond pas en 2xx est un défaut ; sans fiche ni devis dans
// la démo, ou avec trop peu de mesures, le script s'arrête (code 2).
// Code de sortie 1 s'il reste un défaut.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--"))
      acc.push([
        a.slice(2),
        all[i + 1]?.startsWith("--") ? "1" : (all[i + 1] ?? "1"),
      ]);
    return acc;
  }, []),
);
const base = args.base ?? "http://localhost:3001";
// --langue nl-BE ou en-GB : langue du navigateur (français par défaut).
const locale = args.langue ?? "fr-BE";
const out = args.sortie ?? "/tmp/cls";
mkdirSync(out, { recursive: true });
// 320 : petit téléphone ; 1100 et 1180 : tablette en paysage, catalogue à
// côté du devis, juste sous le passage à la barre latérale (1181 px).
// 375 et 414 : les téléphones courants, de part et d'autre de 390.
const WIDTHS = (args.largeurs ?? "320,375,414,820,1100,1180,1440").split(",").map(Number);
const SEUIL = 0.01;
// Au chargement, un bloc qui se déplace de plus de 8 px est un défaut même si
// le score reste sous le seuil (un petit bloc qui descend de 44 px pèse peu).
const SEUIL_PX = 8;
// Commandes distinctes mesurées par page (les doublons, comme les « Organiser »
// de chaque ligne du devis, ne comptent qu'une fois).
const MAX_COMMANDES = 16;

// Pages de l'architecte. /app/commandes et /app/suivi sont réservées à
// Mikado Deco (403 pour un architecte) : hors mesure.
const PAGES = [
  "/app",
  "/app/devis",
  "/app/catalogue",
  "/app/catalogue/:fiche",
  "/app/selection",
  "/app/quotes/:devis",
  "/app/quotes/:ouvert",
  "/app/quotes/:devis/moodboard",
  "/app/quotes/:devis/carnet",
  "/app/carnets",
  "/app/marques",
  "/app/echantillons",
  "/app/pratique",
  "/app/compte",
  "/app/compte?onglet=parrainage",
  "/app/cabinet",
];
// Panneaux posés sur la page (useMenus, app.tsx) : tout le reste des <details>
// est un volet dépliant, qui s'ouvre dans la page.
const MENU =
  "details.action-menu, details.brand-picker, details.organiser-menu";
const COMMANDES =
  "select, details > summary, [role=combobox], .catalogue-instock-toggle input";

// « Ajouter des produits » dans les trois langues.
const AJOUTER = /Ajouter des produits|Add products|Producten toevoegen/;

// Observateur posé avant tout script de la page.
const INIT = () => {
  window.__shifts = [];
  const name = (n) => {
    if (!n || !n.tagName) return "?";
    const c =
      typeof n.className === "string" && n.className.trim()
        ? "." + n.className.trim().split(/\s+/).slice(0, 2).join(".")
        : "";
    return n.tagName.toLowerCase() + c;
  };
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      window.__shifts.push({
        t: e.startTime,
        value: e.value,
        input: e.hadRecentInput,
        sources: (e.sources || []).slice(0, 3).map((s) => ({
          node: name(s.node),
          dy: Math.round(s.currentRect.y - s.previousRect.y),
          dh: Math.round(s.currentRect.height - s.previousRect.height),
        })),
      });
    }
  }).observe({ type: "layout-shift", buffered: true });
};

const take = (page) =>
  page.evaluate(() => window.__shifts.splice(0)).catch(() => []);
const sum = (s, withInput = false) =>
  s.filter((x) => withInput || !x.input).reduce((a, x) => a + x.value, 0);
const top = (s) => {
  const by = new Map();
  for (const x of s)
    for (const src of x.sources) {
      const k = `${src.node} dy=${src.dy} dh=${src.dh}`;
      by.set(k, (by.get(k) ?? 0) + x.value);
    }
  return [...by]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => `${k} (${v.toFixed(3)})`);
};
const moved = (s, withInput = false) =>
  Math.max(
    0,
    ...s
      .filter((x) => withInput || !x.input)
      .flatMap((x) => x.sources.map((src) => Math.abs(src.dy))),
  );
const settle = async (page, ms = 900) => {
  await page
    .waitForLoadState("networkidle", { timeout: 8000 })
    .catch(() => null);
  await page.waitForTimeout(ms);
};
const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));
const docHeight = (page) =>
  page.evaluate(() => document.documentElement.scrollHeight);

const browser = await chromium.launch();
let fiche = args.fiche;
let devis = args.devis;
{
  const p = await browser.newPage();
  await p
    .goto(base + "/app/catalogue", { waitUntil: "networkidle" })
    .catch(() => null);
  fiche ??= (
    await p
      .locator('a[href^="/app/catalogue/"]')
      .first()
      .getAttribute("href")
      .catch(() => null)
  )?.match(/(\d+)/)?.[1];
  await p
    .goto(base + "/app/devis", { waitUntil: "networkidle" })
    .catch(() => null);
  devis ??= (
    await p
      .locator('a[href^="/app/quotes/"]')
      .first()
      .getAttribute("href")
      .catch(() => null)
  )?.match(/(\d+)/)?.[1];
  // Un devis qui s'ouvre avec le catalogue à côté (devis vide, par
  // exemple) : ses filtres se chargent avec la page.
  if (!args.ouvert) {
    const liens = await p
      .locator('a[href^="/app/quotes/"]')
      .evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")))])
      .catch(() => []);
    await p.setViewportSize({ width: 1180, height: 820 });
    for (const href of liens.slice(0, 12)) {
      const id = href?.match(/^\/app\/quotes\/(\d+)$/)?.[1];
      if (!id) continue;
      await p.goto(base + href, { waitUntil: "networkidle" }).catch(() => null);
      if (await p.locator(".catalogue-pane .catalogue-filters").isVisible().catch(() => false)) {
        args.ouvert = id;
        break;
      }
    }
  }
  await p.close();
}
const ouvert = args.ouvert;
// Sans fiche ni devis, la moitié des mesures manquerait sans le dire.
if (!args.pages && (!fiche || !devis)) {
  console.error(
    `Démo incomplète : ${!fiche ? "aucune fiche au catalogue" : ""} ${!devis ? "aucun devis" : ""}`.trim(),
  );
  process.exit(2);
}
const fill = (p) =>
  p
    .replace(":fiche", fiche ?? "")
    .replace(":devis", devis ?? "")
    .replace(":ouvert", ouvert ?? "");
const only = args.pages ? args.pages.split(",") : null;
const pages = PAGES.filter((p) => !only || only.includes(p)).filter(
  (p) =>
    !(p.includes(":fiche") && !fiche) &&
    !(p.includes(":devis") && !devis) &&
    !(p.includes(":ouvert") && !ouvert),
);

const rows = [];
const defects = (r) => {
  if (r.volet) return [];
  const d = [];
  if (r.cls > SEUIL) d.push(`saut ${r.cls.toFixed(4)}`);
  if ((r.moved ?? 0) > SEUIL_PX) d.push(`bloc déplacé de ${r.moved}px`);
  if (r.crushed) d.push(`écrasé : ${r.crushed}`);
  if (Math.abs(r.scroll ?? 0) > 2) d.push(`défilement ${r.scroll}px`);
  if ((r.grow ?? 0) > 2) d.push(`page allongée ${r.grow}px`);
  if (r.unusable) d.push(r.unusable);
  if (r.status && (r.status < 200 || r.status > 299)) d.push(`HTTP ${r.status}`);
  return d;
};
const note = (r) => {
  rows.push(r);
  const d = defects(r);
  const mark = r.volet ? "·" : d.length ? "✗" : "✓";
  const extra = [
    r.scroll ? `défilement=${r.scroll}px` : "",
    r.grow ? `page allongée=${r.grow}px` : "",
    r.unusable ?? "",
    r.volet ? "(volet dépliant, attendu)" : "",
  ]
    .filter(Boolean)
    .join(" ");
  console.log(
    `${mark} ${String(r.w).padStart(4)} ${r.kind.padEnd(10)} ${r.what.slice(0, 70).padEnd(70)} cls=${r.cls.toFixed(4)} ${extra}${r.top.length ? "  ← " + r.top.join(", ") : ""}`,
  );
};

// Place la commande à `at` (fraction de la hauteur d'écran).
const placeAt = (h, at) =>
  h.evaluate((e, at) => {
    const r = e.getBoundingClientRect();
    window.scrollBy(0, r.top - innerHeight * at);
  }, at);

async function measureMenu(page, h) {
  // Ouvert en bas d'écran : il ne doit pas allonger la page ni en sortir.
  await placeAt(h, 0.8);
  await page.waitForTimeout(250);
  await take(page);
  const y0 = await scrollY(page);
  const doc0 = await docHeight(page);
  await h.click({ timeout: 2000 });
  await page.waitForTimeout(450);
  const grow = (await docHeight(page)) - doc0;
  const pop = await h.evaluate((e) => {
    const p = e.parentElement.querySelector(":scope > :not(summary)");
    if (!p) return null;
    const r = p.getBoundingClientRect();
    const bar = document.querySelector(".pro-nav");
    const barBottom =
      bar &&
      /sticky|fixed/.test(getComputedStyle(bar).position) &&
      bar.offsetWidth >= innerWidth / 2
        ? bar.getBoundingClientRect().bottom
        : 0;
    return {
      top: r.top,
      bottom: r.bottom,
      height: r.height,
      need: Math.min(p.scrollHeight, 100),
      barBottom,
      vh: innerHeight,
    };
  });
  let unusable = "";
  if (pop) {
    if (pop.height + 1 < pop.need)
      unusable = `panneau écrasé (${Math.round(pop.height)}px)`;
    else if (pop.top < pop.barBottom - 1 || pop.bottom > pop.vh + 1)
      unusable = `panneau hors de l'écran (${Math.round(pop.top)}→${Math.round(pop.bottom)})`;
  }
  // Liste à cases (filtres) : une case cochée garde la page où elle est.
  const box = await h.evaluateHandle((e) =>
    // La dernière case : ses produits sont plus bas dans la liste, ils
    // remontent au premier rang (la première case garde souvent l'ordre).
    e.parentElement.matches(".brand-picker")
      ? [...e.parentElement.querySelectorAll("input[type=checkbox]")].at(-1) ?? null
      : null,
  );
  let scroll = 0;
  const el = box.asElement();
  // Les voisins de la liste (autres filtres, recherche, « Tout effacer ») :
  // ni déplacés, ni élargis, ni apparus, ni disparus. Le navigateur ne compte
  // pas un changement de largeur sur place ; on le relève ici.
  // Rangée des filtres, gardée à part : une liste remontée par React (clé
  // changée) n'empêche pas la comparaison. La liste elle-même est mise de côté
  // par sa place dans la rangée.
  const row = await h.evaluateHandle((e) => e.parentElement.parentElement);
  const self = await h.evaluate((e) =>
    [...e.parentElement.parentElement.children].indexOf(e.parentElement),
  );
  const boxes = () =>
    row.evaluate(
      (r, self) =>
        [...r.children]
          .filter((_, i) => i !== self)
          .map((c) => {
            const b = c.getBoundingClientRect();
            // Position dans la page, pas dans l'écran.
            return `${Math.round(b.x + scrollX)},${Math.round(b.y + scrollY)},${Math.round(b.width)}x${Math.round(b.height)}`;
          })
          .join(" "),
      self,
    );
  const price = await h.evaluate((e) =>
    e.parentElement.matches(".price-view-menu"),
  );
  if (el && (await el.isVisible())) {
    // Page descendue au plus loin : la liste juste sous la barre du haut,
    // le début des filtres caché dessous.
    await h.evaluate((e) => {
      const bar = document.querySelector(".pro-nav");
      const under =
        bar &&
        /sticky|fixed/.test(getComputedStyle(bar).position) &&
        bar.offsetWidth >= innerWidth / 2
          ? bar.getBoundingClientRect().bottom
          : 0;
      window.scrollBy(0, e.getBoundingClientRect().top - under - 8);
    });
    await page.waitForTimeout(250);
    // La liste avait été ouverte en bas d'écran, donc peut-être vers le haut :
    // refermée et rouverte à sa nouvelle place, comme le ferait quelqu'un qui
    // descend jusqu'à elle avant de l'ouvrir.
    await h.click({ timeout: 2000 }).catch(() => null);
    await page.waitForTimeout(350);
    await h.click({ timeout: 2000 }).catch(() => null);
    await page.waitForTimeout(450);
    await take(page);
    const y1 = await scrollY(page);
    const before = await boxes();
    await el.check({ timeout: 2000 }).catch(() => null);
    await settle(page, 600);
    scroll = (await scrollY(page)) - y1;
    // Liste redessinée (remontée) : on ne peut plus comparer, c'est un défaut.
    const after = await boxes().catch(() => "liste redessinée");
    if (after !== before) unusable ||= "filtres voisins déplacés";
  } else if (price) {
    // Menu des prix : un autre choix, puis retour au premier.
    const other = page.locator(
      ".price-view-menu[open] button[aria-pressed=false]",
    );
    const y1 = await scrollY(page);
    if (await other.count()) {
      await other.first().click();
      await settle(page, 600);
      scroll = (await scrollY(page)) - y1;
      await h.click({ timeout: 2000 }).catch(() => null);
      await page.waitForTimeout(300);
      await page
        .locator(".price-view-menu[open] button[aria-pressed=false]")
        .first()
        .click()
        .catch(() => null);
      await settle(page, 600);
    }
  } else {
    await h.click({ timeout: 2000 }).catch(() => page.keyboard.press("Escape"));
    await page.waitForTimeout(450);
    scroll = (await scrollY(page)) - y0;
  }
  return { grow, scroll, unusable };
}

async function measureSelect(page, h) {
  await placeAt(h, 0.5);
  await page.waitForTimeout(250);
  await take(page);
  const y0 = await scrollY(page);
  await h.click({ timeout: 2000 });
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const opts = await h.evaluate((e) =>
    [...e.options].filter((o) => !o.disabled).map((o) => o.value),
  );
  const cur = await h.evaluate((e) => e.value);
  const other = opts.find((v) => v !== cur);
  if (other !== undefined && (await h.isEnabled())) {
    await h.selectOption(other);
    await settle(page, 600);
    if (await h.evaluate((e) => e.isConnected).catch(() => false)) {
      await h.selectOption(cur).catch(() => null);
      await settle(page, 600);
    }
  }
  return { scroll: (await scrollY(page)) - y0 };
}

async function measureCheckbox(page, h) {
  // Case seule (« En stock ») : cochée puis décochée, la page reste en place.
  await placeAt(h, 0.5);
  await page.waitForTimeout(250);
  await take(page);
  const y0 = await scrollY(page);
  await h.check({ timeout: 2000 });
  await settle(page, 600);
  const scroll = (await scrollY(page)) - y0;
  await page
    .locator(".catalogue-instock-toggle input")
    .first()
    .uncheck({ timeout: 2000 })
    .catch(() => null);
  await settle(page, 600);
  return { scroll };
}

async function measureOther(page, h) {
  // Volet dépliant ou champ à suggestions : ouvert puis refermé.
  await placeAt(h, 0.5);
  await page.waitForTimeout(250);
  await take(page);
  const y0 = await scrollY(page);
  await h.click({ timeout: 2000 });
  await page.waitForTimeout(450);
  const open = await h
    .evaluate((e) => e.parentElement?.open ?? true)
    .catch(() => false);
  if (open)
    await h.click({ timeout: 2000 }).catch(() => page.keyboard.press("Escape"));
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(450);
  return { scroll: (await scrollY(page)) - y0 };
}

const visible = (h) =>
  h
    .evaluate((e) => {
      const r = e.getBoundingClientRect();
      return (
        r.width > 0 &&
        r.height > 0 &&
        !e.closest("[hidden], dialog:not([open])") &&
        // Dans un volet fermé : pas à l'écran (son propre <details> mis à part).
        !(
          e.tagName === "SUMMARY"
            ? e.parentElement?.parentElement
            : e.parentElement
        )?.closest("details:not([open])") &&
        getComputedStyle(e).visibility !== "hidden"
      );
    })
    .catch(() => false);

for (const w of WIDTHS) {
  const ctx = await browser.newContext({
    locale,
    viewport: { width: w, height: w < 700 ? 780 : w < 1100 ? 1000 : 900 },
    deviceScaleFactor: 1,
    hasTouch: w < 1024,
    isMobile: w < 1024,
  });
  await ctx.addInitScript(INIT);
  // Réponses de données lentes (700 ms, un réseau mobile ordinaire) : un
  // saut qui suit l'arrivée des résultats tombe hors des 500 ms qui suivent
  // le clic, et le navigateur le compte comme un vrai saut.
  await ctx.route(/\.data(\?|$)/, async (r) => {
    await new Promise((ok) => setTimeout(ok, 700));
    await r.continue().catch(() => null);
  });
  const page = await ctx.newPage();
  const open = async (raw) => {
    const res = await page
      .goto(base + fill(raw), { waitUntil: "load" })
      .catch(() => null);
    await settle(page);
    // Devis « ouvert » : sur tablette et téléphone, le catalogue est un volet
    // à ouvrir ; il l'est ici pour que ses listes soient mesurées.
    if (raw.includes(":ouvert")) {
      const dans = await page
        .evaluate(() => {
          const f = document.querySelector(".catalogue-pane .catalogue-filters");
          const r = f?.getBoundingClientRect();
          return !!r && r.left >= 0 && r.right <= innerWidth && r.width > 0;
        })
        .catch(() => false);
      // Bouton du catalogue à côté du devis, ou, sur téléphone et tablette
      // où il est caché, « Ajouter des produits » sous les lignes du devis.
      let bouton = page.locator("button.catalogue-toggle");
      if (!(await bouton.isVisible().catch(() => false)))
        bouton = page.locator(".section-toolbar button", { hasText: AJOUTER }).first();
      if (!dans && (await bouton.isVisible().catch(() => false))) {
        await bouton.click().catch(() => null);
        await page.waitForTimeout(600);
        await take(page);
      }
      const ouvertOk = await page
        .evaluate(() => {
          const f = document.querySelector(".catalogue-pane .catalogue-filters");
          const r = f?.getBoundingClientRect();
          return !!r && r.left >= 0 && r.right <= innerWidth && r.width > 0;
        })
        .catch(() => false);
      if (!ouvertOk)
        note({ w, kind: "chargement", what: `${raw} · volet du catalogue`, cls: 0, top: [], unusable: "volet du catalogue introuvable" });
    }
    return res?.status() ?? 0;
  };

  // 1. Chargement de chaque page.
  for (const raw of pages) {
    const status = await open(raw);
    await page.waitForTimeout(600);
    const s = await take(page);
    // Champs de filtre trop étroits pour être lus (mise en page stable mais
    // cassée : le score ne le voit pas).
    const crushed = await page
      .evaluate(() =>
        [
          ...document.querySelectorAll(
            ".catalogue-filters input[type=search], .catalogue-filters .brand-picker > summary",
          ),
        ]
          .filter((e) => e.offsetParent && e.getBoundingClientRect().width < 80)
          .map((e) => `${e.closest("details")?.className || e.tagName} ${Math.round(e.getBoundingClientRect().width)}px`)
          .concat(
            // Texte d'aide de la recherche plus large que le champ : coupé.
            [...document.querySelectorAll("input[type=search]")]
              .filter((e) => e.offsetParent && !e.value && e.placeholder)
              .filter((e) => {
                const cs = getComputedStyle(e);
                const ctx = document.createElement("canvas").getContext("2d");
                ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
                const room = e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
                return ctx.measureText(e.placeholder).width > room + 1;
              })
              .map((e) => `texte d'aide coupé « ${e.placeholder} » (${Math.round(e.clientWidth)}px)`),
            // Ligne « En stock » (place gardée même invisible) : abrégée.
            [...document.querySelectorAll(".catalogue-stock-note")]
              .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1)
              .map((e) => `ligne « En stock » coupée (${e.scrollWidth}px pour ${e.clientWidth}px)`),
          )
          .join(", "),
      )
      .catch(() => "");
    note({
      w,
      kind: "chargement",
      what: raw,
      status,
      crushed,
      moved: moved(s),
      cls: sum(s),
      top: top(s.filter((x) => !x.input)),
    });
  }

  // 2. Navigation par le menu, sans recharger.
  await open("/app");
  await take(page);
  const targets = [
    "/app/devis",
    "/app/catalogue",
    "/app/marques",
    "/app/carnets",
    "/app/selection",
    "/app",
    "/app/compte",
    "/app/devis",
    "/app",
  ];
  for (const to of targets) {
    const toggle = page.locator(".pro-nav-toggle");
    if (await toggle.isVisible().catch(() => false)) {
      await toggle.click();
      await page.waitForTimeout(450);
      await take(page);
    }
    const from = new URL(page.url()).pathname;
    const link = page.locator(`a[href="${to}"]:visible`).first();
    if (!(await link.count())) continue;
    await link.click().catch(() => null);
    await page.waitForURL((u) => u.pathname === to).catch(() => null);
    await settle(page);
    const s = await take(page);
    note({
      w,
      kind: "navigation",
      what: `${from} → ${to}`,
      cls: sum(s, true),
      top: top(s),
    });
  }
  // Rayons du catalogue (onglets sous le titre) : le titre change de
  // longueur, rien d'autre ne doit bouger.
  // Le haut du contenu (premier bloc visible après les filtres : produits,
  // ou message « rien ici ») doit être à la même hauteur dans tous les
  // rayons, même vide : la démo n'a pas de pièces détachées, la grille seule
  // ne suffit pas à le voir.
  const debut = () =>
    page
      .evaluate(() => {
        const f = document.querySelector(".catalogue > .catalogue-filters");
        for (let e = f?.nextElementSibling; e; e = e.nextElementSibling) {
          const r = e.getBoundingClientRect();
          if (!r.height || getComputedStyle(e).visibility === "hidden") continue;
          return Math.round(r.top + scrollY);
        }
        return null;
      })
      .catch(() => null);
  await open("/app/catalogue");
  await take(page);
  const debuts = [["/app/catalogue", await debut()]];
  for (const to of [
    "/app/catalogue?univers=luminaires",
    "/app/catalogue?rayon=pieces",
    "/app/catalogue?univers=mobilier",
    "/app/catalogue",
  ]) {
    const tab = page.locator(`.catalogue-shelves a[href="${to}"]`).first();
    if (!(await tab.count())) continue;
    const from = new URL(page.url());
    const href = await tab.getAttribute("href");
    await tab.click().catch(() => null);
    await page
      .waitForURL((u) => u.pathname + u.search === href)
      .catch(() => null);
    await settle(page);
    const s = await take(page);
    debuts.push([href, await debut()]);
    note({
      w,
      kind: "navigation",
      what: `${from.pathname + from.search} → ${href}`,
      cls: sum(s, true),
      top: top(s),
    });
  }
  {
    const ys = debuts.filter(([, y]) => y != null).map(([, y]) => y);
    const ecart = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
    note({
      w,
      kind: "navigation",
      what: `rayons : contenu à ${debuts.map(([h, y]) => `${h.replace("/app/catalogue", "") || "tout"} ${y ?? "?"}`).join(", ")}`,
      cls: 0,
      top: [],
      unusable:
        debuts.length < 3 || ys.length < debuts.length
          ? "rayons introuvables"
          : ecart > 2
            ? `le contenu commence ${ecart}px plus bas dans un rayon`
            : "",
    });
  }
  // Ouvrir une fiche depuis le catalogue, un devis depuis la liste : clic
  // sur la carte ou la ligne, sans recharger.
  for (const [list, sel] of [
    ["/app/catalogue", 'a[href^="/app/catalogue/"]:visible'],
    ["/app/devis", 'a[href^="/app/quotes/"]:visible'],
  ]) {
    await open(list);
    await take(page);
    const link = page.locator(sel).first();
    const href = await link.getAttribute("href").catch(() => null);
    if (!href) {
      note({ w, kind: "navigation", what: `${list} → ?`, cls: 0, top: [], unusable: "aucun lien" });
      continue;
    }
    await link.click().catch(() => null);
    await page
      .waitForURL((u) => u.pathname === new URL(href, base).pathname)
      .catch(() => null);
    await settle(page, 1500);
    const s = await take(page);
    note({
      w,
      kind: "navigation",
      what: `${list} → ${new URL(href, base).pathname}`,
      cls: sum(s, true),
      top: top(s),
    });
  }

  // 3. Listes, menus et volets, page descendue. Les commandes sont relues
  // à chaque tour : une case cochée ou une valeur choisie redessine la page.
  for (const raw of pages) {
    await open(raw);
    let measured = 0;
    const seen = new Set();
    for (let i = 0; measured < MAX_COMMANDES; i++) {
      const here = new URL(page.url());
      if (here.pathname + here.search !== fill(raw)) await open(raw);
      const h = (await page.$$(COMMANDES))[i];
      if (!h) break;
      if (!(await visible(h))) continue;
      const label = await h.evaluate((e) =>
        (
          e.getAttribute("aria-label") ||
          e.innerText ||
          e.getAttribute("name") ||
          e.className ||
          e.tagName
        )
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 40),
      );
      const tag = await h.evaluate((e) =>
        e.matches("input[type=checkbox]") ? "case" : e.tagName.toLowerCase(),
      );
      const menu = await h.evaluate(
        (e, sel) => !!e.parentElement?.matches(sel),
        MENU,
      );
      const volet = tag === "summary" && !menu;
      if (seen.has(tag + label)) continue;
      seen.add(tag + label);
      let r;
      try {
        r =
          tag === "select"
            ? await measureSelect(page, h)
            : tag === "case"
              ? await measureCheckbox(page, h)
            : menu
              ? await measureMenu(page, h)
              : await measureOther(page, h);
      } catch {
        await page.keyboard.press("Escape").catch(() => null);
        continue;
      }
      const s = await take(page);
      note({
        w,
        kind: "commande",
        what: `${raw} · ${tag} « ${label} »`,
        cls: sum(s, true),
        moved: volet ? 0 : moved(s, true),
        volet,
        ...r,
        top: top(s),
      });
      measured++;
    }
  }
  await ctx.close();
}
// 4. Sans script (ou avant qu'il soit chargé) : une liste ouverte se voit.
{
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page
    .goto(base + "/app/catalogue", { waitUntil: "load" })
    .catch(() => null);
  const s = page.locator(".brand-picker > summary").first();
  if (await s.count()) {
    await s.click();
    const shown = await page.evaluate(() => {
      const p = document.querySelector(".brand-picker[open] > :not(summary)");
      return !!p && getComputedStyle(p).visibility === "visible";
    });
    note({
      w: 1440,
      kind: "sans-js",
      what: "/app/catalogue · liste ouverte avant le script",
      cls: 0,
      unusable: shown ? "" : "liste ouverte invisible",
      top: [],
    });
  }
  await ctx.close();
}
// 5. Menu réduit aux icônes (témoin) : la page arrive à la bonne largeur.
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await ctx.addCookies([{ name: "mikado-menu", value: "icones", url: base }]);
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  for (const raw of ["/app", "/app/catalogue"]) {
    await page.goto(base + raw, { waitUntil: "load" }).catch(() => null);
    await settle(page, 1200);
    const s = await take(page);
    // Le témoin doit avoir pris : sinon la mesure ne dit rien.
    const reduit = await page
      .locator(".pro-nav.is-collapsed")
      .count()
      .catch(() => 0);
    note({
      w: 1440,
      kind: "menu-reduit",
      what: raw,
      cls: sum(s),
      top: top(s),
      unusable: reduit ? "" : "menu pas réduit (témoin ignoré)",
    });
  }
  await ctx.close();
}
// 6. Marge du haut (Cyril : « au-dessus de mes pages, y a pas de padding ») :
// le titre de chaque page, et celui du catalogue à côté du devis, a au moins
// 28 px d'air sous la barre du haut (téléphone, tablette) ou sous le bord du
// panneau blanc (ordinateur).
for (const w of [320, 390, 820, 1100, 1440]) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: 900 },
    isMobile: w < 1024,
    hasTouch: w < 1024,
  });
  const page = await ctx.newPage();
  for (const raw of pages) {
    await page.goto(base + fill(raw), { waitUntil: "load" }).catch(() => null);
    await settle(page, 300);
    const air = await page
      .evaluate(() => {
        const bar = document.querySelector(".pro-nav");
        const sticky =
          bar &&
          /sticky|fixed/.test(getComputedStyle(bar).position) &&
          bar.offsetWidth >= innerWidth / 2;
        const out = [];
        // Premier élément visible de chaque cadre (la page, et le catalogue
        // à côté du devis) : texte, image ou champ, quel qu'il soit.
        const premier = (cadre, sauf) => {
          let best = null;
          const walk = document.createTreeWalker(cadre, NodeFilter.SHOW_ELEMENT);
          for (let e = walk.nextNode(); e; e = walk.nextNode()) {
            if (sauf && e.closest(sauf)) continue;
            const cs = getComputedStyle(e);
            if (cs.visibility === "hidden" || cs.display === "none") continue;
            const own =
              /^(IMG|INPUT|BUTTON|SELECT|TEXTAREA|VIDEO|CANVAS|svg)$/.test(e.tagName) ||
              [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
            if (!own) continue;
            const r = e.getBoundingClientRect();
            if (!r.width || !r.height || e.closest("[hidden], .visually-hidden, .sr-only")) continue;
            if (!best || r.top < best[1].top) best = [e, r];
          }
          return best;
        };
        const cadres = [
          [document.querySelector("main"), ".catalogue-pane"],
          ...[...document.querySelectorAll(".catalogue-pane")]
            .filter((p) => p.getBoundingClientRect().width)
            .map((p) => [p, null]),
        ];
        for (const [cadre, sauf] of cadres) {
          if (!cadre) continue;
          const found = premier(cadre, sauf);
          if (!found) continue;
          const [h, r] = found;
          const mbe = h.closest(".mbe");
          const haut = sticky
            ? Math.max(bar.getBoundingClientRect().bottom, cadre.getBoundingClientRect().top)
            : cadre.getBoundingClientRect().top;
          const pad = mbe
            ? parseFloat(getComputedStyle(h.closest(".mbe-top") ?? mbe).paddingTop)
            : Math.round(r.top - haut);
          out.push([(h.textContent || h.getAttribute("aria-label") || h.tagName).trim().slice(0, 30), pad, !!mbe]);
        }
        return out;
      })
      .catch(() => []);
    for (const [titre, pad, mbe] of air) {
      // Mood board : barre d'outils pleine largeur ; on demande seulement
      // que son texte ne touche pas le bord (8 px).
      const min = mbe ? 8 : 28;
      note({
        w,
        kind: "marge",
        what: `${raw} · « ${titre} » à ${pad}px du haut`,
        cls: 0,
        top: [],
        unusable: pad < min ? `titre à ${pad}px du haut (moins de ${min})` : "",
      });
    }
  }
  await ctx.close();
}
// 7. Fiche produit : la photo d'attente (celle de la carte, en fond du
// bouton) et la grande occupent le même cadre, donc à l'arrivée de la grande
// le produit ne change ni de place ni de taille. Et l'élément qui voyage
// depuis la carte (transition de vue) est le bouton, qui porte ce cadre.
// Contrôle géométrique : les photos de la démo arrivent tout de suite.
if (fiche) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await ctx.newPage();
  await page
    .goto(base + fill("/app/catalogue/:fiche"), { waitUntil: "domcontentloaded" })
    .catch(() => null);
  await page.waitForTimeout(400);
  const cadre = () =>
    page.evaluate(() => {
      const b = document.querySelector("button.product-photo-open");
      const i = b?.querySelector("img");
      if (!b || !i) return null;
      const cs = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      const pad = (k) => parseFloat(cs[k]);
      // Cadre de la photo d'attente : la boîte de contenu du bouton, si le
      // fond y est posé ; sinon tout le bouton.
      const dedans = cs.backgroundOrigin === "content-box";
      const attente = {
        x: Math.round(r.left + (dedans ? pad("paddingLeft") : 0)),
        y: Math.round(r.top + (dedans ? pad("paddingTop") : 0)),
        w: Math.round(r.width - (dedans ? pad("paddingLeft") + pad("paddingRight") : 0)),
      };
      const ir = i.getBoundingClientRect();
      const ics = getComputedStyle(i);
      const grande = {
        x: Math.round(ir.left + parseFloat(ics.paddingLeft)),
        y: Math.round(ir.top + parseFloat(ics.paddingTop)),
        w: Math.round(ir.width - parseFloat(ics.paddingLeft) - parseFloat(ics.paddingRight)),
      };
      return { attente, grande, nom: cs.viewTransitionName };
    });
  const c = await cadre();
  const ecart = c
    ? Math.max(
        Math.abs(c.attente.x - c.grande.x),
        Math.abs(c.attente.y - c.grande.y),
        Math.abs(c.attente.w - c.grande.w),
      )
    : null;
  note({
    w: 1440,
    kind: "photo",
    what: "/app/catalogue/:fiche · photo d'attente et grande photo",
    cls: 0,
    top: [],
    unusable:
      ecart === null
        ? "pas de photo sur la fiche"
        : ecart > 2
          ? `cadres différents de ${ecart}px`
          : c.nom !== "fiche-photo"
            ? "la photo qui voyage n'est pas le bouton"
            : "",
  });
  await ctx.close();
}
// 8. Clavier, téléphone (375) et ordinateur (1440) :
// - Entrée dans la recherche du catalogue et de la liste des devis (la touche
//   « Rechercher » du téléphone), page descendue : la page reste où elle est ;
// - Échap dans la recherche d'une liste : la liste se ferme et sa recherche
//   est vidée (rouverte, elle montre tout) ;
// - liste ouverte puis tiroir du menu : un seul Échap ferme le tiroir.
for (const w of [375, 1440]) {
  const ctx = await browser.newContext({
    locale,
    viewport: { width: w, height: w < 700 ? 780 : 900 },
    isMobile: w < 1024,
    hasTouch: w < 1024,
  });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  for (const [raw, champ] of [
    ["/app/catalogue", ".catalogue > .catalogue-filters input[type=search]"],
    ["/app/devis", ".list-toolbar input[type=search]"],
  ]) {
    await page.goto(base + raw, { waitUntil: "load" }).catch(() => null);
    await settle(page);
    const input = page.locator(champ).first();
    if (!(await input.count())) {
      note({ w, kind: "commande", what: `${raw} · Entrée dans la recherche`, cls: 0, top: [], unusable: "recherche introuvable" });
      continue;
    }
    // Page descendue jusqu'à la recherche, juste sous la barre du haut.
    await page.evaluate((sel) => {
      const e = document.querySelector(sel);
      const bar = document.querySelector(".pro-nav");
      // Barre collée en haut (téléphone, tablette), pas la colonne de gauche.
      const h =
        bar && /sticky|fixed/.test(getComputedStyle(bar).position) && bar.offsetWidth >= innerWidth / 2
          ? bar.getBoundingClientRect().height
          : 0;
      window.scrollTo(0, Math.max(0, e.getBoundingClientRect().top + scrollY - h - 12));
    }, champ);
    await page.waitForTimeout(300);
    const avant = await scrollY(page);
    await take(page);
    await input.focus();
    await page.keyboard.type("a", { delay: 30 });
    await page.keyboard.press("Enter");
    await settle(page, 1200);
    const s = await take(page);
    note({
      w,
      kind: "commande",
      what: `${raw} · Entrée dans la recherche (page à ${avant}px)`,
      cls: sum(s, true),
      moved: moved(s, true),
      scroll: (await scrollY(page)) - avant,
      top: top(s),
    });
  }
  // Échap dans la recherche d'une liste.
  await page.goto(base + "/app/catalogue", { waitUntil: "load" }).catch(() => null);
  await settle(page);
  const liste = page.locator(".catalogue > .catalogue-filters details.brand-picker:not(.is-disabled):has(input.picker-search)").first();
  const recherche = liste.locator("input.picker-search");
  await liste.locator("summary").click().catch(() => null);
  await page.waitForTimeout(300);
  if (await recherche.isVisible().catch(() => false)) {
    await recherche.fill("zzz");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    const fermee = !(await liste.evaluate((d) => d.open).catch(() => true));
    await liste.locator("summary").click().catch(() => null);
    await page.waitForTimeout(300);
    const reste = await recherche.inputValue().catch(() => "?");
    note({
      w,
      kind: "commande",
      what: "/app/catalogue · Échap dans la recherche d'une liste",
      cls: 0,
      top: [],
      unusable: !fermee ? "Échap ne ferme pas la liste" : reste ? `recherche de la liste gardée (« ${reste} »)` : "",
    });
    await page.keyboard.press("Escape");
  } else {
    note({ w, kind: "commande", what: "/app/catalogue · Échap dans la recherche d'une liste", cls: 0, top: [], unusable: "liste à recherche introuvable" });
  }
  // Liste ouverte, puis tiroir du menu (téléphone) : un seul Échap le ferme.
  const tiroir = page.locator("button.pro-nav-toggle");
  if (await tiroir.isVisible().catch(() => false)) {
    await liste.locator("summary").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    await tiroir.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    const encore = (await tiroir.getAttribute("aria-expanded").catch(() => "?")) === "true";
    note({
      w,
      kind: "commande",
      what: "tiroir du menu ouvert par-dessus une liste · un Échap",
      cls: 0,
      top: [],
      unusable: encore ? "le tiroir reste ouvert après Échap" : "",
    });
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/cls.json`, JSON.stringify(rows, null, 2));
const bad = rows.filter((r) => defects(r).length);
const total = (k) =>
  rows.filter((r) => r.kind === k && !r.volet).reduce((a, r) => a + r.cls, 0);
console.log(
  `\n${rows.length} mesures, ${bad.length} défauts, ${rows.filter((r) => r.volet).length} volets dépliants mis à part (sauts ${rows
    .filter((r) => r.volet)
    .reduce((a, r) => a + r.cls, 0)
    .toFixed(
      3,
    )}, attendus). Somme chargement ${total("chargement").toFixed(3)}, navigation ${total("navigation").toFixed(3)}, commandes ${total("commande").toFixed(3)}.`,
);
// Une démo vide ou un serveur à moitié parti donnerait « 0 défaut » sur
// presque rien.
const MIN_MESURES = args.pages ? 1 : 40 * WIDTHS.length;
if (rows.length < MIN_MESURES) {
  console.error(`Trop peu de mesures : ${rows.length} (au moins ${MIN_MESURES}).`);
  process.exit(2);
}
process.exit(bad.length ? 1 : 0);
