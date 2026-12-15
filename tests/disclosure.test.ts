import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// En-têtes repliables (Cyril, 14/12/2026 : « why is there an hover there? »).
// L'en-tête « Accès au lieu de livraison » prenait un bloc gris au survol, plus
// haut que son texte et décalé de 8 px à gauche des champs : il héritait de la
// règle des petits dépliants. Un en-tête repliable est du texte : le survol
// fonce le texte, il ne pose ni fond ni marge négative. Seuls les menus qui
// ont l'allure d'un bouton (bordure, fond blanc) changent de fond au survol.
const dir = new URL("../app/styles/", import.meta.url);
const sheets = readdirSync(dir).filter((f) => f.endsWith(".css"));

// Menus en forme de bouton : le fond au survol fait partie du bouton.
const MENUS = /\.(action-menu|brand-picker|dock-pick|price-menu|price-view-menu|account-menu|cn-icon|cn-tool|button)\b|summary\.button/;

type Rule = { sheet: string; selector: string; body: string };
function rules(): Rule[] {
  const out: Rule[] = [];
  for (const sheet of sheets) {
    const css = readFileSync(new URL(sheet, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{};]+)\{([^{}]*)\}/g))
      for (const selector of m[1].split(",")) out.push({ sheet, selector: selector.trim(), body: m[2] });
  }
  return out;
}

// Le sélecteur vise l'en-tête lui-même (summary en dernier), pas un enfant.
const onSummary = (s: string) => /summary(\.[\w-]+)*(:[\w-]+|\[[^\]]+\])*$/.test(s);

test("en-tête repliable : pas de fond au survol hors menus en forme de bouton", () => {
  const fautes = rules()
    .filter((r) => onSummary(r.selector) && /:hover/.test(r.selector) && !MENUS.test(r.selector))
    .filter((r) => /(^|;)\s*background(-color)?\s*:\s*(?!\s|none|transparent)/.test(r.body))
    .map((r) => `${r.sheet} : ${r.selector}`);
  assert.deepEqual(fautes, [], "Un en-tête repliable change de fond au survol : utiliser <Disclosure> (disclosure.css).");
});

test("en-tête repliable : pas de marge négative qui le fait déborder des champs", () => {
  const fautes = rules()
    .filter((r) => onSummary(r.selector) && !MENUS.test(r.selector))
    // Négative : « -8px » écrit tel quel, ou un jeton --espace-moins-8.
    .filter((r) => /(^|;)\s*margin(-left|-inline|-inline-start)?\s*:[^;]*((?<![\w-])-\d|-moins-)/.test(r.body))
    .map((r) => `${r.sheet} : ${r.selector}`);
  assert.deepEqual(fautes, [], "Un en-tête repliable sort de la colonne des champs.");
});

test("le bloc repliable commun est chargé par l'outil pro", () => {
  const ensemble = readFileSync(new URL("ensemble.css", dir), "utf8");
  assert.match(ensemble, /@import "\.\/disclosure\.css";/);
});

test("accès au lieu de livraison : ce qui manque n'est écrit qu'une fois", () => {
  const src = readFileSync(new URL("../app/components/quote/PaymentTerms.tsx", import.meta.url), "utf8");
  const access = src.slice(src.indexOf("function AccessFields"));
  assert.equal(access.match(/À préciser/g)?.length, 1);
  assert.match(access, /<Disclosure/);
});
