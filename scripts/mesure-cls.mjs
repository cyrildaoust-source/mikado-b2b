// Mesure des sauts de mise en page côté architecte, page par page et
// interaction par interaction.
//
//   node scripts/mesure-cls.mjs [--base http://localhost:3001] [--largeurs 390,820,1200,1440]
//                               [--sortie /tmp/cls] [--pages /app,/app/quotes/:devis]
//
// Le serveur tourne en démo architecte (voir scripts/controle-visuel-complet.sh).
// --pages prend les chemins tels qu'ils sont écrits dans PAGES, gabarits compris
// (/app/catalogue/:fiche, /app/quotes/:devis).
//
// Trois mesures :
//   chargement   somme des layout-shift qui ne suivent pas un clic, page chargée
//                (somme simple, sans les fenêtres de session du CLS des Web Vitals :
//                elle est donc au moins égale au CLS)
//   navigation   sauts pendant un passage d'une page à l'autre par le menu, clic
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
const out = args.sortie ?? "/tmp/cls";
mkdirSync(out, { recursive: true });
// 1200 : juste au-dessus du passage à la barre latérale (1181 px).
const WIDTHS = (args.largeurs ?? "390,820,1200,1440").split(",").map(Number);
const SEUIL = 0.01;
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
const COMMANDES = "select, details > summary, [role=combobox]";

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
  await p.close();
}
// Sans fiche ni devis, la moitié des mesures manquerait sans le dire.
if (!args.pages && (!fiche || !devis)) {
  console.error(
    `Démo incomplète : ${!fiche ? "aucune fiche au catalogue" : ""} ${!devis ? "aucun devis" : ""}`.trim(),
  );
  process.exit(2);
}
const fill = (p) =>
  p.replace(":fiche", fiche ?? "").replace(":devis", devis ?? "");
const only = args.pages ? args.pages.split(",") : null;
const pages = PAGES.filter((p) => !only || only.includes(p)).filter(
  (p) => !(p.includes(":fiche") && !fiche) && !(p.includes(":devis") && !devis),
);

const rows = [];
const defects = (r) => {
  if (r.volet) return [];
  const d = [];
  if (r.cls > SEUIL) d.push(`saut ${r.cls.toFixed(4)}`);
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
    e.parentElement.matches(".brand-picker")
      ? e.parentElement.querySelector("input[type=checkbox]")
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
    viewport: { width: w, height: w < 700 ? 780 : w < 1100 ? 1000 : 900 },
    deviceScaleFactor: 1,
    hasTouch: w < 1024,
    isMobile: w < 1024,
  });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  const open = async (raw) => {
    const res = await page
      .goto(base + fill(raw), { waitUntil: "load" })
      .catch(() => null);
    await settle(page);
    return res?.status() ?? 0;
  };

  // 1. Chargement de chaque page.
  for (const raw of pages) {
    const status = await open(raw);
    await page.waitForTimeout(600);
    const s = await take(page);
    note({
      w,
      kind: "chargement",
      what: raw,
      status,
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
      const tag = await h.evaluate((e) => e.tagName.toLowerCase());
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
