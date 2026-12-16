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
const pages = ["/inscription", "/connexion", "/conditions", "/mentions-legales", ...extra];
const widths = [1440, 390, 300];

// États qui n'existent pas au premier rendu : on les retire du sélecteur pour
// savoir si l'élément est là.
const DYNAMIC =
  /::?(before|after|placeholder|marker|selection|backdrop|first-letter|first-line|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)|:(hover|focus-visible|focus-within|focus|active|visited|checked|disabled|enabled|empty|target|invalid|valid|placeholder-shown|user-invalid|popover-open|modal|autofill)\b/g;

function collect({ dynamic, href }) {
  const re = new RegExp(dynamic.source, "g");
  const previous = document.getElementById("critique")?.sheet;
  if (previous) previous.disabled = true;
  const sheet = [...document.styleSheets].find((s) => s.href === href);
  const layer = [...sheet.cssRules].find((r) => r instanceof CSSLayerBlockRule && r.name === "mikado");
  const kept = [];
  const visible = (el) => {
    if (el === document.documentElement || el === document.body) return true;
    const r = el.getBoundingClientRect();
    return r.top < innerHeight && r.bottom >= 0;
  };
  const matches = (selector) => {
    // Le menu « Menu » s'ouvre sans JavaScript : ses règles viennent toutes.
    if (selector.includes(".menu-open")) return false;
    if (/pro-nav|\.cp-|\.is-admin/.test(selector)) return true;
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
        if (r.selectorText === ":root" && Array.from(r.style).some((prop) => /^--(couleur-|bouton-|mikado-ring$)/.test(prop))) return;
        if (matches(r.selectorText)) kept.push(at);
      } else if (r instanceof CSSMediaRule || r instanceof CSSSupportsRule || r.constructor.name === "CSSContainerRule") {
        walk(r.cssRules, [...path, i]);
      } else if (r.constructor.name === "CSSPropertyRule") kept.push(at);
    });
  };
  walk(layer.cssRules, []);
  return kept;
}

function serialize({ keptList, href }) {
  const kept = new Set(keptList);
  const sheet = [...document.styleSheets].find((s) => s.href === href);
  const layer = [...sheet.cssRules].find((r) => r instanceof CSSLayerBlockRule && r.name === "mikado");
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
  return out(layer.cssRules, []).replaceAll("margin: 0px;", "margin: 0;").replaceAll("rgba(0, 0, 0, 0)", "transparent");
}

const browser = await chromium.launch();
const all = new Set();
const stylesheet = /\/racine(?:-[^/]+)?\.css(?:\?.*)?$/;
let full;
let css;
for (const width of widths) {
  const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width, height: 900 } });
  await page.route(stylesheet, async (route) => {
    full ??= await (await route.fetch()).text();
    await route.fulfill({ contentType: "text/css", body: full });
  });
  for (const path of pages) {
    const response = await page.goto(origin + path, { waitUntil: "load", timeout: 90000 });
    if (!response.ok()) throw new Error(path + " HTTP " + response.status());
    const href = await page.evaluate((pattern) =>
      [...document.styleSheets].map((s) => s.href).find((url) => url && pattern.test(url)), stylesheet);
    if (!href) throw new Error("Feuille de style absente sur " + path);
    const kept = await page.evaluate(collect, { dynamic: DYNAMIC, href });
    kept.forEach((k) => all.add(k));
    if (width === widths.at(-1) && path === pages.at(-1))
      css = await page.evaluate(serialize, { keptList: [...all], href });
  }
  await page.close();
}
await browser.close();
css = css.replaceAll("margin: 0px;", "margin: 0;").replaceAll("border-radius: 0px;", "border-radius: 0;");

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
