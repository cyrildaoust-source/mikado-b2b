import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { compile } from "tailwindcss";
import { convertir, fichiersApp } from "../scripts/shadcn-codemod";

const styles = path.resolve(import.meta.dirname, "..", "app", "styles");

/** Classes posées par l'outil : sélecteurs de ses feuilles et className du code. */
function classesOutil(): string[] {
  const classes = new Set<string>();
  for (const f of fs.readdirSync(styles).filter((f) => f.endsWith(".css") && f !== "shadcn.css"))
    for (const m of fs.readFileSync(path.join(styles, f), "utf8").matchAll(/\.(-?[a-zA-Z_][\w-]*)/g))
      classes.add(m[1]);
  for (const f of fichiersApp())
    for (const m of fs.readFileSync(f, "utf8").matchAll(/className="([^"]+)"/g))
      for (const c of m[1].split(/\s+/)) if (c) classes.add(c);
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
  assert.match(texte, /<Button variant="outline">Non<\/Button>/);
  assert.match(texte, /<button className="tuile">T<\/button>/);
  assert.match(texte, /<Input type="text" \/>/);
  assert.match(texte, /<input type="checkbox" \/>/);
  assert.match(texte, /import \{ Button \} from "~\/components\/ui\/button";/);
});
