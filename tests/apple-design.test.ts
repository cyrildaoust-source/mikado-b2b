import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// Principes d'interface d'Apple (skill apple-design, 14/12/2026) : ce qu'un
// script peut vérifier. Le détail est en tête d'app/styles/apple-design.css.
const dir = new URL("../app/styles/", import.meta.url);
const lire = (f: string) => readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const apple = lire("apple-design.css");

test("apple-design : la feuille est chargée par l'outil pro, juste avant les mouvements", () => {
  const imports = [...readFileSync(new URL("ensemble.css", dir), "utf8").matchAll(/@import "\.\/([\w-]+)\.css"/g)].map(
    (m) => m[1],
  );
  assert.equal(imports.at(-2), "apple-design");
});

function bloc(css: string, media: string): string {
  const i = css.indexOf(media);
  if (i < 0) return "";
  let depth = 0;
  for (let j = css.indexOf("{", i); j < css.length; j++) {
    if (css[j] === "{") depth++;
    else if (css[j] === "}" && --depth === 0) return css.slice(i, j);
  }
  return "";
}

test("apple-design : chaque surface translucide devient pleine et nette sur demande du système", () => {
  const transparence = bloc(apple, "@media (prefers-reduced-transparency: reduce)");
  const contraste = bloc(apple, "@media (prefers-contrast: more)");
  assert.ok(transparence && contraste, "blocs prefers-reduced-transparency et prefers-contrast absents");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".css") && f !== "apple-design.css")) {
    for (const m of lire(f).matchAll(/([^{}]+)\{[^{}]*backdrop-filter:\s*(?!none)[^;]+;[^{}]*\}/g)) {
      for (const sel of m[1].split(",")) {
        const s = sel.trim();
        if (s.startsWith("@")) continue;
        // La classe principale (ou l'élément, pour dialog::backdrop) figure dans les deux blocs.
        const cle = s.match(/\.[\w-]+/)?.[0] ?? s.match(/^[a-z]+(::?[\w-]+)?/)?.[0] ?? s;
        assert.ok(transparence.includes(cle), `${f} : ${s} reste translucide quand le système demande moins de transparence`);
        assert.ok(contraste.includes(cle), `${f} : ${s} reste translucide quand le système demande plus de contraste`);
      }
    }
  }
});

test("apple-design : la page suit la taille de texte choisie dans le navigateur", () => {
  const root = lire("app.css").match(/:root\s*\{[^}]*\}/)?.[0] ?? "";
  const taille = root.match(/font-size:\s*([^;]+)/)?.[1].trim();
  assert.ok(taille && !taille.endsWith("px"), `:root { font-size: ${taille} } fige la taille du texte`);
});

test("apple-design : l'enfoncement à l'appui s'arrête avec « réduire les animations »", () => {
  const [avant, reduit] = apple.split("@media (prefers-reduced-motion: reduce)");
  assert.ok(reduit, "bloc prefers-reduced-motion absent");
  for (const m of avant.matchAll(/([^{}]+)\{[^{}]*\bscale:\s*0[^{}]*\}/g))
    for (const sel of m[1].split(",")) {
      const cle = sel.trim().replace(/:active$/, "");
      assert.ok(reduit.includes(cle), `${sel.trim()} s'enfonce sans être coupé par « réduire les animations »`);
    }
});
