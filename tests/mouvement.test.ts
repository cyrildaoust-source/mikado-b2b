import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { signupPreview } from "../app/domain/link-preview";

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
  for (const m of avant.matchAll(/([^{}]+)\{[^}]*\banimation(?:-name)?\s*:/g))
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

// Skill animate d'Emil Kowalski (.claude/skills/animate, 14/12/2026) : ce qu'il
// refuse d'office, vérifié sur toutes les feuilles de l'outil.
// critique.css est une copie générée (scripts/css-critique.mjs) : elle reprend
// les jetons de mouvement.css et se régénère avec eux.
const feuilles = readdirSync(new URL("../app/styles/", import.meta.url))
  .filter((f) => f.endsWith(".css") && f !== "critique.css")
  .map((f) => ({
    f,
    css: readFileSync(new URL(`../app/styles/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
  }));

test("mouvements : ni ease-in, ni transition: all, ni départ de scale(0)", () => {
  for (const { f, css } of feuilles) {
    assert.doesNotMatch(css, /\bease-in\b(?!-)/, `${f} : ease-in retarde ce que l'on regarde`);
    assert.doesNotMatch(css, /transition(-property)?\s*:\s*all\b/, `${f} : nommer les propriétés animées`);
    assert.doesNotMatch(css, /scale\(0\)|\bscale\s*:\s*0\s*[;}]/, `${f} : partir de 0,95 et d'une opacité nulle`);
  }
});

test("mouvements : les courbes viennent des jetons de mouvement.css", () => {
  const jetons = [...css.matchAll(/--mvt-[\w-]+\s*:\s*cubic-bezier\(/g)].length;
  assert.equal(jetons, 3, "--mvt-courbe, --mvt-glisse, --mvt-tiroir");
  for (const { f, css: c } of feuilles) {
    const n = [...c.matchAll(/cubic-bezier\(/g)].length;
    assert.equal(n, f === "mouvement.css" ? jetons : 0, `${f} : courbe inventée, prendre un jeton --mvt-*`);
  }
});

test("mouvements : un survol ne déplace rien hors d'une souris", () => {
  for (const { f, css: c } of feuilles) {
    const pile: string[] = [];
    let corps = "";
    for (const ch of c) {
      if (ch === "{") {
        pile.push(corps.trim());
        corps = "";
      } else if (ch === "}") {
        const sel = pile.pop() ?? "";
        const garde = pile.some((s) => /hover:\s*hover/.test(s));
        if (!sel.startsWith("@") && /:hover/.test(sel) && !garde)
          assert.doesNotMatch(
            corps,
            /(^|[;\s])(transform|translate|scale|rotate)\s*:\s*(?!none)/,
            `${f} : « ${sel.replace(/\s+/g, " ")} » bouge au survol sans @media (hover: hover) and (pointer: fine)`,
          );
        corps = "";
      } else corps += ch;
    }
  }
});

test("aperçu du lien d'inscription : image en adresse complète, jamais sans origine", () => {
  const tags = signupPreview("Rejoignez Anne sur Mikado Pro", "https://pro.mikadodeco.be");
  const image = tags.find((t) => t.property === "og:image");
  assert.equal(image?.content, "https://pro.mikadodeco.be/apercu-lien.png");
  assert.ok(!signupPreview("x").some((t) => t.property === "og:image"));
});
