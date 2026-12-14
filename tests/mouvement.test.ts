import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { signupPreview } from "../app/domain/link-preview";
import { delaiChiffre } from "../app/components/ChiffresRoulants";

// Mouvements de l'outil (Cyril, 13/12/2026) : chacun est coupé par le réglage
// « réduire les animations » du système.
const css = readFileSync(new URL("../app/styles/mouvement.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

test("mouvements : la feuille est chargée en dernier par l'outil pro", () => {
  const imports = [...readFileSync(new URL("../app/styles/ensemble.css", import.meta.url), "utf8").matchAll(/@import "\.\/([\w-]+)\.css"/g)].map((m) => m[1]);
  assert.equal(imports.at(-1), "mouvement");
});

test("mouvements : chaque animation a sa place dans « réduire les animations »", () => {
  const [avant, reduit] = css.split("@media (prefers-reduced-motion: reduce)");
  assert.ok(reduit, "bloc prefers-reduced-motion absent");
  // Les règles posées dans un @media de largeur comptent comme les autres.
  for (const m of avant!.replace(/@media[^{]*\{/g, "").matchAll(/([^{}]+)\{[^}]*\banimation(?:-name)?\s*:/g))
    for (const sel of m[1].split(",")) {
      if (/^\s*(from|to|\d+%)\s*$/.test(sel)) continue;
      // Transition de vue : coupée en bloc par ::view-transition-group(*).
      if (sel.trim().startsWith("::view-transition")) {
        assert.ok(reduit.includes("::view-transition-group(*)"), `${sel.trim()} non coupé`);
        continue;
      }
      // Au moins une classe du sélecteur figure dans le bloc « réduire ».
      const classes = sel.match(/\.[\w-]+/g) ?? [];
      assert.ok(
        classes.some((c) => reduit.includes(c)),
        `${sel.trim()} s'anime sans être coupé par « réduire les animations »`,
      );
    }
});

// Skill choreograph (Emil Kowalski, .claude/skills/choreograph), 14/12/2026.
test("mouvements : les images clés passent par translate, scale et rotate, jamais transform", () => {
  // `transform` dans une image clé écrase celui de l'élément : un bandeau
  // centré par `translateX(-50%)` glissait de biais en entrant.
  for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g))
    assert.ok(!/\btransform\s*:/.test(m[2]!), `@keyframes ${m[1]} anime transform`);
});

test("mouvements : un conteneur et ses enfants n'entrent jamais ensemble", () => {
  const styles = new URL("../app/styles/", import.meta.url);
  const animes = new Set<string>();
  for (const f of readdirSync(styles).filter((n) => n.endsWith(".css"))) {
    const src = readFileSync(new URL(f, styles), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of src.replace(/@(media|supports)[^{]*\{/g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\banimation(?:-name)?\s*:(?!\s*none)/.test(m[2]!)) continue;
      for (const sel of m[1]!.split(",")) animes.add(sel.trim().replace(/\s+/g, " "));
    }
  }
  for (const sel of animes) {
    const parent = sel.match(/^(.*\S)\s*>\s*\*$/)?.[1];
    if (parent) assert.ok(!animes.has(parent), `${parent} et ses enfants s'animent tous deux`);
  }
});

test("chiffres du total : décalages qui se resserrent, tout fini en 300 ms", () => {
  const d = [0, 1, 2, 3, 4, 5, 6, 12].map(delaiChiffre);
  const ecarts = d.slice(1, 6).map((v, i) => v - d[i]!);
  assert.equal(d[0], 0);
  for (let i = 1; i < ecarts.length; i++) assert.ok(ecarts[i]! <= ecarts[i - 1]!, `écarts ${ecarts}`);
  assert.ok(ecarts[0]! > ecarts.at(-1)!, `écarts constants : ${ecarts}`);
  const duree = Number(css.match(/animation:\s*mvt-chiffre\s+(\d+)ms/)?.[1]);
  assert.ok(duree > 0 && Math.max(...d) + duree <= 300, `${Math.max(...d)} + ${duree} ms`);
});

test("aperçu du lien d'inscription : image en adresse complète, jamais sans origine", () => {
  const tags = signupPreview("Rejoignez Anne sur Mikado Pro", "https://pro.mikadodeco.be");
  const image = tags.find((t) => t.property === "og:image");
  assert.equal(image?.content, "https://pro.mikadodeco.be/apercu-lien.png");
  assert.ok(!signupPreview("x").some((t) => t.property === "og:image"));
});
