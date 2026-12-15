import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COULEUR_TAILWIND,
  controler,
  estTailwind,
} from "../scripts/design-system/controle.mjs";
import {
  formesInterdites,
  valeursEnDur,
} from "../scripts/design-system/regles.mjs";

type Violation = {
  fichier: string;
  ligne: number;
  regle: string;
  detail: string;
};
const familles = (prop: string, valeur: string) => {
  const trouvees: { famille: string; valeur: string }[] = valeursEnDur(prop, valeur);
  return trouvees.map((v) => `${v.famille}:${v.valeur}`);
};
const formes = (selector: string, prop: string, value: string) => {
  const trouvees: string[] = formesInterdites({ selector, prop, value });
  return trouvees.length;
};

test("design system : zéro violation dans le dépôt (Cyril, 14/12/2026 : aucune exception)", () => {
  const v: Violation[] = controler();
  assert.deepEqual(
    v.map((x) => `${x.fichier}:${x.ligne} [${x.regle}] ${x.detail}`),
    [],
  );
});

test("design system : une valeur en dur est reconnue, un jeton ne l'est pas", () => {
  assert.deepEqual(familles("padding", "12px 8px"), [
    "espace:12px",
    "espace:8px",
  ]);
  assert.deepEqual(familles("padding", "var(--espace-12) 0"), []);
  assert.deepEqual(familles("color", "#fff"), ["couleur:#fff"]);
  assert.deepEqual(familles("color", "white"), ["couleur:white"]);
  assert.deepEqual(familles("background", "rgba(0, 0, 0, 0.4)"), [
    "couleur:rgba(0, 0, 0, 0.4)",
  ]);
  assert.deepEqual(familles("font-size", "13px"), ["texte:13px"]);
  assert.deepEqual(familles("border-radius", "999px"), ["rayon:999px"]);
  assert.deepEqual(familles("z-index", "20"), ["plan:20"]);
  assert.deepEqual(familles("transition", "opacity 120ms ease"), [
    "duree:120ms",
  ]);
  assert.deepEqual(familles("box-shadow", "0 1px 2px rgba(0, 0, 0, 0.1)"), [
    "ombre:0 1px 2px rgba(0, 0, 0, 0.1)",
  ]);
  assert.deepEqual(familles("--control", "36px"), ["taille:36px"]);
  assert.deepEqual(familles("--t-title", "22px"), ["texte:22px"]);
});

test("design system : ce qui n'est pas une valeur de design passe", () => {
  for (const [p, v] of [
    ["width", "100%"],
    ["flex", "1 1 0"],
    ["grid-template-columns", "repeat(3, minmax(0, 1fr))"],
    ["margin", "0 auto"],
    ["color", "currentColor"],
    ["width", "calc(100% - var(--espace-12) * 2)"],
    ["background", 'url("/x.png") no-repeat'],
    ["aspect-ratio", "4 / 3"],
  ])
    assert.deepEqual(familles(p, v), [], `${p}: ${v}`);
});

test("design system : mono, surtitres et titres bicolores refusés", () => {
  assert.equal(formes(".ref", "font-family", "ui-monospace, monospace"), 1);
  assert.equal(formes(".label", "text-transform", "uppercase"), 1);
  assert.equal(formes(".date::first-letter", "text-transform", "uppercase"), 0);
  assert.equal(formes(".eyebrow", "color", "var(--ink-3)"), 1);
  assert.equal(formes("h1 em", "color", "var(--mikado)"), 1);
  assert.equal(formes("h1", "color", "var(--ink)"), 0);
});

test("shadcn : classes Tailwind reconnues, couleurs hors thème refusées", () => {
  for (const c of ["h-9", "rounded-md", "bg-primary", "hover:bg-primary/90", "text-muted-foreground", "border-input", "data-[state=open]:animate-in"])
    assert.ok(estTailwind(c), c);
  for (const c of ["list-card", "text-button", "row-actions"])
    assert.ok(!estTailwind(c), c);
  const COULEUR: RegExp = COULEUR_TAILWIND;
  const couleurs = (t: string) =>
    [...t.matchAll(COULEUR)].map((m) => m[0]);
  assert.deepEqual(
    couleurs("bg-[#fff] bg-blue-500 hover:text-white bg-primary text-muted-foreground"),
    ["bg-[#fff]", "bg-blue-500", "hover:text-white"],
  );
});
