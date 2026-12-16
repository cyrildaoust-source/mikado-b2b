// Feuille critique (constat 19, 15/12/2026) : les règles de ensemble.css qui
// habillent le premier écran de l'outil, de l'inscription et de la page client,
// à 1 440, 390 et 300 px. root.tsx la met en ligne dans chaque page ; la
// feuille complète arrive ensuite sans bloquer l'affichage et a le dernier mot.
//
// À relancer quand l'en-tête, la grille de base ou les pages d'entrée changent :
//   npx react-router build && (serveur de démo, voir CLAUDE.md) &
//   node scripts/css-critique.mjs http://localhost:3000 /d/<jeton d'un lien client>
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";

const [origin = "http://localhost:3000", ...extra] = process.argv.slice(2);
const pages = ["/app", "/inscription", "/connexion", "/conditions", "/mentions-legales", ...extra];
const widths = [1440, 390, 300];

// États qui n'existent pas au premier rendu : on les retire du sélecteur pour
// savoir si l'élément est là.
const DYNAMIC =
  /::?(before|after|placeholder|marker|selection|backdrop|first-letter|first-line|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)|:(hover|focus-visible|focus-within|focus|active|visited|checked|disabled|enabled|empty|target|invalid|valid|placeholder-shown|user-invalid|popover-open|modal|autofill)\b/g;

function collect(dynamic) {
  const re = new RegExp(dynamic.source, "g");
  const sheet = [...document.styleSheets].find((s) => /\/ensemble[-.]/.test(s.href || ""));
  // Une ancienne copie en ligne peut fausser les mesures de la nouvelle.
  const previous = document.getElementById("critique")?.sheet;
  if (previous) previous.disabled = true;
  const kept = [];
  const visible = (el) => {
    if (el === document.documentElement || el === document.body) return true;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0;
  };
  const matches = (selector) => {
    // Le tiroir se charge avec navigation.css. Seule la barre est visible au départ.
    if (/\.(menu-open|nav-sub-opening)\b/.test(selector)) return false;
    if (/pro-nav|\.dash-head/.test(selector)) return true;
    for (const part of selector.split(/,(?![^(]*\))/)) {
      const plain = part.replace(re, "").trim() || "*";
      try {
        if ([...document.querySelectorAll(plain)].some(visible)) return true;
      } catch {
        // Sélecteur que querySelectorAll ne lit pas : la règle reste dehors.
      }
    }
    return false;
  };
  const walk = (rules, path) => {
    [...rules].forEach((r, i) => {
      const at = [...path, i].join(".");
      if (r instanceof CSSStyleRule) {
        // Déjà importés en tête de la feuille, pour que /mark reste la seule source.
        if (r.selectorText === ":root" && (r.style.getPropertyValue("--paper") || r.style.getPropertyValue("--bouton-principal-fond"))) return;
        if (matches(r.selectorText)) kept.push(at);
      } else if (r instanceof CSSMediaRule || r instanceof CSSSupportsRule || r.constructor.name === "CSSContainerRule") {
        walk(r.cssRules, [...path, i]);
      } else if (r.constructor.name === "CSSPropertyRule") kept.push(at);
    });
  };
  walk(sheet.cssRules, []);
  return { href: sheet.href, kept };
}

function serialize(keptList) {
  const kept = new Set(keptList);
  const sheet = [...document.styleSheets].find((s) => /\/ensemble[-.]/.test(s.href || ""));
  const out = (rules, path) =>
    [...rules]
      .flatMap((r, i) => {
        const at = [...path, i].join(".");
        if (r.cssRules && !(r instanceof CSSStyleRule)) {
          const inner = out(r.cssRules, [...path, i]);
          if (!inner) return [];
          const head = r.cssText.slice(0, r.cssText.indexOf("{")).trim();
          return [`${head} {\n${inner}\n}`];
        }
        return kept.has(at) && r.cssText ? [r.cssText] : [];
      })
      .join("\n");
  return out(sheet.cssRules, []);
}

const browser = await chromium.launch();
const all = new Set();
let full = null;
for (const width of widths) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  for (const path of pages) {
    await page.goto(origin + path, { waitUntil: "networkidle" });
    // Même feuille partout (la complète) pour que les chemins des règles se comparent.
    const href = await page.evaluate(() =>
      [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href).find((h) => /\/ensemble[-.]/.test(h)),
    );
    if (!full && path === "/app") full = href;
    if (href !== full)
      await page.evaluate((h) => {
        for (const l of document.querySelectorAll('link[rel="stylesheet"]')) if (/\/ensemble[-.]/.test(l.href)) l.href = h;
      }, full);
    await page.waitForFunction((h) => [...document.styleSheets].some((s) => s.href === h && s.cssRules.length), full);
    const { kept } = await page.evaluate(collect, DYNAMIC);
    kept.forEach((k) => all.add(k));
  }
  await context.close();
}
const page = await browser.newPage();
await page.goto(origin + "/app", { waitUntil: "networkidle" });
// CSSOM explicite l’unité des marges nulles. Rétablir la notation des feuilles source.
const css = (await page.evaluate(serialize, [...all])).replaceAll("margin: 0px;", "margin: 0;");
await browser.close();

const header = `/*
 * Feuille critique, générée par scripts/css-critique.mjs (constat 19) : ne
 * pas modifier à la main. Copie des règles de ensemble.css qui habillent le
 * premier écran ; la feuille complète, chargée ensuite, a le dernier mot.
 */
@import "@fontsource/inter/latin-400.css";
@import "@fontsource/inter/latin-500.css";
@import "@fontsource/inter/latin-600.css";
@import "./jetons.css";
@import "./regles.css";
`;
writeFileSync(new URL("../app/styles/critique.css", import.meta.url), `${header}${css}\n`);
console.log(`${all.size} règles, ${css.length} caractères`);
