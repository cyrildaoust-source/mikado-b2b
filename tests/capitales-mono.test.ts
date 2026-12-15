import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Constat 27 (audit du 14/12/2026) : ni capitales forcées ni police mono dans
// l'outil, hors logo. Un surtitre en petites capitales revient vite : ce test
// le refuse dans les feuilles de style et dans les styles écrits dans le code.

/** Exceptions justifiées : « fichier|sélecteur » → raison. */
const EXCEPTIONS: Record<string, string> = {
  "app/styles/studio.css|.pro-nav .pro-brand .mk-wordmark, .pro-app:has(.quote-workspace) .pro-brand .mk-wordmark": "logo MIKADO PRO",
  "app/styles/critique.css|.pro-nav .pro-brand .mk-wordmark, .pro-app:has(.quote-workspace) .pro-brand .mk-wordmark": "logo MIKADO PRO (copie de la feuille critique)",
  "app/styles/finition-ui.css|.auth-card .auth-brand": "logo des pages publiques, à côté du carré « M »",
  "app/styles/finition-pages.css|.presentation-mark": "logo du mode présentation (Cyril, 07/12/2026 : code gardé tel quel)",
  "app/services/mail-layout.server.ts|style": "nom de l'expéditeur en tête d'e-mail, en logo",
};
/** Feuilles gardées entières : PDF de présentation et mode présentation (Cyril, 07/12/2026). */
const KEPT_FILES = new Set(["app/styles/presentations.css"]);

/**
 * Capitales forcées encore présentes hors du lot C (accueil, marques,
 * accessibilité) : écrans d'autres lots (devis, fiche produit, compte). La
 * liste ne doit que raccourcir : retirer la ligne avec la règle.
 */
const TO_REMOVE = new Set([
  "app/styles/charte.css|.product-row .field-label, .product-row > .line-amount > span:first-child",
  "app/styles/charte.css|.spec-dims h3, .spec-docs h3, .spec-cards .spec-group h3",
  "app/styles/charte.css|.product-summary-vendor",
  "app/styles/studio.css|.quote-lot .line-head",
  "app/styles/studio.css|.quote-lot label, .product-row label, .option-fields label",
  "app/styles/studio.css|.price-menu-title",
  "app/styles/studio.css|.account-page h2",
  "app/styles/ecrans.css|.brand-picker-list .picker-group",
  "app/styles/outil.css|.product-vendor",
  "app/styles/outil.css|.spec-group h3",
  "app/styles/outil.css|.quote-panel h3",
  "app/styles/outil.css|.drop-panel h3",
]);

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(f) ? [p] : [];
  });
}

/** Chaque déclaration trouvée, avec le sélecteur de sa règle. */
function declarations(css: string, pattern: RegExp) {
  const out: { selector: string; text: string }[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  for (const m of clean.matchAll(pattern)) {
    const before = clean.slice(0, m.index);
    const open = before.lastIndexOf("{");
    const start = Math.max(before.lastIndexOf("}", open), before.lastIndexOf("{", open - 1), before.lastIndexOf(";", open));
    const selector = before.slice(start + 1, open).trim().replace(/\s+/g, " ");
    out.push({ selector, text: m[0] });
  }
  return out;
}

const UPPER = /text-transform\s*:\s*uppercase|font-variant(?:-caps)?\s*:\s*(?:all-)?small-caps/g;
const MONO = /monospace|var\(--mono\)|--mono\s*:/g;

test("constat 27 : pas de capitales forcées dans les feuilles, hors logo", () => {
  const found: string[] = [];
  for (const f of files("app/styles", /\.css$/)) {
    if (KEPT_FILES.has(f)) continue;
    for (const d of declarations(readFileSync(f, "utf8"), UPPER)) {
      // « Lundi » : seule la première lettre, c'est la casse d'une phrase.
      if (d.selector.includes("::first-letter")) continue;
      const key = `${f}|${d.selector}`;
      if (!(key in EXCEPTIONS) && !TO_REMOVE.has(key)) found.push(key);
    }
  }
  assert.deepEqual(found, [], "Capitales forcées : écrire le texte en casse normale.");
});

test("constat 27 : pas de police mono dans l'outil", () => {
  const found: string[] = [];
  for (const f of files("app/styles", /\.css$/))
    for (const d of declarations(readFileSync(f, "utf8"), MONO)) found.push(`${f}|${d.selector}`);
  assert.deepEqual(found, []);
});

test("constat 27 : pas de capitales forcées ni de mono dans les styles écrits dans le code", () => {
  const found: string[] = [];
  for (const f of files("app", /\.(ts|tsx)$/)) {
    const src = readFileSync(f, "utf8");
    const hits = [
      ...src.matchAll(/text-transform\s*:\s*uppercase|textTransform\s*:\s*["']uppercase|monospace/g),
    ];
    if (hits.length && !(`${f}|style` in EXCEPTIONS)) found.push(f);
  }
  assert.deepEqual(found, []);
});
