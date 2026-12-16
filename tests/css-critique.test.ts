import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Logo } from "../app/components/Logo";

// Feuille critique (constat 19) : copie de règles de ensemble.css, générée par
// scripts/css-critique.mjs. Relecture du 15/12/2026 : rien ne disait qu'elle
// avait vieilli. Une classe qu'elle habille doit encore exister dans la
// feuille complète et dans le code de l'écran.

const styles = new URL("../app/styles/", import.meta.url);
const sansCommentaires = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function feuille(nom: string, vues = new Set<string>()): string {
  if (vues.has(nom)) return "";
  vues.add(nom);
  const css = sansCommentaires(readFileSync(new URL(nom, styles), "utf8"));
  return css.replace(/@import\s+"\.\/([\w-]+\.css)"\s*;/g, (_, f: string) => feuille(f, vues));
}

test("logo : la taille et la position restent stables au chargement des pages publiques", async (t) => {
  const browser = await chromium.launch().catch((error) => {
    if (!process.env.CI && /Executable doesn't exist/.test(error.message)) return null;
    throw error;
  });
  if (!browser) return t.skip("pas de navigateur Playwright sur cette machine");
  t.after(() => browser.close());
  const page = await browser.newPage();
  const logo = `<p class="auth-brand">${renderToStaticMarkup(createElement(Logo))}</p>`;
  await page.setContent(`<!doctype html>
    <main class="auth-page"><form class="auth-card">${logo}</form></main>
    <header class="ref-landing-head">${logo}</header>
    <main class="auth-page terms-page"><article class="auth-card terms-card">${logo}</article></main>`);
  const mesures = () => page.locator(".mk-logo-mark").evaluateAll((logos) =>
    logos.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, taille: [Math.round(width), height] };
    }),
  );
  for (const { taille } of await mesures()) assert.deepEqual(taille, [68, 18], "sans aucune feuille");
  await page.addStyleTag({ content: feuille("critique.css") });
  const premier = await mesures();
  assert.deepEqual(premier.map((m) => m.taille), [[83, 22], [68, 18], [83, 22]], "connexion, inscription et pages légales");
  await page.addStyleTag({ content: feuille("ensemble-entree.css") });
  assert.deepEqual(await mesures(), premier);
});

/** Classes des sélecteurs (hors valeurs : url(…), nombres décimaux). */
function classes(css: string): Set<string> {
  const out = new Set<string>();
  for (const [, selecteurs] of css.matchAll(/([^{}@;]+)\{/g))
    for (const [, c] of selecteurs.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) out.add(c);
  return out;
}

function code(dir: string): string {
  return readdirSync(dir)
    .flatMap((f) => {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) return f === "styles" ? [] : [code(p)];
      return /\.(tsx?|mjs)$/.test(f) ? [readFileSync(p, "utf8")] : [];
    })
    .join("\n");
}

test("feuille critique : chaque classe existe encore dans ensemble.css", () => {
  const critique = classes(sansCommentaires(readFileSync(new URL("critique.css", styles), "utf8")));
  const complete = classes(feuille("ensemble.css"));
  const absentes = [...critique].filter((c) => !complete.has(c));
  assert.deepEqual(absentes, [], "Relancer scripts/css-critique.mjs (mode d'emploi en tête du fichier).");
});

test("feuille critique : chaque classe sert encore dans le code", () => {
  // Une classe citée dans :not(…) n'habille rien.
  const sansNot = sansCommentaires(readFileSync(new URL("critique.css", styles), "utf8")).replace(
    /:not\((?:[^()]|\([^()]*\))*\)/g,
    "",
  );
  const src = code(new URL("../app/", import.meta.url).pathname);
  // Classe écrite en entier, ou composée : `mat-${m}` pour .mat-lin.
  const sert = (c: string) =>
    new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(src) ||
    (c.includes("-") && src.includes(`${c.slice(0, c.lastIndexOf("-"))}-\${`));
  const absentes = [...classes(sansNot)].filter((c) => !sert(c));
  assert.deepEqual(absentes, [], "Relancer scripts/css-critique.mjs (mode d'emploi en tête du fichier).");
});
