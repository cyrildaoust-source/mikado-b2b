// Mesure des sauts de mise en page côté architecte, page par page et
// interaction par interaction.
//
//   node scripts/mesure-cls.mjs [--base http://localhost:3001] [--largeurs 320,375,414,820,1100,1180,1440]
//                               [--sortie /tmp/cls] [--pages /app,/app/quotes/:devis]
//                               [--langue nl-BE] [--pagination http://localhost:3002]
//
// Le serveur tourne en démo architecte (voir scripts/controle-visuel-complet.sh).
// --pages prend les chemins tels qu'ils sont écrits dans PAGES, gabarits compris
// (/app/catalogue/:fiche, /app/quotes/:devis, /app/quotes/:ouvert : un devis
// dont on ouvre le catalogue).
//
// Mesures :
//   chargement   somme des layout-shift qui ne suivent pas un clic, page chargée
//                (somme simple, sans les fenêtres de session du CLS des Web Vitals :
//                elle est donc au moins égale au CLS) ; un bloc déplacé de plus de
//                8 px, ou un champ de recherche ou une liste de filtres de moins de
//                80 px de large (écrasé), est aussi un défaut
//                Sur la fiche, retarder aussi les polices jusqu'au premier affichage
//                et vérifier la place du prix même sous le bord de l'écran.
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
//                - volet dépliant (« Détails »…) : il s'ouvre dans la
//                  page et la pousse, c'est son rôle ; il est mesuré et affiché (·),
//                  mais ne compte pas comme un défaut.
//   sans-js      une liste ouverte avant le chargement du script reste visible
//   menu-reduit  ancienne préférence des icônes, pleine largeur sans saut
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
import { filtrerPieces } from "./filtre-pieces.mjs";
import { basculerPieces, ouvrirGalerie } from "./interface/pieces.mjs";
import { chromium } from "playwright";
import { mesurePhoto, mesurePhotoPaysage } from "./mesure-photo.mjs";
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
// Commandes distinctes mesurées par page.
const MAX_COMMANDES = 16;

// Pages de l'architecte. /app/commandes et /app/suivi sont réservées à
// Mikado Deco (403 pour un architecte) : hors mesure.
const PAGES = [
  "/app",
  "/app/devis",
  "/app/catalogue",
  "/app/catalogue/:fiche",
  ...(process.env.ARCHITECT_SAMPLES === "true" ? ["/app/echantillons?onglet=selection"] : []),
  "/app/inspirations",
  "/app/quotes/:devis",
  "/app/quotes/:ouvert",
  "/app/quotes/:devis/moodboard",
  "/app/quotes/:devis/carnet",
  "/app/carnets",
  "/app/marques",
  ...(process.env.ARCHITECT_SAMPLES === "true" ? ["/app/echantillons"] : []),
  "/app/pratique",
  "/app/compte",
  "/app/demandes",
  "/app/parrainage",
  "/app/cabinet",
];
// Panneaux posés sur la page (useMenus, app.tsx) : tout le reste des <details>
// est un volet dépliant, qui s'ouvre dans la page.
const MENU = "details.action-menu, details.brand-picker, .price-view-menu, .dock-pick-quote";
const PRICE_TRIGGER = ".price-view-menu button[aria-haspopup=menu]";
const QUOTE_TRIGGER = ".dock-pick-quote button[aria-haspopup=menu]";
const NAV_SHEET = '[data-slot="sheet-content"][data-navigation]';
const COMMANDES =
  `select, details > summary:not(.pro-nav-toggle), [role=combobox], .catalogue-instock-toggle [role=checkbox], ${PRICE_TRIGGER}, ${QUOTE_TRIGGER}`;

async function openMenu(page, selector, tap = false) {
  await page.locator('[role="menu"][data-state="closed"]').first().waitFor({ state: "detached" });
  const trigger = page.locator(selector);
  if (tap) await trigger.tap();
  else await trigger.click();
  const id = await page.locator(`${selector}[aria-expanded=true][aria-controls]`).getAttribute("aria-controls");
  const panel = page.locator(`[role="menu"][id="${id}"]`);
  await panel.waitFor();
  return panel;
}

async function priceLabel(option) {
  return option.evaluate((el) => {
    const copy = el.cloneNode(true);
    copy.querySelector("small")?.remove();
    return copy.textContent.trim();
  });
}

async function choosePrice(option) {
  const label = await priceLabel(option);
  await option.click();
  return label;
}

async function waitForPrice(page, label) {
  await page.waitForFunction(({ trigger, label }) => {
    const button = document.querySelector(trigger);
    return button?.getAttribute("aria-expanded") === "false" &&
      button.querySelector(".price-view-current > span:not([aria-hidden])")?.textContent.trim() === label;
  }, { trigger: PRICE_TRIGGER, label }, { timeout: 8000 });
}

// « Ajouter des produits » dans les trois langues.
const AJOUTER = /Ajouter des produits|Add products|Producten toevoegen/;
const addProducts = (page) => page.getByRole("button", { name: AJOUTER }).first();

async function openCataloguePane(page) {
  await addProducts(page).click();
  const panel = page.locator(".catalogue-pane.open");
  await panel.waitFor();
  await panel.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
}

async function openFilters(page) {
  const toggle = page.locator(".filter-disclosure");
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await page.locator("#catalogue-options").waitFor();
}

const forProject = (path, project) =>
  project && /^\/app\/(catalogue|marques|echantillons)(?:\?|$)/.test(path)
    ? path + (path.includes("?") ? "&" : "?") + "devis=" + project
    : path;
const activeProject = (page) => page.locator(".dock-open[href]").evaluateAll(
  (links) => links[0]?.pathname.split("/").at(-1),
);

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
        sources: (e.sources || []).map((s) => ({
          node: name(s.node),
          // Un rectangle vide à l'apparition ou à la disparition est à (0, 0)
          // par convention. Aucun déplacement mesurable, le score reste entier.
          dx: s.currentRect.width && s.currentRect.height && s.previousRect.width && s.previousRect.height
            ? Math.round(s.currentRect.x - s.previousRect.x)
            : 0,
          dy: s.currentRect.width && s.currentRect.height && s.previousRect.width && s.previousRect.height
            ? Math.round(s.currentRect.y - s.previousRect.y)
            : 0,
          dh: Math.round(s.currentRect.height - s.previousRect.height),
        })),
      });
    }
  }).observe({ type: "layout-shift", buffered: true });
};

// Une lecture impossible ne doit jamais valider un écran immobile.
const take = (page) => page.evaluate(() => {
  if (!PerformanceObserver.supportedEntryTypes.includes("layout-shift") || !Array.isArray(window.__shifts))
    throw new Error("Mesure des déplacements indisponible");
  return window.__shifts.splice(0);
});
const sum = (s, withInput = false) =>
  s.filter((x) => withInput || !x.input).reduce((a, x) => a + x.value, 0);
const top = (s) => {
  const by = new Map();
  for (const x of s)
    for (const src of x.sources) {
      const k = `${src.node} dx=${src.dx} dy=${src.dy} dh=${src.dh}`;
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
      .flatMap((x) => x.sources.map((src) => Math.max(Math.abs(src.dx), Math.abs(src.dy)))),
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
  // Seul un brouillon modifiable donne accès au catalogue.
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
      if (await addProducts(p).isVisible()) {
        args.ouvert = id;
        break;
      }
    }
  }
  await p.close();
}
const ouvert = args.ouvert;
const fill = (p) =>
  p
    .replace(":fiche", fiche ?? "")
    .replace(":devis", devis ?? "")
    .replace(":ouvert", ouvert ?? "");
const pages = args.pages ? args.pages.split(",") : PAGES;
for (const raw of pages) {
  if (!PAGES.includes(raw) || (raw.includes(":fiche") && !fiche) ||
      (raw.includes(":devis") && !devis) || (raw.includes(":ouvert") && !ouvert)) {
    console.error(`Page inconnue ou absente de la démo : ${raw}`);
    await browser.close();
    process.exit(2);
  }
}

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
  if (r.status !== undefined && (r.status < 200 || r.status > 299))
    d.push(r.status ? `HTTP ${r.status}` : "page sans réponse");
  return d;
};
const note = (r) => {
  rows.push(r);
  const d = defects(r);
  const mark = r.volet ? "·" : d.length ? "✗" : "✓";
  const extra = r.volet ? "(volet dépliant, attendu)" : d.join(", ");
  console.log(
    `${mark} ${String(r.w).padStart(4)} ${r.kind.padEnd(10)} ${r.what.slice(0, 70).padEnd(70)} cls=${r.cls == null ? "non mesuré" : r.cls.toFixed(4)} ${extra}${r.top.length ? "  ← " + r.top.join(", ") : ""}`,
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
    const popup = e.matches('[aria-haspopup="menu"]') && e.getAttribute("aria-controls");
    const p = popup ? document.getElementById(popup) : e.parentElement.querySelector(":scope > :not(summary)");
    const open = e.matches('[aria-haspopup="menu"]') ? e.getAttribute("aria-expanded") === "true" : e.parentElement.open;
    if (!open || !p || !p.offsetHeight || getComputedStyle(p).visibility !== "visible")
      return null;
    const r = p.getBoundingClientRect();
    const bar = document.querySelector(".architect-nav");
    const barBottom =
      bar &&
      /sticky|fixed/.test(getComputedStyle(bar).position) &&
      bar.offsetWidth >= innerWidth / 2
        ? bar.getBoundingClientRect().bottom
        : 0;
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      vw: innerWidth,
      height: r.height,
      need: Math.min(p.scrollHeight, 100),
      barBottom,
      vh: innerHeight,
    };
  });
  if (!pop) throw new Error("panneau absent ou invisible après ouverture");
  let unusable = "";
  if (pop.height + 1 < pop.need)
    unusable = `panneau écrasé (${Math.round(pop.height)}px)`;
  else if (pop.top < pop.barBottom - 1 || pop.bottom > pop.vh + 1)
    unusable = `panneau hors de l'écran (${Math.round(pop.top)}→${Math.round(pop.bottom)})`;
  else if (pop.left < -1 || pop.right > pop.vw + 1)
    unusable = "panneau hors de l'écran en largeur";
  // Liste à cases (filtres) : une case cochée garde la page où elle est.
  const box = await h.evaluateHandle((e) =>
    // La dernière case : ses produits sont plus bas dans la liste, ils
    // remontent au premier rang (la première case garde souvent l'ordre).
    e.parentElement.matches(".brand-picker")
      ? [...e.parentElement.querySelectorAll("[role=checkbox]")].at(-1) ?? null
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
  if (el) {
    // Reproduire la fermeture en bas d'écran, après défilement dans la liste.
    // scrollIntoView recentre aussi le document. La molette doit faire
    // défiler la liste seule, y compris au-delà de sa dernière option.
    const panel = await h.evaluateHandle((e) => e.parentElement.querySelector(".brand-picker-list"));
    const distance = await panel.evaluate((p) => p.scrollHeight - p.clientHeight);
    if (distance > 0) {
      await page.mouse.move((pop.left + pop.right) / 2, pop.bottom - 20);
      await page.mouse.wheel(0, distance + 100);
      await page.waitForFunction((p) => p.scrollTop + p.clientHeight >= p.scrollHeight - 2, panel, { timeout: 2500 });
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    if (await h.evaluate((e) => e.parentElement.open))
      throw new Error("liste toujours ouverte après Échap");
    if (Math.abs((await scrollY(page)) - y0) > 2)
      unusable ||= "défilement de la page après fermeture de la liste";
    if (distance > 0) {
      await page.keyboard.press("Enter");
      await panel.asElement().waitForElementState("visible", { timeout: 2000 });
      const restored = await panel.evaluate((p) => p.scrollTop);
      if (Math.abs(restored - distance) > 2)
        unusable ||= `position perdue dans la liste à la réouverture (${distance} → ${restored}px)`;
      if (await h.evaluate((e) => e === document.activeElement && !!e.parentElement.querySelector(".picker-search"))) {
        await page.keyboard.press("Tab");
        if (Math.abs(await panel.evaluate((p) => p.scrollTop) - restored) > 2)
          unusable ||= "la liste défile quand la recherche fixe reçoit le focus";
      }
      await page.keyboard.press("Escape");
    }
    // Page descendue au plus loin : la liste juste sous la barre du haut,
    // le début des filtres caché dessous.
    await h.evaluate((e) => {
      const bar = document.querySelector(".architect-nav");
      const under =
        bar &&
        /sticky|fixed/.test(getComputedStyle(bar).position) &&
        bar.offsetWidth >= innerWidth / 2
          ? bar.getBoundingClientRect().bottom
          : 0;
      window.scrollBy(0, e.getBoundingClientRect().top - under - 8);
    });
    await page.waitForTimeout(250);
    await h.click({ timeout: 2000 });
    await page.waitForTimeout(450);
    const y1 = await scrollY(page);
    const before = await boxes();
    // Une transformation CSS ou un aller-retour entre deux captures peut
    // échapper à PerformanceObserver. Suivre les commandes visibles elles-mêmes.
    const watch = await row.evaluateHandle((r, self) => {
      // « Tout effacer » passe d'un bouton désactivé à un lien au même
      // endroit. Suivre la case de la rangée à chaque image, car le nœud
      // remplacé renverrait un faux rectangle vide à l'origine de la page.
      const voisins = () => [...r.children].filter((el, i) => i !== self && el.getClientRects().length)
        .map((el) => (el.querySelector("summary") ?? el).getBoundingClientRect());
      const positions = voisins();
      let peak = 0, frame;
      let changed = false;
      const sample = () => {
        const current = voisins();
        if (current.length !== positions.length) changed = true;
        else for (const [i, rect] of positions.entries()) {
          const b = current[i];
          peak = Math.max(peak, Math.abs(b.x - rect.x), Math.abs(b.y - rect.y),
            Math.abs(b.width - rect.width), Math.abs(b.height - rect.height));
        }
        frame = requestAnimationFrame(sample);
      };
      sample();
      return () => { cancelAnimationFrame(frame); return { peak: Math.round(peak), changed }; };
    }, self);
    const checked = !(await el.isChecked());
    await el.setChecked(checked, { timeout: 2000 });
    const target = await el.boundingBox();
    if (new URL(page.url()).pathname === "/app/catalogue") {
      const field = await el.evaluate((e) => e.closest("label").querySelector("input[name]").name);
      const value = await el.getAttribute("value");
      await page.waitForURL((u) => u.searchParams.getAll(field).includes(value) === checked, { timeout: 5000 });
    }
    await settle(page, 600);
    const reachable = target && await el.evaluate((input, box) => {
      const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return input.closest("label")?.contains(at);
    }, target);
    if (!reachable) unusable ||= "case déplacée ou masquée après sélection";
    if (!(await h.evaluate((e) => e.isConnected && e.parentElement.open)))
      unusable ||= "liste refermée après sélection";
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    scroll = (await scrollY(page)) - y1;
    // Liste redessinée (remontée) : on ne peut plus comparer, c'est un défaut.
    const { peak, changed } = await watch.evaluate((stop) => stop());
    await watch.dispose();
    if (changed) unusable ||= "un filtre voisin apparaît ou disparaît pendant la sélection";
    if (peak > 2) unusable ||= `filtres voisins déplacés de ${peak}px pendant la sélection`;
    const after = await boxes().catch(() => "liste redessinée");
    if (after !== before) unusable ||= "filtres voisins déplacés";
  } else if (price) {
    // Menu des prix : un autre choix, puis retour au premier.
    const buttons = page.getByRole("menuitemradio");
    const initial = await buttons.evaluateAll((bs) =>
      bs.findIndex((b) => b.getAttribute("aria-checked") === "true"),
    );
    if (initial < 0 || (await buttons.count()) < 2)
      throw new Error("choix de prix absent");
    const y1 = await scrollY(page);
    const other = buttons.nth(initial ? 0 : 1);
    const choose = async (option) => {
      await waitForPrice(page, await choosePrice(option));
      await settle(page, 300);
    };
    await choose(other);
    scroll = (await scrollY(page)) - y1;
    await h.click({ timeout: 2000 });
    await page.waitForTimeout(300);
    if ((await other.getAttribute("aria-checked", { timeout: 2000 })) !== "true")
      unusable ||= "le prix choisi n'est pas appliqué";
    await choose(buttons.nth(initial));
  } else {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(450);
    scroll = (await scrollY(page)) - y0;
  }
  if (await h.evaluate((e) => e.parentElement?.open || e.getAttribute("aria-expanded") === "true"))
    unusable ||= "menu toujours ouvert après fermeture";
  return { grow, scroll, unusable };
}

async function measureSelect(page, h) {
  const status = (await h.getAttribute("name")) === "status";
  await placeAt(h, status ? 0.14 : 0.5);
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
  const other = status ? "archived" : opts.find((v) => v !== cur);
  // La langue change tout le document. On vérifie l'ouverture et la fermeture.
  if (other !== undefined && (await h.getAttribute("name")) !== "lang") {
    await h.selectOption(other);
    if (status) await page.waitForURL((u) => u.searchParams.get("status") === other, { timeout: 5000 });
    await settle(page, 600);
    const scroll = (await scrollY(page)) - y0;
    if (await h.evaluate((e) => e.isConnected).catch(() => false)) {
      await h.selectOption(cur);
      if (status) await page.waitForURL((u) => u.searchParams.get("status") === cur, { timeout: 5000 });
      await settle(page, 600);
    }
    if (Math.abs(scroll) > 2) return { scroll };
  }
  return { scroll: (await scrollY(page)) - y0 };
}

async function measureCheckbox(page, h) {
  // Case seule (« En stock ») : cochée puis décochée, la page reste en place.
  await placeAt(h, 0.5);
  await page.waitForTimeout(250);
  await take(page);
  const y0 = await scrollY(page);
  // La note de stock prend la place du padding au-dessus des photos.
  const photo = page.locator(".catalogue-grid .catalogue-photo").first();
  const top = async () => {
    const box = await photo.boundingBox({ timeout: 3000 });
    if (!box) throw new Error("première photo introuvable");
    return box.y;
  };
  const before = await top();
  await h.check({ timeout: 2000 });
  await page.waitForURL((u) => u.searchParams.get("stock") === "1", { timeout: 5000 });
  await settle(page, 600);
  const after = await top();
  const scroll = (await scrollY(page)) - y0;
  await page
    .locator(".catalogue-instock-toggle [role=checkbox]")
    .first()
    .uncheck({ timeout: 2000 });
  await page.waitForURL((u) => !u.searchParams.has("stock"), { timeout: 5000 });
  await settle(page, 600);
  return { scroll, unusable: Math.abs(after - before) > 2 ? "grille déplacée après le filtre de stock" : "" };
}

// Radix rend le bouton inerte tant que la liste est ouverte. Retenter
// le clic sur ce bouton ferait défiler la page dans Playwright.
async function measureListbox(page, h, y0) {
  const id = await h.getAttribute("aria-controls");
  const list = page.locator(`[role=listbox][id="${id}"]`);
  const legalForm = await h.evaluate((e) => e.matches(".cabinet-form [data-field=legalForm]"));
  const value = () => h.evaluate((e) => new FormData(e.form).get(e.dataset.field));
  const initial = legalForm ? await value() : null;
  const label = await h.innerText();
  let scroll = 0;
  const checkScroll = async () => {
    scroll = Math.max(scroll, Math.abs((await scrollY(page)) - y0));
  };
  const close = async () => {
    await list.waitFor({ state: "hidden", timeout: 2000 });
    await settle(page, legalForm ? 300 : 450);
    if (!(await h.evaluate((e) => e.getAttribute("aria-expanded") === "false" && e === document.activeElement)))
      throw new Error("la liste ne rend pas le focus à son bouton");
    await checkScroll();
  };
  await list.waitFor({ timeout: 2000 });
  await checkScroll();
  await page.keyboard.press("Escape");
  await close();
  if (!legalForm) return { scroll };
  if (!initial || (await value()) !== initial) throw new Error("forme juridique modifiée par Échap");
  for (const restore of [false, true]) {
    await h.click({ timeout: 2000 });
    await list.waitFor({ timeout: 2000 });
    await checkScroll();
    const option = restore
      ? list.getByRole("option", { name: label, exact: true })
      : list.locator('[role="option"][data-state="unchecked"]:not([aria-disabled=true])').first();
    const chosen = await option.innerText({ timeout: 2000 });
    await option.click({ timeout: 2000 });
    await close();
    const current = await value();
    if (!current || (current === initial) !== restore || (await h.innerText()) !== chosen)
      throw new Error("forme juridique choisie non appliquée");
  }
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
  // Radix laisse parfois « listbox » implicite sur le bouton combobox.
  if (await h.evaluate((e) => e.matches("button[role=combobox]:is([aria-haspopup=listbox], [data-slot=select-trigger])")))
    return measureListbox(page, h, y0);
  if (await h.evaluate((e) => e.parentElement?.open ?? true).catch(() => false)) {
    await h.click({ timeout: 2000 }).catch(() => page.keyboard.press("Escape"));
  } else await page.keyboard.press("Escape");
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
        // Le select masqué de Radix sert uniquement à l’envoi du formulaire.
        !e.matches(":disabled, [aria-disabled=true], select[aria-hidden=true]") &&
        !e.closest("[hidden], [inert], dialog:not([open])") &&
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

async function measureWidth(w) {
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
    if (!res?.ok() || new URL(page.url()).pathname !== fill(raw).split("?")[0])
      return res?.ok() ? 0 : (res?.status() ?? 0);
    // Ouvrir le catalogue du devis pour mesurer ses propres listes.
    if (raw.includes(":ouvert")) {
      if (await addProducts(page).isVisible()) {
        await openCataloguePane(page);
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
        note({ w, kind: "chargement", what: `${raw} · volet du catalogue`, cls: null, top: [], unusable: "volet du catalogue introuvable" });
    }
    return res.status();
  };

  // 1. Chargement de chaque page.
  // Une feuille livrée après le premier rendu peut déplacer toute la page.
  const styles = /\.css(?:\?|$)/;
  await page.route(styles, async (route) => {
    await new Promise((ok) => setTimeout(ok, 200));
    await route.continue();
  });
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
      // Aucun geste ici. Chromium mobile classe parfois la mise à la taille
      // de l'écran comme une interaction et masque les sauts du premier rendu.
      moved: moved(s, true),
      cls: sum(s, true),
      sansEntree: sum(s),
      top: top(s),
    });
  }

  await page.unroute(styles);

  // 2. Navigation par le menu, sans recharger.
  await open("/app");
  await take(page);
  const targets = [
    "/app/devis",
    "/app/catalogue",
    "/app/inspirations",
    "/app/marques",
    ...(process.env.ARCHITECT_SAMPLES === "true" ? ["/app/echantillons"] : []),
    "/app/carnets",
    "/app/demandes",
    "/app/parrainage",
    "/app",
    "/app/compte",
    "/app",
    "/app/devis",
    "/app",
  ];
  const navigate = async (link, to) => {
    try {
      await link.click({ timeout: 4000 });
      await page.waitForURL((u) => u.pathname + u.search === to, { timeout: 8000 });
      if (await page.locator("main.error-page").count()) return "page d'erreur";
      return "";
    } catch (error) {
      return `navigation vers ${to} impossible : ${error.message.split("\n")[0]}`;
    }
  };
  // Le lien suivant reprend uniquement un éventuel projet explicite.
  let project;
  let initialY;
  for (const path of targets) {
    const from = new URL(page.url()).pathname;
    const to = forProject(path, project);
    const mobile = await page.locator(".pro-nav-toggle").isVisible();
    const profile = path === "/app/compte";
    const secondary = ["/app/carnets", "/app/parrainage"].includes(path);
    let nav = ".architect-nav";
    let unusable = "";
    if (from === "/app/compte") {
      nav = ".account-return";
      if (await page.locator(".architect-nav, .catalogue-dock").count()) unusable = "navigation du projet dans le compte";
    } else if (profile) {
      await page.locator(".architect-nav .account-link").click();
      nav = '[role="menu"]';
    } else if (mobile) {
      await page.locator("button.pro-nav-toggle").click();
      nav = NAV_SHEET;
      await page.locator(nav).waitFor();
      await page.waitForTimeout(450);
      const subpages = page.locator(`${nav} .pro-nav-links > a[href^="/app/catalogue"] + .nav-sub a:visible`);
      const withSamples = process.env.ARCHITECT_SAMPLES === "true";
      const paths = await subpages.evaluateAll((links) => links.map(({ pathname }) => pathname));
      const expected = ["/app/marques", ...(withSamples ? ["/app/echantillons"] : [])];
      if (paths.join() !== expected.join() || await page.locator(`${nav} a[href^="/app/selection"]`).count()) {
        unusable = "sous-pages du Catalogue incorrectes dans le tiroir : " + paths.join(", ");
      }
    } else if (secondary) {
      await page.locator(".architect-pages .action-menu > summary").click();
      nav = ".architect-pages .action-menu[open]";
      await page.locator(`${nav} > .menu-placed`).waitFor();
      await page.waitForTimeout(250);
    }
    if (!profile && (mobile || secondary)) {
      const referral = page.locator(`${nav} a[href="/app/parrainage"]:visible`);
      const y = (await referral.boundingBox({ timeout: 3000 }))?.y;
      initialY ??= y;
      if (y === undefined || Math.abs(y - initialY) > 2) unusable ||= "Parrainage déplacé dans le menu";
    }
    await take(page);
    const link = page.locator(`${nav} a[href="${to}"]:visible`).first();
    const error = await navigate(link, to);
    await settle(page);
    unusable ||= error;
    if (path === "/app/catalogue") project = await activeProject(page);
    const s = await take(page);
    note({
      w,
      kind: "navigation",
      what: `${from} → ${to}`,
      unusable,
      cls: sum(s, true),
      moved: moved(s, true),
      top: top(s),
    });
  }
  // Rayons du catalogue (onglets sous le titre) : le titre change de
  // longueur, rien d'autre ne doit bouger.
  // Le haut du contenu (premier bloc visible après les filtres : produits,
  // ou message « rien ici ») doit être à la même hauteur dans tous les
  // rayons, même vides.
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
  const selected = await activeProject(page);
  if (await page.locator('.catalogue-shelves a[href*="rayon=pieces"]').count())
    throw new Error("onglet Pièces détachées visible pour un architecte");
  for (const path of [
    "/app/catalogue?univers=luminaires",
    "/app/catalogue?univers=objets",
    "/app/catalogue?univers=mobilier",
    "/app/catalogue",
  ]) {
    const to = forProject(path, selected);
    const tab = page.locator(`.catalogue-shelves a[href="${to}"]`).first();
    const from = new URL(page.url());
    const unusable = await navigate(tab, to);
    await settle(page);
    const s = await take(page);
    debuts.push([to, await debut()]);
    note({
      w,
      kind: "navigation",
      what: `${from.pathname + from.search} → ${to}`,
      unusable,
      cls: sum(s, true),
      moved: moved(s, true),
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
      cls: null,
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
  const header = () => page.locator(".architect-logo .mk-logo-mark, .pro-nav-toggle").evaluateAll((items) =>
    items.flatMap((item) => {
      const { x, y, width, height } = item.getBoundingClientRect();
      return [x, y, width, height];
    }),
  );
  for (const [list, sel] of [
    ["/app/catalogue", 'a[href^="/app/catalogue/"]:visible'],
    ["/app/devis", 'a[href^="/app/quotes/"]:visible'],
  ]) {
    await open(list);
    await take(page);
    const link = page.locator(sel).first();
    const href = await link.getAttribute("href").catch(() => null);
    if (!href) {
      note({ w, kind: "navigation", what: `${list} → ?`, cls: null, top: [], unusable: "aucun lien" });
      continue;
    }
    const target = new URL(href, base);
    const before = await header();
    let unusable = await navigate(link, target.pathname + target.search);
    await settle(page, 1500);
    const after = await header();
    if (!before.length || before.length !== after.length || before.some((v, i) => Math.abs(after[i] - v) > 1))
      unusable ||= "logo ou bouton du menu déplacé";
    const s = await take(page);
    note({
      w,
      kind: "navigation",
      what: `${list} → ${target.pathname}`,
      unusable,
      cls: sum(s, true),
      moved: moved(s, true),
      top: top(s),
    });
  }

  // 3. Listes, menus et volets, page descendue. Les commandes sont relues
  // à chaque tour : une case cochée ou une valeur choisie redessine la page.
  for (const raw of pages) {
    await open(raw);
    let measured = 0;
    const seen = new Set();
    const scope = raw.includes(":ouvert") ? page.locator(".catalogue-pane") : page;
    const controls = scope.locator(COMMANDES);
    for (let i = 0; measured < MAX_COMMANDES; i++) {
      const here = new URL(page.url());
      if (here.pathname + here.search !== fill(raw)) await open(raw);
      if (raw === "/app/catalogue") await openFilters(page);
      const h = (await controls.elementHandles())[i];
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
        e.matches("[role=checkbox]") ? "case" : e.tagName.toLowerCase(),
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
              // Les options du catalogue se chargent au premier appui. Suivre
              // la commande à sa place dans la page, même si son nœud change.
              ? await measureMenu(page, tag === "button" ? controls.nth(i) : h)
              : await measureOther(page, h);
      } catch (error) {
        await page.keyboard.press("Escape").catch(() => null);
        r = { unusable: error.message.split("\n")[0] };
      }
      const s = await take(page);
      note({
        w,
        kind: "commande",
        what: `${raw} · ${tag} « ${label} »`,
        cls: sum(s, true),
        moved: volet ? 0 : moved(s, true),
        volet: volet && !r.unusable,
        ...r,
        top: top(s),
      });
      measured++;
    }
  }
  await ctx.close();
}
// Contextes isolés, deux largeurs à la fois pour tenir le délai de la CI.
for (let i = 0; i < WIDTHS.length; i += 2)
  await Promise.all(WIDTHS.slice(i, i + 2).map(measureWidth));

// À froid, un titre plus long ou un prix sur deux lignes déplace les options.
// Retenir les polices jusqu'à ce que le prix soit affiché en police de secours.
async function measureLateFonts(w) {
  const page = await browser.newPage({
    locale, viewport: { width: w, height: 800 }, isMobile: w === 390, hasTouch: w === 390,
  });
  let release;
  const delay = new Promise((resolve) => { release = resolve; });
  let pending = 0;
  const row = { w, kind: "chargement", what: "fiche · polices retardées", cls: null, top: [] };
  try {
    await page.addInitScript(INIT);
    await page.route(/\.woff2(?:\?|$)/, async (route) => {
      pending++;
      await delay;
      await route.continue().catch(() => null);
    });
    await page.goto(base + fill("/app/catalogue/:fiche"), { waitUntil: "domcontentloaded" });
    const price = page.locator(".product-price-row");
    await price.waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    if (!pending) throw new Error("aucune police retardée");
    const before = await price.boundingBox();
    release();
    await page.evaluate(() => document.fonts.ready);
    await settle(page, 200);
    const after = await price.boundingBox();
    if (!before || !after) throw new Error("prix introuvable");
    const shifts = await take(page);
    row.cls = sum(shifts);
    row.top = top(shifts);
    row.moved = Math.max(moved(shifts), Math.abs(after.y - before.y), Math.abs(after.height - before.height));
  } catch (error) {
    row.unusable = error.message.split("\n")[0];
  } finally {
    release();
    await page.close();
  }
  note(row);
}

if (fiche && pages.includes("/app/catalogue/:fiche")) {
  for (const w of [390, 414, 1024]) await measureLateFonts(w);
}

// 4. Sans script (ou avant qu'il soit chargé) : une liste ouverte se voit.
{
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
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
      cls: null,
      unusable: shown ? "" : "liste ouverte invisible",
      top: [],
    });
  } else note({ w: 1440, kind: "sans-js", what: "/app/catalogue", cls: null, top: [], unusable: "liste introuvable" });
  await ctx.close();
}
// 5. Les comptes ayant réduit leur ancien menu gardent tout le plan de travail.
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    if (!document.cookie.includes("mikado-menu=")) localStorage.setItem("mikado-menu", "icones");
  });
  await page.goto(base + "/app/catalogue", { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.cookie.includes("mikado-menu="), null, { timeout: 5000 }).catch(() => null);
  const first = await take(page);
  note({
    w: 1440, kind: "menu-reduit", what: "migration du réglage des icônes au premier affichage",
    cls: sum(first, true), moved: moved(first, true), top: top(first),
    unusable: (await ctx.cookies()).some((c) => c.name === "mikado-menu" && c.value === "icones")
      ? "" : "préférence des icônes perdue",
  });
  for (const raw of ["/app", "/app/catalogue"]) {
    await page.goto(base + raw, { waitUntil: "load" }).catch(() => null);
    await settle(page, 1200);
    const s = await take(page);
    const pleineLargeur = await page.evaluate(() => {
      const nav = document.querySelector(".architect-nav");
      // Le navigateur réserve déjà la gouttière de défilement du document.
      const client = document.body.clientWidth;
      const main = document.querySelector(".pro-app[data-espace-pro]");
      return nav?.offsetWidth === client && main?.offsetWidth === client &&
        parseFloat(getComputedStyle(main).paddingLeft) === 0 &&
        !document.querySelector(".pro-nav, .nav-collapse") &&
        !!nav.querySelector(".architect-pages > a")?.offsetWidth;
    });
    note({
      w: 1440,
      kind: "menu-reduit",
      what: raw,
      cls: sum(s),
      top: top(s),
      unusable: pleineLargeur ? "" : "le menu réduit réserve encore une colonne",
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
    if (raw === "/app/quotes/:ouvert") await openCataloguePane(page);
    const air = await page
      .evaluate(() => {
        const bar = document.querySelector(".architect-nav");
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
        cls: null,
        top: [],
        unusable: pad < min ? `titre à ${pad}px du haut (moins de ${min})` : "",
      });
    }
  }
  await ctx.close();
}
// 7. Carte puis fiche, avant et après le chargement de la grande photo.
for (const w of WIDTHS) {
  let unusable = "";
  try {
    await mesurePhoto(browser, base, w);
    await mesurePhoto(browser, base, w, true);
  } catch (error) {
    unusable = error.message.split("\n")[0];
  }
  note({ w, kind: "photo", what: "carte → fiche → agrandissement · photo retardée puis échec réseau", cls: null, top: [], unusable });
}
if (pages.includes("/app/catalogue/:fiche")) {
  for (const [w, h] of [[568, 320], [844, 390], [844, 482]])
    await parcours(w, h, "/app/catalogue/:fiche", `photo en paysage ${w} × ${h} · agrandir puis revoir la photo entière`, mesurePhotoPaysage);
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
      note({ w, kind: "commande", what: `${raw} · Entrée dans la recherche`, cls: null, top: [], unusable: "recherche introuvable" });
      continue;
    }
    // Page descendue jusqu'à la recherche, juste sous la barre du haut.
    await page.evaluate((sel) => {
      const e = document.querySelector(sel);
      const bar = document.querySelector(".architect-nav");
      // Barre collée en haut (téléphone, tablette), pas la colonne de gauche.
      const h =
        bar && /sticky|fixed/.test(getComputedStyle(bar).position) && bar.offsetWidth >= innerWidth / 2
          ? bar.getBoundingClientRect().height
          : 0;
      window.scrollTo(0, Math.max(0, e.getBoundingClientRect().top + scrollY - h - 16));
    }, champ);
    await page.waitForTimeout(300);
    await input.click();
    const avant = await scrollY(page);
    if (w === 375) {
      await page.setViewportSize({ width: w, height: 425 });
      await page.waitForTimeout(300);
    }
    await take(page);
    await page.keyboard.type("zzzzzz", { delay: 30 });
    await page.keyboard.press("Enter");
    await page.waitForURL((u) => u.searchParams.get("q") === "zzzzzz", { timeout: 5000 });
    await settle(page, 300);
    // Le dock suit naturellement le bas de la fenêtre lors de la fermeture
    // du clavier. Contrôler les blocs pendant la recherche et la position
    // de lecture avant et après le changement de hauteur.
    const s = await take(page);
    const duringSearch = (await scrollY(page)) - avant;
    await input.blur();
    if (w === 375) await page.setViewportSize({ width: w, height: 780 });
    await page.waitForTimeout(300);
    note({
      w,
      kind: "commande",
      what: `${raw} · Entrée dans la recherche (page à ${avant}px)`,
      cls: sum(s, true),
      moved: moved(s, true),
      scroll: Math.abs(duringSearch) > 2 ? duringSearch : (await scrollY(page)) - avant,
      top: top(s),
    });
  }
  // Descendre avant la réception des résultats, puis changer le devis
  // cible. Les deux réponses peuvent raccourcir la page.
  await page.goto(base + "/app/catalogue", { waitUntil: "networkidle" });
  await page.route(/\.data(\?|$)/, async (route) => {
    await new Promise((ok) => setTimeout(ok, 800));
    await route.continue().catch(() => null);
  });
  await openFilters(page);
  const brand = page.locator('.brand-picker').first();
  await brand.locator("summary").click();
  const flos = brand.locator('[role=checkbox][value="Flos" i]');
  const check = (await flos.count()) ? flos : brand.locator("[role=checkbox]").last();
  await check.check();
  await page.evaluate(() => window.scrollTo(0, 200));
  await page.keyboard.press("Escape");
  const during = await scrollY(page);
  await page.waitForURL((u) => u.searchParams.has("marque"), { timeout: 6000 });
  await settle(page, 250);
  const filtered = await scrollY(page);
  const quotes = await openMenu(page, QUOTE_TRIGGER);
  await quotes.getByRole("menuitemradio", { checked: false }).first().click();
  await page.waitForURL((u) => u.searchParams.has("devis"), { timeout: 6000 });
  await settle(page, 250);
  await page.unrouteAll({ behavior: "wait" });
  note({
    w, kind: "commande", what: "/app/catalogue · Marques puis Devis pendant une réponse lente",
    cls: null, top: [],
    scroll: Math.max(...[during, filtered, await scrollY(page)].map((y) => Math.abs(y - 200))),
  });
  // Échap dans la recherche d'une liste.
  await page.goto(base + "/app/catalogue", { waitUntil: "load" }).catch(() => null);
  await settle(page);
  await openFilters(page);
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
      cls: null,
      top: [],
      unusable: !fermee ? "Échap ne ferme pas la liste" : reste ? `recherche de la liste gardée (« ${reste} »)` : "",
    });
    await page.keyboard.press("Escape");
  } else {
    note({ w, kind: "commande", what: "/app/catalogue · Échap dans la recherche d'une liste", cls: null, top: [], unusable: "liste à recherche introuvable" });
  }
  // Liste ouverte, puis tiroir du menu (téléphone) : un seul Échap le ferme.
  const tiroir = page.locator("button.pro-nav-toggle");
  if (w === 375) {
    await liste.locator("summary").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    const listeOuverte = await liste.evaluate((d) => d.open);
    await tiroir.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    const ouvert = await page.locator(NAV_SHEET).isVisible() && await tiroir.getAttribute("aria-expanded") === "true";
    await page.keyboard.press("Escape");
    // Le volet reste monté pendant l'animation de sortie, puis rend le focus.
    const ferme = await page.waitForFunction(
      (sheet) => !document.querySelector(sheet) && document.activeElement?.matches('button.pro-nav-toggle[aria-expanded="false"]'),
      NAV_SHEET,
      { timeout: 2000 },
    ).catch(() => false);
    note({
      w,
      kind: "commande",
      what: "tiroir du menu ouvert par-dessus une liste · un Échap",
      cls: null,
      top: [],
      unusable: !listeOuverte || !ouvert ? "liste ou tiroir non ouvert" : !ferme ? "Échap ne ferme pas le tiroir avec retour du focus au menu" : "",
    });
  }
  await ctx.close();
}
// 9. Changements de devis et de hauteur d'écran.
async function checkCard(page, card, href) {
  // Pendant la transition, elementFromPoint renvoie la racine du document.
  await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
  const visible = await card.evaluate((a) => {
    const rect = a.getBoundingClientRect();
    return a.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  });
  if (!visible || await card.getAttribute("href") !== href)
    throw new Error("carte inaccessible au retour de fiche");
}
async function parcours(w, height, raw, what, run, origin = base, language = locale) {
  const page = await browser.newPage({
    locale: language, viewport: { width: w, height }, isMobile: w < 1024, hasTouch: w < 1024,
  });
  const row = { w, kind: "commande", what, cls: null, top: [] };
  try {
    await page.addInitScript(INIT);
    await page.goto(origin + fill(raw), { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    page.setDefaultTimeout(8000);
    await run(page, row);
  } catch (error) {
    row.unusable = error.message.split("\n")[0];
  } finally {
    await page.close();
  }
  note(row);
}
// Après « Tout effacer », le même geste doit à nouveau filtrer les produits.
// Le champ rempli ou la case cochée ne suffisent pas à le vérifier.
for (const [pane, label, count] of [
  [false, "Wave", 3], [false, "En stock", 6], [false, "Canapés", 5], [true, "Wave", 3],
]) {
  if (pane && !ouvert) continue;
  const path = pane ? "/app/quotes/:ouvert" : "/app/catalogue";
  const name = pane ? "devis" : "catalogue";
  await parcours(1360, 768, path, `${name} · reprendre « ${label} » après Tout effacer`, async (page, row) => {
    if (pane) await openCataloguePane(page);
    else await openFilters(page);
    await take(page);
    const cards = pane ? ".catalogue-pane .catalogue-item" : ".catalogue-card";
    const search = page.locator(".catalogue-filters input[name=q]");
    const reset = page.locator(pane ? ".pane-reset" : "a.catalogue-reset:visible").first();
    for (let i = 0; i < 2; i++) {
      await page.locator(cards).nth(count).waitFor({ state: "attached" });
      if (await search.inputValue() || await page.locator(".catalogue-filters :is(input:checked, [role=checkbox][aria-checked=true])").count())
        throw new Error("un filtre reste actif après Tout effacer");
      if (label === "En stock") await page.locator(".catalogue-instock-toggle").click();
      else if (label === "Canapés") {
        await page.locator(".brand-picker:has(input[name=famille]) summary").click();
        await page.locator('.brand-picker:has(input[name=famille]) [role=checkbox][value="Canapés"]').check();
        await page.keyboard.press("Escape");
      } else await search.fill(label);
      await page.waitForFunction(
        ([selector, n]) => document.querySelectorAll(selector).length === n, [cards, count],
      );
      if (!i) await reset.click();
    }
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    const shifts = await take(page);
    row.cls = sum(shifts, true);
    row.moved = moved(shifts, true);
    row.top = top(shifts);
  });
}
await parcours(1280, 850, "/app/catalogue?q=Wave&stock=1&marque=HKliving&devis=aucun", "catalogue · coller une recherche dès le clic sur Tout effacer", async (page) => {
  // Rejouer les deux gestes sans laisser un rendu se glisser entre eux.
  await page.locator("a.catalogue-reset:visible").first().evaluate((reset) => {
    const field = document.querySelector(".catalogue-filters input[name=q]");
    reset.click();
    field.focus();
    field.select();
    document.execCommand("insertText", false, "Serax");
  });
  await page.waitForURL((url) => url.searchParams.get("q") === "Serax");
  await page.locator(".catalogue-card").nth(1).waitFor();
  const params = new URL(page.url()).searchParams;
  if (params.has("stock") || params.has("marque") || params.get("devis") !== "aucun" ||
      await page.locator(".catalogue-filters input[name=q]").inputValue() !== "Serax")
    throw new Error("la saisie immédiate a repris les filtres effacés ou le mauvais devis");
});
if (ouvert) for (const action of ["rechercher", "changer de devis", "changer de tarif"]) {
  const start = "/app/catalogue?q=Wave&stock=1&marque=HKliving&devis=:ouvert";
  await parcours(1280, 850, start, `catalogue · tout effacer puis ${action}`, async (page) => {
    let release;
    const gate = new Promise((ok) => { release = ok; });
    const reset = (url) => url.pathname.endsWith("catalogue.data") && !url.searchParams.has("q");
    await page.route(reset, async (route) => {
      await gate;
      await route.continue().catch(() => null);
    });
    const search = page.locator(".catalogue-filters input[name=q]");
    let price;
    try {
      await Promise.all([
        page.waitForRequest((r) => reset(new URL(r.url()))),
        page.locator("a.catalogue-reset:visible").first().click(),
      ]);
      if (action === "rechercher") {
        await search.fill("Serax");
      } else if (action === "changer de devis") {
        const quotes = await openMenu(page, QUOTE_TRIGGER);
        await quotes.getByRole("menuitem").click();
      } else {
        const prices = await openMenu(page, PRICE_TRIGGER);
        price = await choosePrice(prices.getByRole("menuitemradio").last());
      }
      await page.waitForTimeout(450);
    } finally {
      release();
    }
    const q = action === "rechercher" ? "Serax" : "";
    const devis = action === "changer de devis" ? "aucun" : String(ouvert);
    await page.waitForURL((url) => url.searchParams.get("devis") === devis && (url.searchParams.get("q") || "") === q);
    if (action === "changer de tarif")
      await waitForPrice(page, price);
    // L’adresse peut déjà avoir changé pendant que l’ancienne carte Wave
    // est encore visible. Attendre les nouveaux résultats et leurs filtres.
    await page.locator(".catalogue-filters :is(input:checked, [role=checkbox][aria-checked=true])").first().waitFor({ state: "detached" });
    await page.locator(".catalogue-card").nth(1).waitFor();
    const params = new URL(page.url()).searchParams;
    if (params.has("stock") || params.has("marque") || await search.inputValue() !== q)
      throw new Error("les filtres effacés sont revenus");
  });
}
for (const [w, h] of [[740, 360], [800, 360], [844, 390]]) {
  await parcours(w, h, "/app/catalogue", "catalogue · tarif TVAC en paysage", async (page, row) => {
    const y = await scrollY(page);
    const menu = await openMenu(page, PRICE_TRIGGER, true);
    const tax = menu.getByRole("menuitemradio").last();
    const price = await priceLabel(tax);
    await tax.waitFor();
    await settle(page, 250);
    const box = await tax.boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await settle(page, 300);
    if (await page.locator(`${QUOTE_TRIGGER}[aria-expanded=true]`).count())
      throw new Error("le tarif TVAC ouvre le choix du devis");
    await waitForPrice(page, price);
    row.scroll = await scrollY(page) - y;
  });
}
if (ouvert) await parcours(1390, 780, "/app/catalogue?devis=:ouvert", "catalogue · choisir le devis puis le rayon et saisir dans la foulée", async (page) => {
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const leave = (url) => url.searchParams.get("devis") === "aucun" && url.pathname.endsWith(".data");
  await page.route(leave, async (route) => {
    await gate;
    await route.continue().catch(() => null);
  });
  const search = page.locator(".catalogue-filters input[name=q]");
  try {
    const quotes = await openMenu(page, QUOTE_TRIGGER);
    await Promise.all([page.waitForRequest((r) => leave(new URL(r.url()))), quotes.getByRole("menuitem").click()]);
    await page.locator('.catalogue-shelves a[href*="univers=mobilier"]').click();
    await search.fill("Table");
    await page.waitForTimeout(450);
  } finally {
    release();
  }
  await page.locator('.catalogue-filters input[name="univers"][value="mobilier"]').waitFor({ state: "attached" });
  await settle(page, 300);
  const params = new URL(page.url()).searchParams;
  if (params.get("devis") !== "aucun" || params.get("q") !== "Table" || await search.inputValue() !== "Table")
    throw new Error("le changement de rayon a écrasé la saisie ou le devis");
});
for (const back of [true, false]) {
  const action = back ? "au retour du navigateur" : "pendant un changement de rayon";
  await parcours(390, 780, "/app/catalogue", `catalogue · fermeture du menu ${action}`, async (page) => {
    const shelf = page.locator('.catalogue-shelves a[href*="univers=luminaires"]');
    const open = () => openMenu(page, PRICE_TRIGGER);
    const lights = (url) => url.searchParams.get("univers") === "luminaires";
    if (back) {
      await shelf.click();
      await page.waitForURL(lights);
      await page.locator('.catalogue-filters input[name="univers"]').waitFor({ state: "attached" });
      await open();
      await page.goBack();
      await page.locator('.catalogue-filters input[name="univers"]').waitFor({ state: "detached" });
    } else {
      let release;
      const gate = new Promise((ok) => { release = ok; });
      await page.route(lights, async (route) => {
        await gate;
        await route.continue().catch(() => null);
      });
      try {
        await Promise.all([page.waitForRequest((r) => lights(new URL(r.url()))), shelf.click()]);
        await open();
      } finally {
        release();
      }
      await page.locator('.catalogue-filters input[name="univers"]').waitFor({ state: "attached" });
    }
    await settle(page, 250);
    if (await page.locator(PRICE_TRIGGER).getAttribute("aria-expanded") !== "false" ||
        await page.getByRole("menuitemradio").count() || await page.locator(".catalogue-filters [inert]").count())
      throw new Error("la liste des prix recouvre les filtres du nouveau rayon");
  });
}
for (const w of [340, 1224]) {
  await parcours(w, 750, "/app/catalogue", "tarifs hors écran · accès au filtre de stock", async (page, row) => {
    await openFilters(page);
    const list = await openMenu(page, PRICE_TRIGGER);
    await page.evaluate(() => window.scrollTo(0, 170));
    await page.waitForTimeout(300);
    if (!(await list.isVisible())) throw new Error("menu fermé alors que des prix restent visibles");
    await page.evaluate(() => window.scrollTo(0, 620));
    // Le retour du focus est déclenché au démontage, après l’animation.
    await list.waitFor({ state: "detached", timeout: 1000 }).catch(() => {
      throw new Error("menu des tarifs resté ouvert hors écran");
    });
    await settle(page, 80);
    const accessible = await page.locator(".catalogue-instock-toggle [role=checkbox]").evaluate((input) => {
      input.focus({ preventScroll: true });
      return document.activeElement === input;
    });
    if (!accessible) throw new Error("filtre de stock inaccessible après fermeture des tarifs");
    row.scroll = await scrollY(page) - 620;
  });
}
// Une recherche et un changement de tarif ou de devis doivent aboutir
// dans les deux ordres, même en défilant avant la fin des requêtes.
for (const [change, searchLast, what] of [
  ["price", false, "tarif pendant une recherche lente"],
  ["quote", false, "devis pendant une recherche lente"],
  ["price", true, "recherche pendant le changement de tarif"],
  ["quote", true, "recherche pendant le changement de devis"],
]) {
  await parcours(980, 700, "/app/catalogue?devis=aucun", `catalogue · ${what}`, async (page, row) => {
    const search = page.locator(".catalogue-filters input[name=q]");
    let pro;
    let release;
    const gate = new Promise((ok) => { release = ok; });
    const request = !searchLast ? /catalogue\.data\?.*q=Wave/
      : change === "quote" ? /catalogue\.data\?.*devis=\d+/ : /prix-pro\.data/;
    await page.route(request, async (route) => {
      await gate;
      await route.continue().catch(() => null);
    });
    const choose = async () => {
      if (change === "quote") {
        const quotes = await openMenu(page, QUOTE_TRIGGER);
        await quotes.getByRole("menuitemradio").first().click();
      } else {
        const prices = await openMenu(page, PRICE_TRIGGER);
        pro = await choosePrice(prices.getByRole("menuitemradio").nth(1));
      }
    };
    try {
      if (searchLast) {
        await Promise.all([page.waitForRequest(request), choose()]);
        await search.fill("Wave");
      } else {
        await Promise.all([page.waitForRequest(request), search.fill("Wave")]);
        await Promise.all([page.waitForRequest(request), choose()]);
      }
      await page.evaluate(() => window.scrollTo(0, 1050));
      await page.waitForFunction(() => window.scrollY > 1000);
      await page.waitForTimeout(searchLast ? 550 : 150);
    } finally {
      release();
    }
    await page.waitForURL((u) => u.searchParams.get("q") === "Wave");
    // Le changement d'adresse peut précéder le rendu des trois cartes.
    await page.waitForFunction(() => document.querySelectorAll(".catalogue-card").length === 3);
    await page.waitForLoadState("networkidle");
    const quote = new URL(page.url()).searchParams.get("devis");
    const cards = await page.locator(".catalogue-card").allInnerTexts();
    if (change !== "quote") await waitForPrice(page, pro);
    if (change === "quote" ? !Number(quote) : quote !== "aucun")
      throw new Error("devis sélectionné perdu pendant la recherche");
    if (await search.inputValue() !== "Wave" || cards.length !== 3 || cards.some((text) => !text.includes("Wave")))
      throw new Error("résultats incohérents avec la recherche");
    row.scroll = await scrollY(page) - 1050;
  });
}
await parcours(1275, 690, "/app/catalogue", "fiche · un seul retour après changement de tarif", async (page, row) => {
  const card = page.locator(".catalogue-grid .catalogue-card").nth(6);
  await card.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const y = await scrollY(page);
  const href = await card.getAttribute("href");
  const before = await card.boundingBox();
  await card.click();
  const prices = await openMenu(page, `.product-price-row ${PRICE_TRIGGER}`);
  await waitForPrice(page, await choosePrice(prices.getByRole("menuitemradio").last()));
  await page.evaluate(() => window.scrollTo(0, 376));
  await page.goBack();
  await page.waitForURL((u) => u.pathname === "/app/catalogue");
  await card.waitFor();
  await checkCard(page, card, href);
  row.scroll = await scrollY(page) - y;
  row.moved = Math.abs((await card.boundingBox()).y - before.y);
});
// En paysage, tout le volet du devis peut défiler pendant la recherche.
// À la réponse, la première carte doit rester utilisable sans remonter.
if (ouvert) for (const [w, h, term, count] of [[740, 340, "EV8H", 1], [844, 390, "Wave", 3]]) {
  await parcours(w, h, "/app/quotes/:ouvert", "devis · première action après recherche lente en paysage", async (page, row) => {
    await openCataloguePane(page);
    const pane = page.locator(".catalogue-pane");
    const search = pane.locator("input[name=q]");
    const cards = pane.locator(".catalogue-item");
    await cards.nth(7).waitFor();
    let release;
    const gate = new Promise((ok) => { release = ok; });
    const request = (url) => url.pathname.endsWith("/catalogue.data") && url.searchParams.get("q") === term;
    await page.route(request, async (route) => {
      await gate;
      await route.continue().catch(() => null);
    });
    const y = await scrollY(page);
    try {
      await search.fill(term);
      await Promise.all([page.waitForRequest((r) => request(new URL(r.url()))), search.press("Enter")]);
      await pane.evaluate((el) => el.scrollBy(0, 1700));
      await page.waitForFunction((el) => el.scrollTop > 1000, await pane.elementHandle());
    } finally {
      release();
    }
    await page.waitForFunction((n) => document.querySelectorAll(".catalogue-pane .catalogue-item").length === n, count);
    const reachable = await cards.first().locator(".catalogue-add").evaluate((button) => {
      const r = button.getBoundingClientRect();
      const panel = button.closest(".catalogue-pane").getBoundingClientRect();
      return r.top >= panel.top && r.bottom <= panel.bottom &&
        button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    if (!reachable) throw new Error("bouton d’ajout du premier résultat hors du volet");
    row.scroll = await scrollY(page) - y;
  });
}
// Selon la langue, le libellé du tarif pro faisait passer le sélecteur
// sous le montant, décalant toutes les options de la fiche de 38 px.
if (fiche) for (const [w, lang] of [[1100, "fr-BE"], [1440, "nl-BE"], [1440, "en-GB"]]) {
  await parcours(w, 900, "/app/catalogue/:fiche", `fiche · changement de tarif en ${lang}`, async (page, row) => {
    const menu = page.locator(".product-price-row .price-view-menu");
    const price = page.locator(".product-price");
    const position = () => menu.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return [r.left, r.top, e.closest(".product-price-row").getBoundingClientRect().bottom];
    });
    const before = await position();
    const amounts = new Set([await price.innerText()]);
    await take(page);
    for (const i of [1, 2, 0]) {
      const prices = await openMenu(page, `.product-price-row ${PRICE_TRIGGER}`);
      await waitForPrice(page, await choosePrice(prices.getByRole("menuitemradio").nth(i)));
      const after = await position();
      amounts.add(await price.innerText());
      row.moved = Math.max(row.moved ?? 0, ...after.map((v, j) => Math.abs(v - before[j])));
    }
    if (amounts.size !== 3) throw new Error("les trois tarifs de la démo ne sont pas affichés");
    const shifts = await take(page);
    row.cls = sum(shifts, true);
    row.top = top(shifts);
  }, base, lang);
}
for (const w of [375, 1440]) {
  const height = w === 375 ? 780 : 900;
  if (fiche && ouvert) await parcours(w, height, "/app/catalogue/:fiche?devis=:ouvert", "fiche · devis existant → nouveau → existant", async (page, row) => {
    await page.locator(".product-add > summary").click();
    const form = page.locator("#product-add");
    const quote = form.locator("[data-field=quote]");
    const valeur = () => form.locator("input[name=quote]").inputValue();
    const room = form.locator("[data-field=room]");
    await page.waitForTimeout(400);
    await form.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const initial = await valeur();
    if (initial === "new" || !(await room.isEnabled())) throw new Error("devis avec pièce introuvable");
    const positions = () => form.locator("[data-field], input[name=qty], button[type=submit], button:not([type])").evaluateAll((fields) =>
      fields.flatMap((e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return [x, y, width, height];
      }),
    );
    const before = await positions();
    await take(page);
    for (const id of ["new", initial]) {
      await quote.click();
      await page.locator('[role="option"][data-value="' + id + '"]').click();
      await page.waitForTimeout(150);
      if ((await valeur()) !== id || (await room.isDisabled()) !== (id === "new"))
        throw new Error("choix du devis ou état du champ Pièce incorrect");
      const after = await positions();
      if (before.length !== after.length || before.some((n, i) => Math.abs(n - after[i]) > 2))
        throw new Error("champs déplacés en changeant de devis");
    }
    const s = await take(page);
    row.cls = sum(s, true);
    row.top = top(s);
  });
  if (fiche) await parcours(w, height, "/app/catalogue/:fiche", "fiche · agrandir la photo puis revenir au clavier", async (page) => {
    const trigger = page.locator(".product-photo-open");
    await trigger.focus();
    await page.evaluate(() => window.scrollBy(0, 200));
    const before = await trigger.boundingBox();
    const y = await scrollY(page);
    await page.keyboard.press("Enter");
    const viewer = page.locator("dialog.photo-viewer[open]");
    await viewer.waitFor();
    const during = await trigger.boundingBox();
    // À la fermeture, le dialogue peut rester visible le temps du fondu.
    // Comparer le cadre tant qu’il est mesurable, avant son retrait du DOM.
    await viewer.evaluate(async (dialog) => {
      await Promise.allSettled(dialog.getAnimations().map((a) => a.finished));
      const stage = dialog.querySelector(".photo-viewer-stage");
      const before = stage.getBoundingClientRect();
      window.viewerShift = 0;
      const observer = new MutationObserver(() => {
        observer.disconnect();
        const after = stage.getBoundingClientRect();
        if (after.height && after.width)
          window.viewerShift = Math.max(...["top", "bottom", "left", "right"].map((key) => Math.abs(after[key] - before[key])));
      });
      observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    });
    await page.keyboard.press("Escape");
    await page.locator("dialog.photo-viewer").waitFor({ state: "detached" });
    const shift = await page.evaluate(() => window.viewerShift);
    if (shift > 2) throw new Error(`cadre de la photo déplacé de ${Math.round(shift)} px pendant le fondu`);
    if (!(await trigger.evaluate((el) => el === document.activeElement)))
      throw new Error("focus perdu en fermant la photo");
    if (Math.abs(during.width - before.width) > 2 || Math.abs((await scrollY(page)) - y) > 2)
      throw new Error("fiche déplacée par la visionneuse");
  });
  await parcours(w, height, "/app/catalogue", "catalogue · hauteur réduite à 480 px, liste ouverte", async (page) => {
    await openFilters(page);
    const picker = page.locator(".catalogue-filters details:has(.picker-search)").first();
    await picker.locator("summary").click();
    const list = picker.locator(".brand-picker-list");
    await list.waitFor({ state: "visible" });
    await page.setViewportSize({ width: w, height: 480 });
    await page.waitForTimeout(300);
    const box = await list.boundingBox();
    if (!box || box.y < 0 || box.y + box.height > 481 || box.height < 100)
      throw new Error("liste hors écran ou écrasée après redimensionnement");
    await list.getByRole("checkbox").last().click({ trial: true });
  });
}
for (const w of [375, 820]) {
  await parcours(w, w === 375 ? 667 : 900, "/app/catalogue", "catalogue · tiroir ouvert à 800 px puis Échap", async (page, row) => {
    await page.evaluate(() => window.scrollTo(0, 800));
    await page.waitForTimeout(200);
    const before = await scrollY(page);
    // Attendre que le bouton du tiroir remplace le <summary> sans script.
    const menu = page.locator("button.pro-nav-toggle");
    const box = await menu.boundingBox();
    if (!box || before < 790) throw new Error("menu ou défilement introuvable");
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.locator(NAV_SHEET).waitFor();
    await page.waitForTimeout(350);
    const during = await scrollY(page);
    await page.keyboard.press("Escape");
    await page.locator(NAV_SHEET).waitFor({ state: "detached" });
    await menu.and(page.locator(":focus")).waitFor();
    await page.waitForTimeout(350);
    row.scroll = Math.max(Math.abs(during - before), Math.abs((await scrollY(page)) - before));
  });
}
async function checkDockGap(dock) {
  const gap = await dock.evaluate((bar) =>
    bar.getBoundingClientRect().top - document.querySelector(".architect-nav").getBoundingClientRect().bottom,
  );
  if (Math.abs(gap - 8) > 1) throw new Error(`Le projet est à ${gap}px de la navigation au lieu de 8px`);
}

// Le premier aperçu peut être moins haut que le geste mesuré.
async function fullCatalogue(page) {
  const preview = page.locator(".catalogue-results .voir-plus button");
  if (await preview.isVisible()) await preview.click();
  await page.locator(".catalogue-card").nth(15).waitFor({ state: "attached" });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await settle(page, 300);
}

await parcours(1440, 840, "/app/catalogue", "catalogue · barre du devis après défilement au-delà de la liste", async (page, row) => {
  await fullCatalogue(page);
  await openFilters(page);
  const picker = page.locator(".catalogue-filters details.brand-picker").nth(1);
  const dock = page.locator(".catalogue-dock");
  await dock.waitFor();
  await picker.locator("summary").click();
  await picker.locator(".brand-picker-list").waitFor();
  if (await dock.isVisible()) throw new Error("la barre du devis recouvre la liste");
  await take(page);
  await page.mouse.move(1400, 500);
  await page.mouse.wheel(0, 960);
  await page.waitForFunction(() => window.scrollY > 840);
  await settle(page, 300);
  if (!(await dock.isVisible())) throw new Error("barre du devis masquée par une liste hors écran");
  await checkDockGap(dock);
  row.scroll = await scrollY(page) - 960;
  const shifts = await take(page);
  row.cls = sum(shifts, true);
  row.top = top(shifts);
});
await parcours(412, 786, "/app/catalogue", "catalogue · liste cachée par la barre de navigation", async (page, row) => {
  await fullCatalogue(page);
  await openFilters(page);
  const picker = page.locator(".catalogue-filters details.brand-picker").nth(1);
  const dock = page.locator(".catalogue-dock");
  await dock.waitFor();
  await picker.locator("summary").tap();
  const panel = picker.locator(".brand-picker-list");
  await panel.waitFor();
  const list = await panel.boundingBox();
  const nav = await page.locator(".architect-nav").boundingBox();
  const y = Math.round(await scrollY(page) + list.y + list.height - nav.height / 2);
  await page.evaluate((top) => window.scrollTo(0, top), y);
  await page.waitForTimeout(300);
  if (!(await dock.isVisible())) throw new Error("liste masquée derrière la navigation, devis inaccessible");
  row.scroll = await scrollY(page) - y;
  // La liste a disparu mais les filtres peuvent encore précéder le projet.
  await page.evaluate(() => window.scrollBy({ top: innerHeight, behavior: "instant" }));
  await checkDockGap(dock);
});
await parcours(1280, 508, "/app/catalogue", "catalogue · retour de fiche après fermeture du menu Plus", async (page) => {
  const card = page.locator(".catalogue-card").nth(-2);
  await card.evaluate((a) => a.scrollIntoView({ block: "center", behavior: "instant" }));
  const href = await card.getAttribute("href");
  await card.click();
  await page.locator(".product-photo").waitFor();
  await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
  const menu = page.locator(".architect-pages .action-menu");
  await menu.locator("summary").click();
  await menu.locator('a[href="/app/parrainage"]').waitFor();
  await page.keyboard.press("Escape");
  await menu.locator('a[href="/app/parrainage"]').waitFor({ state: "hidden" });
  await settle(page, 300);
  await page.goBack();
  await card.waitFor();
  await checkCard(page, card, href);
});
await parcours(1440, 900, "/app/catalogue", "catalogue · passer des prix aux marques en un clic", async (page) => {
  await openFilters(page);
  await openMenu(page, PRICE_TRIGGER);
  const brands = page.locator(".brand-picker").first();
  await brands.locator("summary").click();
  await brands.locator(".brand-picker-list").waitFor();
  await page.keyboard.press("Escape");
  await openMenu(page, PRICE_TRIGGER);
  const search = page.locator('.catalogue-filters input[name="q"]');
  const box = await search.boundingBox();
  await page.mouse.click(box.x + 30, box.y + box.height / 2);
  if (!(await search.evaluate((e) => e === document.activeElement)))
    throw new Error("recherche inaccessible au premier clic à côté des prix");
});
for (const w of [375, 1440]) {
  await parcours(w, w === 375 ? 667 : 800, "/app/catalogue", "catalogue · retour de fiche après filtrage", async (page, row) => {
    await openFilters(page);
    await page.evaluate((y) => window.scrollTo(0, y), w === 375 ? 265 : 177);
    const brands = page.locator(".brand-picker").first();
    await brands.locator("summary").click();
    // Sans attendre le placement, check() peut faire défiler la page vers la position provisoire de la case.
    await brands.locator(".brand-picker-list.menu-placed").waitFor();
    await brands.locator('[role=checkbox][value="Flos" i]').check();
    await page.waitForURL((u) => u.searchParams.has("marque"));
    await page.keyboard.press("Escape");
    const result = page.locator(".catalogue-grid .catalogue-photo").first();
    await page.waitForFunction(() => document.querySelectorAll(".catalogue-item").length === 1);
    const y = await scrollY(page);
    const before = await result.boundingBox();
    if (y < 100 || !before) throw new Error("position de départ non reproduite");
    await result.click();
    await page.locator(".product-photo-open").waitFor();
    await page.goBack();
    await page.waitForURL((u) => u.pathname === "/app/catalogue" && u.searchParams.has("marque"));
    await page.waitForFunction(() => document.querySelectorAll(".catalogue-item").length === 1);
    await page.waitForTimeout(400);
    const after = await result.boundingBox();
    if (!after || Math.abs(after.y - before.y) > 2) throw new Error("carte déplacée au retour de fiche");
    row.scroll = (await scrollY(page)) - y;
    const toggle = page.locator(".pro-nav-toggle");
    if (await toggle.isVisible()) {
      // Un clic Playwright recentre parfois le document sur la barre fixe.
      const box = await toggle.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    } else {
      // Même cas sur la barre fixe de bureau. Un clic au centre du bouton
      // n’entraîne pas le défilement automatique de locator.click().
      const box = await page.locator(".architect-pages .action-menu > summary").boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    const nav = await toggle.isVisible() ? NAV_SHEET : ".architect-pages";
    const carnets = page.locator(`${nav} a[href="/app/carnets"]:visible`).first();
    await carnets.waitFor();
    if (await page.locator(`${nav} a[href*="rayon=pieces"]`).count())
      throw new Error("pièces détachées dans le menu architecte");
    await carnets.click();
    await page.waitForURL((u) => u.pathname === "/app/carnets");
    await page.locator("main.cn-list-page").waitFor();
    await page.goBack();
    await page.waitForURL((u) => u.searchParams.has("marque"));
    await page.waitForTimeout(400);
    const returned = await result.boundingBox();
    if (!returned || Math.abs(returned.y - before.y) > 2 || Math.abs((await scrollY(page)) - y) > 2)
      throw new Error("carte déplacée au retour des carnets");
    if (w === 1440) {
      const catalogue = forProject("/app/catalogue", await activeProject(page));
      await page.locator(`.architect-pages > a[href="${catalogue}"]`).click();
      await page.waitForURL(base + catalogue);
      await page.waitForFunction(() => document.querySelectorAll(".catalogue-item").length > 1);
      if (await brands.locator('[role=checkbox][value="Flos" i]').isChecked())
        throw new Error("marque restée cochée après retour au catalogue complet");
    }
  });
}
await parcours(1440, 800, "/app/catalogue", "catalogue · reprendre la lecture au clavier après une fiche", async (page, row) => {
  await page.locator(".catalogue-results .voir-plus button").click();
  const card = page.locator(".catalogue-card:not(.is-group)").nth(12);
  await card.focus();
  await page.waitForTimeout(300);
  const y = await scrollY(page);
  await page.keyboard.press("Enter");
  await page.locator(".product-photo-open").waitFor();
  await page.goBack();
  await card.waitFor();
  await page.waitForTimeout(350);
  if (!(await card.evaluate((a) => a === document.activeElement)) || y < 100)
    throw new Error("focus perdu au retour de la fiche");
  row.scroll = (await scrollY(page)) - y;
});
// La même démo avec des pages de huit cartes force le défilement infini.
if (args.pagination) {
  for (const w of [380, 1375]) {
    await parcours(w, 700, "/app", "catalogue · lecture pendant trois arrivées de produits", async (page, row) => {
      const batches = [8, 16, 24].map((count) => {
        let release;
        const ready = new Promise((ok) => { release = ok; });
        return { count, release, ready };
      });
      await page.route((url) => url.searchParams.has("apres"), async (route) => {
        const after = new URL(route.request().url()).searchParams.get("apres");
        await batches.find((batch) => batch.count === Number(after))?.ready;
        await route.continue().catch(() => null);
      });
      const cards = page.locator(".catalogue-card");
      const shifts = [];
      try {
        await page.goto(args.pagination + "/app/catalogue", { waitUntil: "domcontentloaded" });
        await cards.first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        for (const { count, release } of batches) {
          await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
          await page.locator(".catalogue-more button:disabled").waitFor();
          await page.waitForTimeout(250);
          const last = page.locator(".catalogue-card:visible").last();
          const href = await last.getAttribute("href");
          const before = await last.boundingBox();
          const y = await scrollY(page);
          await take(page);
          release();
          await cards.nth(count).waitFor({ state: "attached" });
          await page.waitForTimeout(250);
          const after = await page.locator(`.catalogue-card[href="${href}"]`).first().boundingBox();
          if (!before || before.y >= 700 || before.y + before.height < 0 || !after)
            throw new Error("dernière carte inaccessible");
          row.moved = Math.max(row.moved ?? 0, Math.abs(after.x - before.x), Math.abs(after.y - before.y));
          row.scroll = Math.max(row.scroll ?? 0, Math.abs(await scrollY(page) - y));
          shifts.push(...await take(page));
        }
      } finally {
        for (const batch of batches) batch.release();
      }
      row.cls = sum(shifts, true);
      row.top = top(shifts);
    }, args.pagination);
  }
  for (const w of [1090, 1450]) {
    await parcours(w, 700, "/app", "catalogue · lecture avant le chargement du script", async (page, row) => {
      let start, append;
      const scripts = new Promise((ok) => { start = ok; });
      const next = new Promise((ok) => { append = ok; });
      await page.route(/\.js(?:\?|$)/, async (route) => {
        await scripts;
        await route.continue().catch(() => null);
      });
      await page.route((url) => url.searchParams.has("apres"), async (route) => {
        await next;
        await route.continue().catch(() => null);
      });
      try {
        await page.goto(args.pagination + "/app/catalogue", { waitUntil: "commit" });
        const more = page.locator(".catalogue-more");
        await more.waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(300);
        const y = await scrollY(page);
        const card = page.locator(".catalogue-card").nth(4);
        const before = await card.boundingBox();
        start();
        await more.locator("button:disabled").waitFor();
        await page.waitForTimeout(300);
        row.scroll = await scrollY(page) - y;
        const after = await card.boundingBox();
        if (!before || !after || y < 50 || before.y > 700 || before.y + before.height < 0)
          throw new Error("carte non visible en bas de page");
        row.moved = Math.abs(after.y - before.y);
      } finally {
        start();
        append();
      }
    }, args.pagination);
  }
  if (ouvert) await parcours(360, 740, "/app/quotes/:ouvert", "devis · rotation pendant le chargement de la suite", async (page, row) => {
    let release;
    const gate = new Promise((ok) => { release = ok; });
    await page.route((url) => url.searchParams.get("apres") === "8", async (route) => {
      await gate;
      await route.continue().catch(() => null);
    });
    const pane = page.locator(".catalogue-pane");
    const cards = pane.locator(".catalogue-item");
    const card = cards.nth(7);
    const position = () => card.evaluate((a) => {
      const r = a.getBoundingClientRect();
      if (!r.height || r.top >= innerHeight || r.bottom < 64)
        throw new Error("dernière carte du volet perdue pendant la rotation");
      return r.top;
    });
    let y;
    try {
      await openCataloguePane(page);
      await card.waitFor();
      await pane.locator(".pane-scroll").evaluate((s) => s.scrollTo(0, s.scrollHeight));
      await pane.locator(".catalogue-more button:disabled").waitFor();
      await page.waitForTimeout(300);
      await position();
      await page.setViewportSize({ width: 740, height: 360 });
      await page.waitForTimeout(300);
      y = await position();
    } finally {
      release();
    }
    await cards.nth(8).waitFor();
    await settle(page, 200);
    row.moved = Math.abs((await position()) - y);
  }, args.pagination);
  if (ouvert) await parcours(1440, 690, "/app", "catalogue · retrouver une rangée après une coupure", async (page, row) => {
    let attempts = 0;
    await page.route((url) => url.searchParams.get("apres") === "8", (route) => {
      attempts++;
      return route.abort("failed");
    });
    await page.goto(args.pagination + fill("/app/catalogue?devis=:ouvert"), { waitUntil: "domcontentloaded" });
    const card = page.locator(".catalogue-card").nth(7);
    await page.locator(".catalogue-more [role=alert]").waitFor({ state: "attached" });
    await card.evaluate((a) => a.scrollIntoView({ block: "center", behavior: "instant" }));
    await settle(page, 250);
    const href = await card.getAttribute("href");
    const y = await scrollY(page);
    const initial = await card.boundingBox();
    await card.click();
    await page.locator(".product-layout").waitFor();
    await page.goBack();
    await card.waitFor();
    await settle(page, 350);
    await checkCard(page, card, href);
    row.scroll = await scrollY(page) - y;
    row.moved = Math.abs((await card.boundingBox()).y - initial.y);
    if (attempts !== 1) throw new Error("la page en échec a été rechargée sans action");
    const quotes = await openMenu(page, QUOTE_TRIGGER);
    await quotes.getByRole("menuitem").click();
    await page.waitForURL((url) => url.searchParams.get("devis") === "aucun");
    await settle(page, 300);
    if (attempts !== 1 || !await card.isVisible() || !await page.locator(".catalogue-more button").isEnabled())
      throw new Error("la dernière rangée est perdue au changement de devis");
  }, args.pagination);
  if (ouvert) for (const toShelf of [true, false]) {
    const target = toShelf ? "rayon" : "produit";
    await parcours(1366, 840, "/app/catalogue?devis=:ouvert", `catalogue · ouvrir un ${target} pendant le changement de devis`, async (page) => {
      let release;
      const gate = new Promise((ok) => { release = ok; });
      const leave = (url) => url.pathname.endsWith("/catalogue.data") &&
        !url.searchParams.has("univers") && url.searchParams.get("devis") === "aucun";
      await page.route(leave, async (route) => {
        await gate;
        await route.continue().catch(() => null);
      });
      try {
        const quotes = await openMenu(page, QUOTE_TRIGGER);
        await Promise.all([page.waitForRequest((r) => leave(new URL(r.url()))), quotes.getByRole("menuitem").click()]);
        await page.waitForTimeout(150);
        if (await page.locator(".catalogue-add:enabled").count() ||
            await page.locator(".catalogue-card").first().evaluate((a) => a.draggable))
          throw new Error("ajout à l’ancien devis encore possible");
        if (toShelf) await page.locator('.catalogue-shelves a[href*="univers=mobilier"]').click();
        else await page.locator(".catalogue-card:not(.is-group)").first().click();
      } finally {
        release();
      }
      await page.waitForURL((url) => toShelf ? url.searchParams.get("univers") === "mobilier" : /catalogue\/\d+$/.test(url.pathname));
      // L’adresse change avant le remplacement du catalogue par la fiche.
      if (toShelf) await page.locator('.catalogue-filters input[name="univers"][value="mobilier"]').waitFor({ state: "attached" });
      else await page.locator(".product-layout").waitFor();
      if (new URL(page.url()).searchParams.get("devis") !== "aucun" || await page.locator(".dock-open").count())
        throw new Error("le lien a réactivé le devis quitté");
      await page.goBack();
      await page.locator(".catalogue-card").first().waitFor();
      await settle(page, 300);
      if (new URL(page.url()).searchParams.get("devis") !== "aucun" ||
          await page.locator('.dock-open, .catalogue-add-form input[name=quote]:not([value=aucun])').count())
        throw new Error("l’ancien devis est revenu au retour");
      await page.locator(".catalogue-add:enabled").first().waitFor();
    }, args.pagination);
  }
  for (const inQuote of [false, true]) {
    if (inQuote && !ouvert) continue;
    const title = (inQuote ? "devis" : "catalogue") + " · réessayer après une panne de pagination";
    await parcours(1450, 860, "/app", title, async (page) => {
      let attempts = 0;
      await page.route((url) => url.searchParams.get("apres") === "8", async (route) => {
        attempts++;
        if (attempts === 2) return route.abort("failed");
        if (attempts === 3) return route.fulfill({ status: 503, body: "Service Unavailable" });
        if (attempts > 3) return route.continue();
        // Simuler la réponse du chargeur en cas de panne. React Router
        // sérialise les clés et les valeurs par indice dans un tableau.
        const response = await route.fetch();
        const stream = await response.json();
        const key = (name) => "_" + stream.indexOf(name);
        const result = stream.find((x) => x && typeof x === "object" && key("items") in x && key("error") in x);
        result[key("items")] = stream.push([]) - 1;
        result[key("next")] = result[key("error")];
        result[key("error")] = stream.push("Catalogue indisponible pour le moment. Réessayez dans un instant.") - 1;
        await route.fulfill({ response, body: JSON.stringify(stream) + "\n" });
      });
      await page.goto(args.pagination + (inQuote ? fill("/app/quotes/:ouvert") : "/app/catalogue"), { waitUntil: "domcontentloaded" });
      if (inQuote) await openCataloguePane(page);
      const pane = page.locator(inQuote ? ".catalogue-pane" : "main.catalogue");
      const cards = pane.locator(".catalogue-item");
      await cards.nth(7).waitFor({ state: "attached" });
      const first = await cards.first().innerText();
      const more = pane.locator(".catalogue-more");
      await more.scrollIntoViewIfNeeded();
      for (let i = 1; i <= 3; i++) {
        await more.locator("[role=alert]").waitFor({ state: "attached" });
        await more.locator("button:enabled").waitFor();
        await settle(page, 300);
        if (attempts !== i || await pane.locator(".catalogue-item:visible").count() !== 8)
          throw new Error("cartes masquées ou requête relancée sans action");
        await more.locator("button").click();
      }
      await cards.nth(15).waitFor({ state: "attached" });
      if (attempts !== 4 || await cards.first().innerText() !== first || await more.locator("[role=alert]").count())
        throw new Error("la reprise ne conserve pas les premières cartes");
    }, args.pagination);
  }
  if (ouvert) await parcours(1390, 800, "/app/quotes/:ouvert", "devis · garder la dernière page pendant la recherche", async (page, row) => {
    await openCataloguePane(page);
    const pane = page.locator(".catalogue-pane");
    const cards = pane.locator(".catalogue-item");
    const list = pane.locator(".pane-scroll");
    const search = pane.locator('input[name="q"]');
    await cards.first().waitFor();
    while (await cards.count() < 34) {
      const n = await cards.count();
      await list.evaluate((s) => s.scrollTo(0, s.scrollHeight));
      await cards.nth(n).waitFor({ state: "attached" });
    }
    await list.evaluate((s) => s.scrollTo(0, s.scrollHeight));
    await settle(page, 250);
    const position = () => list.evaluate((s) => s.scrollTop);
    const y = await position();
    if (y < 1000) throw new Error("dernière page inaccessible");
    let release;
    const gate = new Promise((ok) => { release = ok; });
    const table = (url) => url.searchParams.get("q") === "Table";
    await page.route(table, async (route) => {
      await gate;
      await route.continue().catch(() => null);
    });
    try {
      await search.press("Enter");
      await settle(page, 500);
      if (await cards.count() !== 34 || Math.abs(await position() - y) > 2)
        throw new Error("dernière carte perdue en validant la même recherche");
      await Promise.all([page.waitForRequest((r) => table(new URL(r.url()))), search.fill("Table")]);
      await page.waitForTimeout(200);
      row.scroll = await position() - y;
      if (await cards.count() !== 34) throw new Error("dernière page retirée avant les résultats");
    } finally {
      release();
    }
    await page.waitForFunction(() => document.querySelectorAll(".catalogue-pane .catalogue-item").length === 6);
    if (await position() > 2) throw new Error("premier résultat masqué");
  }, args.pagination);
  if (ouvert) await parcours(1440, 900, "/app", "devis · page précédente reçue après une recherche vide", async (page) => {
    let release;
    const gate = new Promise((ok) => { release = ok; });
    const next = (url) => url.searchParams.get("apres") === "8";
    await page.route(next, async (route) => {
      await gate;
      await route.continue().catch(() => null);
    });
    const pane = page.locator(".catalogue-pane");
    const empty = pane.locator(".empty-state");
    try {
      await page.goto(args.pagination + fill("/app/quotes/:ouvert"), { waitUntil: "domcontentloaded" });
      await openCataloguePane(page);
      await pane.locator(".catalogue-more").scrollIntoViewIfNeeded();
      await pane.locator(".catalogue-more button:disabled").waitFor();
      const search = pane.locator('input[name="q"]');
      await search.fill("ZZXXYYYY");
      await search.press("Enter");
      await empty.waitFor();
    } finally {
      release();
    }
    await settle(page, 400);
    if (!await empty.isVisible() || await pane.locator(".catalogue-item").count())
      throw new Error("des produits de la recherche précédente réapparaissent dans le devis");
  }, args.pagination);
  await parcours(390, 712, "/app", "catalogue · défiler après réception de l’ancienne page", async (page, row) => {
    const cards = page.locator(".catalogue-card");
    let append, release;
    const next = new Promise((ok) => { append = ok; });
    const search = new Promise((ok) => { release = ok; });
    const table = (url) => url.searchParams.get("q") === "Table";
    await page.route((url) => table(url) || url.searchParams.get("apres") === "8", async (route) => {
      await (table(new URL(route.request().url())) ? search : next);
      await route.continue().catch(() => null);
    });
    let y;
    try {
      await page.goto(args.pagination + "/app/catalogue", { waitUntil: "domcontentloaded" });
      await page.locator("html.menus-places").waitFor({ state: "attached" });
      await cards.nth(7).waitFor();
      await Promise.all([
        page.waitForRequest((r) => table(new URL(r.url()))),
        page.locator(".catalogue-filters input[name=q]").fill("Table"),
      ]);
      await page.mouse.move(200, 420);
      await page.mouse.wheel(0, 2800);
      await page.waitForFunction(() => window.scrollY > 1000);
      y = await scrollY(page);
      append();
      await cards.nth(15).waitFor({ state: "attached" });
      await page.waitForTimeout(300);
    } finally {
      append();
      release();
    }
    await page.waitForFunction(() => document.querySelectorAll(".catalogue-card").length === 6);
    await settle(page, 250);
    row.scroll = await scrollY(page) - y;
    const last = await cards.last().boundingBox();
    await page.mouse.wheel(0, 160);
    await page.waitForFunction((top) => window.scrollY > top, y);
    await page.waitForTimeout(250);
    if ((await cards.last().boundingBox()).y >= last.y - 2)
      throw new Error("la première molette ne rapproche pas la dernière rangée");
  }, args.pagination);
  await parcours(390, 700, "/app/catalogue", "catalogue · recherche paginée en plein défilement", async (page, row) => {
    const cards = page.locator(".catalogue-card");
    while (await cards.count() < 30) {
      const n = await cards.count();
      await page.locator(".catalogue-card:visible").last().scrollIntoViewIfNeeded();
      await page.waitForFunction((count) => document.querySelectorAll(".catalogue-card").length > count, n);
    }
    await page.evaluate(() => scrollTo(0, 0));
    const search = page.locator('.catalogue-filters input[name="q"]');
    let release, append;
    const gate = new Promise((ok) => { release = ok; });
    const next = new Promise((ok) => { append = ok; });
    await page.route((url) => url.searchParams.get("q") === "Suspension", async (route) => {
      await (new URL(route.request().url()).searchParams.has("apres") ? next : gate);
      await route.continue().catch(() => null);
    });
    let y;
    try {
      await search.fill("Suspension");
      await search.press("Enter");
      await page.mouse.move(260, 440);
      await page.mouse.wheel(0, 3500);
      await page.waitForFunction(() => window.scrollY > 3000);
      y = await scrollY(page);
    } finally {
      release();
    }
    let index, before;
    try {
      await page.waitForURL((u) => u.searchParams.get("q") === "Suspension");
      await page.locator(".catalogue-more button:disabled").waitFor();
      await page.waitForTimeout(300);
      index = await cards.evaluateAll((els) => els.findIndex((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > 64 && r.top < innerHeight - 80;
      }));
      if (index < 0) throw new Error("écran vide après filtrage");
      before = await cards.nth(index).boundingBox();
    } finally {
      append();
    }
    await page.waitForFunction(() => document.querySelectorAll(".catalogue-card").length > 8);
    await settle(page, 300);
    row.scroll = await scrollY(page) - y;
    const after = await cards.nth(index).boundingBox();
    if (!before || !after || Math.abs(before.y - after.y) > 2)
      throw new Error(`produit déplacé à l'arrivée de la suite (${before?.y} → ${after?.y})`);
  }, args.pagination);
  await parcours(390, 700, "/app/catalogue", "catalogue · arrivée de la dernière page", async (page, row) => {
    const cards = page.locator(".catalogue-card");
    const more = page.locator(".catalogue-more");
    // 34 produits en démo. Garder les deux derniers en attente pendant
    // que l'architecte lit une carte de la quatrième page.
    let release;
    const gate = new Promise((ok) => { release = ok; });
    const last = (url) => url.searchParams.get("apres") === "32";
    await page.route(last, async (route) => {
      await gate;
      await route.continue().catch(() => null);
    });
    const card = cards.nth(24);
    let before, y;
    try {
      for (let count = await cards.count(); count < 32; count = await cards.count()) {
        await page.locator(".catalogue-card:visible").last().scrollIntoViewIfNeeded();
        await page.waitForFunction((n) => document.querySelectorAll(".catalogue-card").length > n, count);
      }
      await card.evaluate((a) => a.scrollIntoView({ block: "center", behavior: "instant" }));
      await more.locator("button:disabled").waitFor();
      await page.waitForTimeout(300);
      before = await card.boundingBox();
      y = await scrollY(page);
      await take(page);
    } finally {
      release();
    }
    await more.waitFor({ state: "detached" });
    await settle(page, 200);
    const after = await card.boundingBox();
    if (!before || !after || before.y < 0 || before.y > 700 || await cards.count() <= 32)
      throw new Error("dernière page ou carte visible introuvable");
    row.scroll = (await scrollY(page)) - y;
    row.moved = Math.abs(after.y - before.y);
    const shifts = await take(page);
    row.cls = sum(shifts, true);
    row.top = top(shifts);
  }, args.pagination);
  for (const w of [390, 1440]) {
    await parcours(w, 720, "/app/catalogue", "catalogue · trois retours entre deux listes paginées", async (page, row) => {
      const cards = page.locator(".catalogue-card");
      const photo = page.locator(".product-photo-open");
      async function openCard(index) {
        await cards.first().waitFor();
        for (let count = await cards.count(); count < 30; count = await cards.count()) {
          await page.locator(".catalogue-card:visible").last().scrollIntoViewIfNeeded();
          await page.waitForFunction((n) => document.querySelectorAll(".catalogue-card").length > n, count);
        }
        const paged = await page.evaluate(() => performance.getEntriesByType("resource")
          .some((r) => new URL(r.name).searchParams.has("apres")));
        if (!paged) throw new Error("pagination non reproduite");
        const card = cards.nth(index);
        await card.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
        await card.focus();
        await settle(page, 300);
        const href = await card.getAttribute("href");
        const y = await scrollY(page);
        const before = await card.boundingBox();
        await page.keyboard.press("Enter");
        await photo.waitFor();
        return async () => {
          await page.goBack();
          await cards.first().waitFor();
          await settle(page, 300);
          const after = await card.boundingBox();
          if (!before || !after || y < 100 || Math.abs(after.y - before.y) > 2)
            throw new Error("carte déplacée au retour des pages suivantes");
          if (await card.getAttribute("href") !== href || !(await card.evaluate((a) => a === document.activeElement)))
            throw new Error("produit ou focus perdu au retour des pages suivantes");
          row.scroll = Math.max(row.scroll ?? 0, Math.abs(await scrollY(page) - y));
        };
      }
      const backToFirst = await openCard(21);
      await page.locator('.breadcrumb a[href^="/app/catalogue"]').first().click();
      const backToSecond = await openCard(23);
      await backToSecond();
      await page.goBack();
      await photo.waitFor();
      await backToFirst();
    }, args.pagination);
  }
  await parcours(390, 844, "/app/catalogue", "catalogue · retour au clavier avant la dernière rangée", async (page, row) => {
    let release;
    const gate = new Promise((ok) => { release = ok; });
    await page.route((url) => url.searchParams.get("apres") === "32", async (route) => {
      await gate;
      await route.continue().catch(() => null);
    });
    const cards = page.locator(".catalogue-card");
    const card = cards.nth(31);
    const photo = page.locator(".product-photo");
    const more = page.locator(".catalogue-more");
    const check = () => card.evaluate((a) => {
      const r = a.getBoundingClientRect();
      if (a !== document.activeElement) throw new Error("focus perdu au retour au clavier");
      if (!a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
        throw new Error("dernière carte lue hors écran");
      return r.top;
    });
    let y;
    try {
      for (let n = await cards.count(); n < 32; n = await cards.count()) {
        await cards.last().scrollIntoViewIfNeeded();
        await cards.nth(n).waitFor();
      }
      await card.evaluate((a) => a.scrollIntoView({ block: "center", behavior: "instant" }));
      await more.locator("button:disabled").waitFor();
      await card.press("Enter");
      await photo.waitFor();
      await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
      await page.goBack();
      await card.waitFor();
      await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
      await check();
      await page.goForward();
      await photo.waitFor();
      await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
      await page.setViewportSize({ width: 844, height: 390 });
      await page.goBack();
      await cards.first().waitFor();
      await more.locator("button:disabled").waitFor();
      await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
      y = await check();
    } finally {
      release();
    }
    await more.waitFor({ state: "detached" });
    await settle(page, 200);
    row.moved = Math.abs((await check()) - y);
  }, args.pagination);
  for (const [w, h] of [[390, 812], [812, 390]]) {
    await parcours(w, h, "/app/catalogue", "catalogue · retrouver la carte après rotation sur la fiche", async (page) => {
      const card = page.locator(".catalogue-card").nth(20);
      while (!(await card.isVisible())) {
        const n = await page.locator(".catalogue-card").count();
        await page.locator(".catalogue-card:visible").last().scrollIntoViewIfNeeded();
        await page.waitForFunction((count) => document.querySelectorAll(".catalogue-card").length > count, n);
      }
      await card.evaluate((a) => a.scrollIntoView({ block: "center", behavior: "instant" }));
      const href = await card.getAttribute("href");
      await card.tap();
      await page.locator(".product-photo").waitFor();
      await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
      await page.setViewportSize({ width: h, height: w });
      await page.waitForFunction((width) => window.innerWidth === width, h);
      await page.goBack();
      await card.waitFor();
      await settle(page, 300);
      await checkCard(page, card, href);
    }, args.pagination);
  }
  // Le tri vide donne la même recherche à deux entrées distinctes de l’historique.
  await parcours(390, 720, "/app/catalogue?tri=", "catalogue · même recherche à deux profondeurs", async (page, row) => {
    const cards = page.locator(".catalogue-card");
    while (await cards.count() < 30) {
      const n = await cards.count();
      await page.locator(".catalogue-card:visible").last().scrollIntoViewIfNeeded();
      await page.waitForFunction((count) => document.querySelectorAll(".catalogue-card").length > count, n);
    }
    const card = cards.nth(20);
    await card.evaluate((a) => a.scrollIntoView({ block: "center", behavior: "instant" }));
    await settle(page, 300);
    const y = await scrollY(page);
    const before = await card.boundingBox();
    const toggle = await page.locator(".pro-nav-toggle").boundingBox();
    await page.touchscreen.tap(toggle.x + toggle.width / 2, toggle.y + toggle.height / 2);
    if (await activeProject(page)) throw new Error("projet sélectionné sans choix explicite");
    const catalogue = "/app/catalogue";
    await page.locator(`${NAV_SHEET} a[href="${catalogue}"]:visible`).first().click();
    await page.waitForURL(args.pagination + catalogue);
    if (await activeProject(page)) throw new Error("projet ajouté par le menu");
    await settle(page, 300);
    const search = page.locator('.catalogue-filters input[name="q"]');
    await search.fill("EV8H");
    await page.waitForFunction(() => document.querySelectorAll(".catalogue-card").length === 1);
    await search.fill("");
    await page.waitForFunction(() => document.querySelectorAll(".catalogue-card").length >= 8);
    await settle(page, 300);
    if (await cards.count() > 20) throw new Error("seconde grille déjà complète");
    await page.goBack();
    // L’URL change avant le rendu du catalogue restauré. Mesurer dès
    // son apparition puis après les éventuelles réponses de pagination.
    await page.waitForURL(args.pagination + "/app/catalogue?tri=");
    await card.waitFor();
    const restored = await scrollY(page);
    await settle(page, 300);
    row.scroll = Math.max(Math.abs(restored - y), Math.abs(await scrollY(page) - y));
    const after = await card.boundingBox();
    if (!before || !after || Math.abs(after.y - before.y) > 2)
      throw new Error("position perdue entre deux grilles de même recherche");
  }, args.pagination);
}
await parcours(1440, 800, "/app/devis", "devis · effacer puis changer de statut", async (page) => {
  const search = page.locator('.list-toolbar input[name="q"]');
  const status = page.locator(".list-toolbar select[name=status]");
  await search.fill("xxyz");
  await search.press("Enter");
  await page.locator(".list-card .empty-state a").first().click();
  await page.waitForURL(base + "/app/devis");
  await page.waitForFunction(() => document.querySelector(".list-toolbar input[name=q]")?.value === "", null, { timeout: 5000 });
  await status.selectOption("archived");
  await page.waitForURL((u) => u.searchParams.get("status") === "archived");
  if (new URL(page.url()).searchParams.get("q")) throw new Error("ancienne recherche envoyée");
  if (await status.inputValue() !== "archived") throw new Error("filtre des devis archivés perdu");
  await page.locator('.architect-pages > a[href="/app/devis"]').click();
  await page.waitForURL(base + "/app/devis");
  await page.waitForFunction(() => document.querySelector(".list-toolbar select[name=status]")?.value === "all", null, { timeout: 5000 });
});
for (const term of ["xxyz", "EV8H"]) {
  await parcours(1440, 900, "/app/catalogue", `catalogue · recherche « ${term} » avec défilement rapide`, async (page, row) => {
    await fullCatalogue(page);
    await page.route(/\.data(\?|$)/, async (route) => {
      await new Promise((ok) => setTimeout(ok, 800));
      await route.continue().catch(() => null);
    });
    const search = page.locator('.catalogue-filters input[name="q"]');
    await search.fill(term);
    await search.press("Enter");
    await page.mouse.move(650, 540);
    await page.mouse.wheel(0, 1250);
    await page.waitForFunction(() => window.scrollY > 1200);
    const y = await scrollY(page);
    await page.waitForURL((u) => u.searchParams.get("q") === term);
    const result = term === "xxyz"
      ? page.locator(".catalogue .empty-state h2")
      : page.locator(".catalogue-grid .catalogue-item").filter({ hasText: term }).locator(".catalogue-photo");
    if (term === "EV8H") await page.waitForFunction(() => document.querySelectorAll(".catalogue-item").length === 1);
    const box = await result.boundingBox();
    if (!box || box.y < 0 || box.y + box.height > 820)
      throw new Error(`résultat hors écran après défilement (y=${box?.y})`);
    row.scroll = (await scrollY(page)) - y;
    await page.mouse.wheel(0, -100);
    await page.waitForFunction((initial) => window.scrollY < initial, y);
    const back = await result.boundingBox();
    if (!back || Math.abs(back.y - box.y - 100) > 2)
      throw new Error("le premier geste vers le haut ne ramène pas les filtres");
  });
}
await parcours(390, 670, "/app/catalogue", "catalogue · remonter après une recherche sur plusieurs rangées", async (page, row) => {
  await page.route(/\.data(\?|$)/, async (route) => {
    await new Promise((ok) => setTimeout(ok, 800));
    await route.continue().catch(() => null);
  });
  const search = page.locator('.catalogue-filters input[name="q"]');
  await search.fill("lampe");
  await search.press("Enter");
  await page.mouse.move(260, 450);
  await page.mouse.wheel(0, 1250);
  await page.waitForFunction(() => window.scrollY > 1200);
  const y = await scrollY(page);
  await page.waitForURL((u) => u.searchParams.get("q") === "lampe");
  await settle(page, 200);
  row.scroll = await scrollY(page) - y;
  const grid = page.locator(".catalogue-grid");
  const start = (await grid.boundingBox()).y;
  for (let i = 1; i <= 3; i++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(200);
    if (Math.abs((await grid.boundingBox()).y - start - i * 100) > 2)
      throw new Error("la grille ne suit pas le défilement vers les filtres");
  }
});
await parcours(1440, 900, "/app/catalogue", "catalogue · sortir de la liste par tabulation", async (page) => {
  await openFilters(page);
  const picker = page.locator('.brand-picker:has(input[name="famille"])');
  await picker.locator("summary").click();
  // Le premier positionnement du menu donne le focus au champ de recherche.
  // Partir de la dernière option visible avant de tester la sortie par Tab.
  const last = picker.locator("[role=checkbox]").last();
  await last.waitFor({ state: "visible" });
  await last.focus();
  await last.and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Tab");
  if (await picker.evaluate((el) => el.open || el.contains(document.activeElement)))
    throw new Error("liste ouverte ou focus retenu après la dernière option");
});
await parcours(375, 667, "/app/catalogue", "catalogue · catégories pendant le filtrage par marque", async (page) => {
  let liberer;
  const attente = new Promise((ok) => { liberer = ok; });
  await page.route(/\.data(\?|$)/, async (route) => {
    await attente;
    await route.continue().catch(() => null);
  });
  await openFilters(page);
  const categories = page.locator('.brand-picker:has(input[name="famille"])');
  const search = categories.locator(".picker-search");
  try {
    await page.locator(".catalogue-filters .brand-picker summary").first().click();
    await page.locator(".brand-picker:has(input[name=marque]) [role=checkbox]").first().check();
    await categories.locator("summary").click();
    await search.fill("lam");
  } finally {
    liberer();
  }
  await page.waitForURL((u) => u.searchParams.has("marque"));
  await categories.locator(".picker-clear").click();
  await categories.locator("label:visible").first().waitFor();
});
await parcours(1440, 800, "/app/catalogue", "catalogue · ouvrir une fiche immédiatement après la frappe", async (page) => {
  await page.route(/\.data(\?|$)/, async (route) => {
    await new Promise((ok) => setTimeout(ok, 700));
    await route.continue().catch(() => null);
  });
  const first = page.locator('.catalogue-grid a[href^="/app/catalogue/"]').first();
  const href = await first.getAttribute("href");
  await page.locator('.catalogue-filters input[name="q"]').fill("l");
  await first.click();
  await page.waitForURL(base + href);
  await page.locator(".product-photo-open").waitFor();
});
for (const [w, height] of [[320, 568], [1280, 480]]) {
  await parcours(w, height, "/app/catalogue", "catalogue · saisie dans la liste ouverte vers le haut", async (page) => {
    await openFilters(page);
    const picker = page.locator('.catalogue-filters details:has(input[name="famille"])').first();
    await picker.locator("summary").click();
    const search = picker.locator(".picker-search");
    await search.click();
    const y = async () => (await search.boundingBox())?.y;
    const initial = await y();
    for (const key of [..."lampe", "ControlOrMeta+a", "Backspace"]) {
      await search.press(key);
      const current = await y();
      if (current === undefined || Math.abs(current - initial) > 2)
        throw new Error(`la recherche se déplace pendant la saisie (${initial} → ${current})`);
    }
  });
}
if (ouvert) await parcours(844, 390, "/app/quotes/:ouvert", "devis en paysage · première fiche du catalogue", async (page) => {
  await openCataloguePane(page);
  const first = page.locator(".catalogue-pane .catalogue-sheet").first();
  await first.scrollIntoViewIfNeeded();
  const box = await first.boundingBox();
  if (!box || box.y >= 390 || box.y + box.height <= 0)
    throw new Error("première fiche hors écran après défilement dans le catalogue");
  await first.click();
  await page.locator(".product-summary").waitFor({ state: "visible" });
});

await parcours(390, 690, "/app/catalogue", "catalogue · première carte après une recherche vide", async (page, row) => {
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const empty = (url) => url.searchParams.get("q") === "yyyyzzzz";
  await page.route(empty, async (route) => {
    await gate;
    await route.continue().catch(() => null);
  });
  const search = page.locator('.catalogue-filters input[name="q"]');
  let y;
  try {
    await Promise.all([page.waitForRequest((r) => empty(new URL(r.url()))), search.fill("yyyyzzzz")]);
    await page.mouse.move(230, 420);
    await page.mouse.wheel(0, 1200);
    await page.waitForFunction(() => window.scrollY > 1000);
    y = await scrollY(page);
  } finally {
    release();
  }
  await page.locator(".catalogue .empty-state a.button").click();
  const card = page.locator(".catalogue-card").first();
  await card.waitFor();
  await settle(page, 250);
  row.scroll = await scrollY(page) - y;
  const box = await card.boundingBox();
  if (!box || box.y < 64 || box.y + box.height > 610)
    throw new Error(`première carte masquée au retour au catalogue (y=${box?.y})`);
});

await parcours(1360, 768, "/app/catalogue", "catalogue · revenir au rayon courant pendant la recherche", async (page) => {
  const search = page.locator('.catalogue-filters input[name="q"]');
  const wave = (url) => url.searchParams.get("q") === "Wave";
  let release;
  const gate = new Promise((ok) => { release = ok; });
  await page.route(wave, async (route) => {
    await gate;
    await route.continue().catch(() => null);
  });
  try {
    await Promise.all([page.waitForRequest((r) => wave(new URL(r.url()))), search.fill("Wave")]);
    await page.locator('.catalogue-shelves a[aria-current="page"]').click();
    await settle(page, 350);
  } finally {
    release();
  }
  await settle(page, 250);
  if (await search.inputValue() || wave(new URL(page.url())))
    throw new Error("la recherche annulée est encore affichée");
  await openFilters(page);
  await page.locator(".catalogue-instock-toggle").click();
  await page.waitForURL((url) => url.searchParams.get("stock") === "1");
  if (wave(new URL(page.url()))) throw new Error("la recherche annulée est revenue avec le filtre de stock");
});
await parcours(1390, 800, "/app/catalogue", "catalogue · catégorie sélectionnée pendant le chargement des marques", async (page) => {
  await openFilters(page);
  const select = async (name, value) => {
    const input = page.locator(`.brand-picker:has(input[name="${name}"]) [role=checkbox][value="${value}"]`);
    await page.locator(`.brand-picker:has(input[name="${name}"]) summary`).click();
    await input.check();
    await page.keyboard.press("Escape");
    return input;
  };
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const brand = (url) => url.searchParams.has("marque") && !url.searchParams.has("famille");
  await page.route(brand, async (route) => {
    await gate;
    await route.continue().catch(() => null);
  });
  try {
    await Promise.all([page.waitForRequest((r) => brand(new URL(r.url()))), select("marque", "Serax")]);
    const category = await select("famille", "Canapés");
    await page.locator(".catalogue .empty-state").waitFor();
    if (!await category.count() || !await category.isChecked())
      throw new Error("la catégorie sélectionnée ne peut plus être décochée");
  } finally {
    release();
  }
  await page.locator('.catalogue-filters input[name="q"]').fill("A");
  await page.waitForURL((url) => url.searchParams.get("q") === "A");
  if (new URL(page.url()).searchParams.get("famille") !== "Canapés")
    throw new Error("la catégorie sélectionnée a disparu pendant la saisie");
});
await parcours(390, 780, "/app/catalogue?devis=aucun", "catalogue · rechercher pendant un changement de rayon", async (page) => {
  const shelf = page.locator('.catalogue-shelves a[href*="univers=luminaires"]');
  const search = page.locator('.catalogue-filters input[name="q"]');
  const lights = (url) => url.searchParams.get("univers") === "luminaires";
  let release;
  const gate = new Promise((ok) => { release = ok; });
  await page.route(lights, async (route) => {
    await gate;
    await route.continue().catch(() => null);
  });
  try {
    await Promise.all([page.waitForRequest((r) => lights(new URL(r.url()))), shelf.click()]);
    await page.waitForTimeout(150);
    await search.fill("Wave");
    await page.waitForTimeout(500);
  } finally {
    release();
  }
  await page.waitForURL((url) => url.searchParams.get("q") === "Wave");
  await settle(page, 250);
  const url = new URL(page.url());
  if (!lights(url) || url.searchParams.get("devis") !== "aucun" || await search.inputValue() !== "Wave" ||
      await shelf.getAttribute("aria-current") !== "page" || !await page.locator(".catalogue .empty-state").isVisible())
    throw new Error("la saisie a quitté le rayon demandé");
  if (!await search.evaluate((field) => field === document.activeElement))
    throw new Error("la saisie ne peut pas continuer dans le nouveau rayon");
  await page.goBack();
  await page.locator('.catalogue-filters input[name="univers"]').waitFor({ state: "detached" });
  if (await search.inputValue() || !await page.locator(".catalogue-card").first().isVisible())
    throw new Error("recherche encore affichée au retour au catalogue");
});

// Le rayon et les filtres doivent respecter le choix de parcourir sans devis.
await parcours(1440, 900, "/app/catalogue?devis=aucun", "catalogue · rayon et filtres sans devis", async (page) => {
  await page.locator('.catalogue-shelves a[href*="univers=luminaires"]').click();
  await page.locator('.catalogue-filters input[name="univers"][value="luminaires"]').waitFor({ state: "attached" });
  const search = page.locator('.catalogue-filters input[name="q"]');
  await search.fill("xxyz");
  await search.press("Enter");
  await page.waitForURL((u) => u.searchParams.get("q") === "xxyz");
  await page.locator("a.catalogue-reset:visible").first().click();
  await page.waitForURL((u) => !u.searchParams.get("q"));
  await page.waitForFunction(() => document.querySelector(".catalogue-filters input[name=q]")?.value === "", null, { timeout: 5000 });
  if (new URL(page.url()).searchParams.get("devis") !== "aucun" ||
      await page.locator(".dock-open").count()) throw new Error("devis réactivé ou recherche restée affichée");
  await page.locator(".catalogue-card:not(.is-group)").first().click();
  await page.locator(".breadcrumb a").first().click();
  await page.locator(".catalogue-card").first().waitFor();
  if (new URL(page.url()).searchParams.get("devis") !== "aucun" ||
      await page.locator('.dock-open, .catalogue-add-form input[name=quote]:not([value=aucun])').count())
    throw new Error("devis réactivé par le fil d’Ariane");
  await page.locator(".catalogue-add:enabled").first().waitFor();
});

// Une réponse pendant le défilement ne doit pas placer les champs sous la
// barre fixe du téléphone, même si la liste des devis devient vide.
await parcours(390, 680, "/app/devis", "devis · recherche accessible en défilant", async (page, row) => {
  const search = page.locator(".list-toolbar input[name=q]");
  let release;
  const gate = new Promise((ok) => { release = ok; });
  await page.route(/\.data\?/, async (route) => {
    await gate;
    await route.continue().catch(() => null);
  });
  let before;
  try {
    await search.fill("zzzz");
    await Promise.all([page.waitForRequest(/\.data\?/), search.press("Enter")]);
    await page.mouse.move(110, 390);
    await page.mouse.wheel(0, 380);
    await page.waitForFunction(() => window.scrollY > 100, null, { timeout: 5000 });
    before = await scrollY(page);
  } finally {
    release();
  }
  await page.locator(".list-card .empty-state").waitFor();
  row.scroll = await scrollY(page) - before;
  if (!await search.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2) === el;
  })) throw new Error("recherche masquée par la barre de navigation");
});

// Le clavier réduit l'espace disponible puis se referme sur une liste filtrée.
await parcours(390, 680, "/app/catalogue", "catalogue · clavier tactile et liste filtrée", async (page, row) => {
  await openFilters(page);
  const picker = page.locator(".brand-picker:has(input[name=famille])").first();
  await picker.locator("summary").tap();
  const search = picker.locator(".picker-search");
  await search.tap();
  await page.setViewportSize({ width: 390, height: 380 });
  await search.fill("Canap");
  await page.waitForTimeout(300);
  const position = async () => (await search.boundingBox()).y;
  const before = await position();
  const choice = picker.locator("label:not([hidden]) [role=checkbox]").first();
  await choice.tap();
  await page.setViewportSize({ width: 390, height: 680 });
  await settle(page, 300);
  if (!await choice.isChecked()) throw new Error("filtre non appliqué");
  row.scroll = Math.round((await position()) - before);
  await picker.locator(".picker-clear").tap();
  if (Math.abs((await position()) - before) > 2) throw new Error("champ déplacé à l’effacement");
});

await parcours(1350, 1060, "/app/catalogue", "catalogue · retour de fiche dans une fenêtre moins haute", async (page) => {
  await page.locator(".catalogue-results .voir-plus button").click();
  const card = page.locator(".catalogue-card").nth(15);
  // La hauteur de la rangée dépend des photos et des actions par produit.
  // Placer la carte en vue avant de vérifier son accessibilité puis le retour.
  await card.evaluate((a) => a.scrollIntoView({ block: "center", behavior: "instant" }));
  const href = await card.getAttribute("href");
  await checkCard(page, card, href);
  await card.click();
  await page.locator(".product-photo").waitFor();
  await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
  await page.setViewportSize({ width: 1350, height: 455 });
  await page.goBack();
  await card.waitFor();
  await checkCard(page, card, href);
});

if (ouvert) {
  for (const [w, h] of [[390, 844], [768, 1024], [900, 1440]]) {
    await parcours(w, h, "/app/quotes/:ouvert", "devis · retrouver le produit après rotation", async (page) => {
      await openCataloguePane(page);
      const pane = page.locator(".catalogue-pane");
      const list = pane.locator(".pane-scroll");
      await pane.locator(".catalogue-sheet").first().waitFor();
      // Sur téléphone, la rotation peut ramener le champ actif dans la
      // fenêtre au détriment de la carte en cours de lecture.
      if (w === 390) await pane.locator("input[name=q]").click();
      await list.evaluate((s, y) => s.scrollTo(0, y), w === 390 ? 2450 : 2300);
      await page.waitForTimeout(300);
      const initial = await list.evaluate((s) => s.scrollTop);
      const visible = () => list.evaluate((s) => {
        const top = Math.max(s.parentElement.getBoundingClientRect().top, s.getBoundingClientRect().top);
        return Array.from(s.querySelectorAll(".catalogue-item")).flatMap((card, index) => {
          const r = card.getBoundingClientRect();
          return r.bottom > top && r.top < innerHeight ? [index] : [];
        });
      });
      const [first] = await visible();
      if (!(first > 0)) throw new Error("défilement initial du catalogue impossible");
      for (const [width, height] of [[h, w], [w, h]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(300);
        const shown = await visible();
        if (!shown.includes(first) || (w === 390 && shown[0] !== first))
          throw new Error(`produit ${first + 1} perdu pendant la rotation, première carte ${shown[0] + 1}`);
      }
      if (Math.abs(await list.evaluate((s) => s.scrollTop) - initial) > 2)
        throw new Error("position de lecture perdue au retour en portrait");
    });
  }

  for (const w of [375, 1440]) {
    await parcours(w, 812, "/app/quotes/:ouvert", "devis · galerie, répartition puis annulation", async (page) => {
      const cards = page.locator(".room-tile");
      const all = page.locator(".room-current");
      const total = page.locator(".devis-sommaire-total");
      const before = await total.innerText();
      if (await all.getAttribute("data-filtered") !== "false" || await page.locator(".catalogue-pane").isVisible())
        throw new Error("une pièce ou le catalogue est imposé à l’ouverture");
      const count = await cards.count();
      if (await page.locator('.room-fold[aria-expanded="true"], .product-row:visible').count())
        throw new Error("une pièce est déjà dépliée à l’ouverture");
      const toggle = page.locator(".rooms-fold");
      await basculerPieces(toggle, true);
      await basculerPieces(toggle, false);
      await ouvrirGalerie(page);
      const products = await page.locator(".gallery-product:visible").count();
      if (!products) throw new Error("la galerie de produits est vide");
      if (count < 2) throw new Error("deux pièces attendues dans la démo");
      const room = cards.first();
      const name = await room.locator("strong").innerText();
      await room.press("Enter");
      await page.locator(".quote-lot:visible .gallery-product").first().waitFor();
      if (await page.locator(".quote-lot:visible").count() !== count)
        throw new Error("un clic sur la pièce a masqué le reste du projet");
      await filtrerPieces(page, 0);
      if (await page.locator(".quote-lot:visible").count() !== 1 ||
          await room.getAttribute("aria-controls") !== await page.locator(".quote-lot:visible").getAttribute("id"))
        throw new Error("la galerie ne correspond pas à la pièce choisie");

      await openCataloguePane(page);
      const pane = page.locator(".catalogue-pane");
      await pane.locator(".catalogue-add").first().click();
      const rooms = page.locator(".room-allocation");
      const selected = rooms.locator('label:has([aria-checked="true"])');
      await rooms.waitFor();
      if (await selected.count() !== 1 || await selected.first().innerText() !== name)
        throw new Error("la pièce ouverte n’est pas présélectionnée");
      await rooms.getByRole("checkbox").nth(2).click();
      if (await selected.count() !== 2) throw new Error("répartition multiple impossible");
      await page.keyboard.press("Escape");
      await rooms.waitFor({ state: "detached" });
      await pane.locator(".pane-close").click();
      await filtrerPieces(page, null, false);
      if (await page.locator(".gallery-product:visible").count() !== products || await cards.count() !== count || await total.innerText() !== before)
        throw new Error("annuler l’ajout a modifié le projet");
    });
  }

  await parcours(1280, 720, "/app/quotes/:ouvert", "devis · fermer les actions de la ligne disparue", async (page, row) => {
    const pane = page.locator(".quote-pane");
    await basculerPieces(pane.locator(".rooms-fold"), true);
    const actions = pane.locator(".product-row:visible .row-menu").first();
    const trigger = actions.locator('button[aria-haspopup="menu"]');
    await trigger.click();
    await page.getByRole("menu").waitFor();
    const start = await pane.evaluate((s) => s.scrollTop);
    await pane.evaluate((s) => s.scrollBy(0, 1600));
    await settle(page, 400);
    if (await pane.evaluate((s) => s.scrollTop) <= start + 300) throw new Error("défilement du devis insuffisant");
    await pane.evaluate((s, y) => s.scrollTo(0, y), start);
    await settle(page, 250);
    row.scroll = await pane.evaluate((s) => s.scrollTop) - start;
    if ((await trigger.getAttribute("aria-expanded")) === "true" || await page.getByRole("menu").isVisible()) throw new Error("le menu de la ligne recouvre de nouveau le devis");
  });

  for (const paginated of args.pagination ? [false, true] : [false]) {
    const step = paginated ? "devis · deux rotations après cinq pages de produits" : "devis · deux rotations successives de tablette";
    await parcours(1024, 1366, "/app/quotes/:ouvert", step, async (page) => {
      await openCataloguePane(page);
      const list = page.locator(".catalogue-pane .pane-scroll");
      const cards = list.locator(".catalogue-item");
      if (paginated) {
        for (const count of [8, 16, 24, 32]) {
          await cards.nth(count - 1).waitFor({ state: "attached" });
          await list.evaluate((s) => s.scrollTo(0, s.scrollHeight));
        }
        await cards.nth(33).waitFor({ state: "attached" });
      }
      const card = cards.nth(24);
      await card.waitFor();
      // La largeur réelle du volet détermine la rangée du 25e produit.
      await card.evaluate((el) => {
        const list = el.closest(".pane-scroll");
        list.scrollBy(0, el.getBoundingClientRect().top - list.getBoundingClientRect().top);
      });
      await settle(page, 300);
      const start = await card.boundingBox();
      if (!start || start.y < 0 || start.y + start.height > 1366) throw new Error("carte de départ hors écran");
      for (let i = 0; i < 2; i++) {
        await page.setViewportSize({ width: 1366, height: 1024 });
        await settle(page, 350);
        const wide = await card.boundingBox();
        if (!wide || wide.y < 0 || wide.y + wide.height > 1024) throw new Error("carte perdue en paysage");
        await page.setViewportSize({ width: 1024, height: 1366 });
        await settle(page, 350);
        const end = await card.boundingBox();
        if (!end || Math.abs(end.y - start.y) > 2)
          throw new Error(`carte déplacée à la rotation ${i + 1} (${start.y} → ${end?.y})`);
      }
    }, paginated ? args.pagination : base);
  }

  await parcours(1024, 720, "/app/quotes/:ouvert", "devis · filtrage dans le volet défilant", async (page, row) => {
    await openCataloguePane(page);
    const pane = page.locator(".catalogue-pane");
    const picker = pane.locator(".brand-picker:has(input[name=famille])");
    const button = picker.locator("summary");
    await button.evaluate((el) => el.closest(".catalogue-pane").scrollBy(0, el.getBoundingClientRect().top - 94));
    const position = () => pane.evaluate((el) => el.scrollTop);
    const initial = await position();
    await button.click();
    const choice = picker.locator("[role=checkbox]").last();
    const value = await choice.getAttribute("value");
    if (!value) throw new Error("valeur de catégorie absente");
    const loaded = page.waitForResponse((response) =>
      new URL(response.url()).searchParams.get("famille") === value && response.ok(),
      { timeout: 8000 },
    );
    await choice.check();
    await loaded;
    await settle(page, 350);
    const filtered = await position();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    row.scroll = Math.max(Math.abs(filtered - initial), Math.abs(await position() - initial));
    if (initial <= 0 || await picker.evaluate((el) => el.open)) throw new Error("défilement ou fermeture impossible");
  });

  for (const w of [390, 1440]) {
    await parcours(w, 844, "/app/quotes/:ouvert", "devis · aperçu du produit pendant le chargement", async (page, row) => {
      await openCataloguePane(page);
      let release;
      const gate = new Promise((ok) => { release = ok; });
      await page.route(/\/app\/catalog\?kind=info/, async (route) => {
        await gate;
        await route.continue().catch(() => null);
      });
      const positions = () => page.locator(".product-summary-photo, .product-summary-add").evaluateAll((els) =>
        els.flatMap((e) => {
          const { x, y, width, height } = e.getBoundingClientRect();
          return [x, y, width, height];
        }),
      );
      let initial;
      try {
        await page.locator(".catalogue-pane .catalogue-item:has(.catalogue-sheet) .catalogue-photo").first().click();
        await page.locator(".product-summary [role=status]").waitFor();
        await page.getByRole("dialog")
          .and(page.locator('.product-summary-dialog[data-state="open"]'))
          .filter({ has: page.locator(".product-summary") })
          .evaluate((d) => Promise.allSettled(d.getAnimations().map((a) => a.finished)));
        await page.waitForTimeout(700);
        initial = await positions();
        await take(page);
      } finally {
        release();
      }
      await page.locator(".product-summary-more").waitFor();
      const after = await positions();
      if (initial.length !== 8 || after.length !== 8 || after.some((n, i) => Math.abs(n - initial[i]) > 2))
        throw new Error("la photo ou l’ajout au devis bouge à l’arrivée des détails");
      const shifts = await take(page);
      row.cls = sum(shifts, true);
      row.top = top(shifts);
      const [product] = await Promise.all([page.waitForEvent("popup"), page.locator(".product-summary-more").click()]);
      try {
        product.setDefaultTimeout(8000);
        if (await product.locator('select[name="quote"]').inputValue() !== String(ouvert) ||
            new URL(product.url()).searchParams.get("devis") !== String(ouvert))
          throw new Error("la fiche complète ne reprend pas le devis ouvert");
      } finally {
        await product.close();
      }
    });
  }
}

if (pages.includes("/app/catalogue") && fiche) {
  for (const w of [390, 1440]) {
    await parcours(w, 844, "/app/catalogue", "catalogue · deux retours à la même carte", async (page, row) => {
      const cards = page.locator(".catalogue-grid .catalogue-card");
      const preview = page.locator(".catalogue-results .voir-plus button");

      if (await preview.isVisible()) await preview.click();

      while (await cards.count() < 30 && await page.locator(".catalogue-more").count()) {
        const n = await cards.count();
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await cards.nth(n).waitFor({ state: "attached" });
      }
      const card = cards.nth(Math.min(30, await cards.count()) - 1);
      await card.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      const y = await scrollY(page);
      const href = await card.getAttribute("href");
      const topBefore = (await card.boundingBox()).y;
      for (let i = 0; i < 2; i++) {
        await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
        await card.click();
        await page.locator(".product-photo").waitFor();
        await page.waitForFunction(() => !document.documentElement.matches(":active-view-transition"));
        await page.goBack();
        await page.locator(".catalogue-grid").waitFor();
        const after = await card.boundingBox();
        if (!after || await card.getAttribute("href") !== href || Math.abs(after.y - topBefore) > 2)
          throw new Error(`carte déplacée ou perdue au retour ${i + 1} (${topBefore} → ${after?.y})`);
        row.scroll = Math.max(row.scroll ?? 0, Math.abs(await scrollY(page) - y));
      }
    });
  }
}

// À 320 px, retarder les feuilles ensemble pour détecter le tout premier
// rendu du nom long, avant même que les commandes soient interactives.
// Aux autres largeurs, retenir les polices du sommaire et du prix.
for (const [w, path, premiereImage = false] of [
  [320, "/app/quotes/:devis", true],
  [375, "/app/quotes/:devis"],
  [820, "/app/quotes/:devis"],
  [1440, "/app/catalogue/:fiche"],
]) {
  if (!pages.includes(path)) continue;
  const page = await browser.newPage({
    locale, viewport: { width: w, height: premiereImage ? 780 : 820 },
    isMobile: premiereImage, hasTouch: premiereImage,
  });
  await page.addInitScript(INIT);
  let requests = 0;
  await page.route(premiereImage ? /\.css(?:\?|$)/ : /\.woff2$/, async (route) => {
    requests++;
    await new Promise((resolve) => setTimeout(resolve, premiereImage ? 200 : 1400));
    await route.continue().catch(() => null);
  });
  const response = await page.goto(base + fill(path));
  await settle(page, 350);
  const shifts = await take(page);
  note({
    w, kind: "chargement", what: path + (premiereImage ? " · titre long, CSS lent" : " · polices lentes"),
    status: response?.status() ?? 0, cls: sum(shifts, premiereImage), moved: moved(shifts, premiereImage), top: top(shifts),
    unusable: requests ? "" : "aucune ressource retardée",
  });
  await page.close();
}
await browser.close();
writeFileSync(`${out}/cls.json`, JSON.stringify(rows, null, 2));
const bad = rows.filter((r) => defects(r).length);
const total = (k) =>
  rows.filter((r) => r.kind === k && !r.volet).reduce((a, r) => a + (r.cls ?? 0), 0);
console.log(
  `\n${rows.length} contrôles dont ${rows.filter((r) => r.cls != null).length} mesures de stabilité, ${bad.length} défauts, ${rows.filter((r) => r.volet).length} volets dépliants mis à part (sauts ${rows
    .filter((r) => r.volet)
    .reduce((a, r) => a + (r.cls ?? 0), 0)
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
