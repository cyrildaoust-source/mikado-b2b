import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("aperçu du lien d'inscription : image en adresse complète, jamais sans origine", () => {
  const tags = signupPreview("Rejoignez Anne sur Mikado Pro", "https://pro.mikadodeco.be");
  const image = tags.find((t) => t.property === "og:image");
  assert.equal(image?.content, "https://pro.mikadodeco.be/apercu-lien.png");
  assert.ok(!signupPreview("x").some((t) => t.property === "og:image"));
});
