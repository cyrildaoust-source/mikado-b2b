import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { compile } from "tailwindcss";
import { analyserComposants } from "../scripts/design-system/composants";
import { convertir, fichiersApp } from "../scripts/shadcn-codemod";

const styles = path.resolve(import.meta.dirname, "..", "app", "styles");

/** Classes des feuilles de l'outil. */
function classesOutil(): string[] {
  const classes = new Set<string>();
  for (const f of fs.readdirSync(styles).filter((f) => f.endsWith(".css") && f !== "shadcn.css"))
    for (const m of fs.readFileSync(path.join(styles, f), "utf8").matchAll(/\.(-?[a-zA-Z_][\w-]*)/g))
      classes.add(m[1]);
  return [...classes];
}

// Tailwind passe devant les feuilles de l'outil (couche « mikado ») : une
// classe de l'outil qui porterait le nom d'une classe Tailwind changerait de
// rendu sans prévenir. « inline » est écartée dans shadcn.css.
test("shadcn : aucune classe de l'outil n'a le nom d'une classe Tailwind", async () => {
  const utilities = fs.readFileSync(path.resolve("node_modules/tailwindcss/utilities.css"), "utf8");
  const compiler = await compile('@import "tailwindcss/utilities.css";', {
    base: process.cwd(),
    loadStylesheet: async (id, base) => ({ path: id, base, content: utilities }),
  });
  const vide = compiler.build([]);
  const collisions = classesOutil().filter((c) => c !== "inline" && compiler.build([c]) !== vide);
  assert.deepEqual(collisions, [], "renommer ces classes, ou les écarter dans app/styles/shadcn.css (@source not inline)");
});

test("shadcn : boutons, champs et zones de texte simples passent par les composants ui", () => {
  const restants = fichiersApp().filter((f) => {
    const s = fs.readFileSync(f, "utf8");
    return convertir(s, f).texte !== s;
  });
  assert.deepEqual(restants.map((f) => path.relative(process.cwd(), f)), [], "lancer npx tsx scripts/shadcn-codemod.ts");
});

test("shadcn : le codemod pose les variantes natives et laisse les éléments à dessin propre", () => {
  const { texte } = convertir(
    'import { x } from "y";\nconst a = <button className="primary" onClick={f}>Ok</button>;\nconst b = <button>Non</button>;\nconst c = <button className="tuile">T</button>;\nconst d = <input type="text" />;\nconst e = <input type="checkbox" />;',
  );
  assert.match(texte, /<Button onClick=\{f\}>Ok<\/Button>/);
  assert.match(texte, /<Button variant="secondary">Non<\/Button>/);
  assert.match(texte, /<button className="tuile">T<\/button>/);
  assert.match(texte, /<Input type="text" \/>/);
  assert.match(texte, /<input type="checkbox" \/>/);
  assert.match(texte, /import \{ Button \} from "~\/components\/ui\/button";/);
});

test("/mark recense les usages réels et relève les contrôles à migrer", () => {
  const fichier = path.resolve("app/routes/exemple.tsx");
  const { usages, alertes } = analyserComposants(
    `import { Button as Action } from "~/components/ui/button";
     import { Input } from "../components/ui/input";
     import { Input as Inconnu } from "ailleurs";
     const exemple = <>
       <Action>Voir</Action><Action /><Input /><Inconnu />
       <input type="hidden" /><input type="file" /><input type="color" />
       <input type="checkbox" /><input type="radio" />
       <button aria-pressed={oui} /><button role="tab" /><select />
     </>`,
    fichier,
  );
  assert.deepEqual(Object.fromEntries(usages), { button: 2, input: 1 });
  assert.deepEqual(alertes.map((a) => a.detail), [
    "Utiliser Checkbox pour <input>",
    "Utiliser RadioGroupItem pour <input>",
    "Utiliser Toggle pour <button>",
    "Utiliser TabsTrigger pour <button>",
    "Utiliser NativeSelect pour <select>",
  ]);
  assert.equal(alertes[0].ligne, 7);
  assert.equal(alertes[0].fichier, path.relative(process.cwd(), fichier));
});
