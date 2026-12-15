import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { signupPreview } from "../app/domain/link-preview";
import { delaiChiffre } from "../app/components/ChiffresRoulants";

// Mouvements de l'outil (Cyril, 13/12/2026) : chacun est coupé par le réglage
// « réduire les animations » du système.
// Les valeurs passent par les jetons de app/design/jetons.json (design system,
// 14/12/2026) : la feuille se lit une fois les var(--jeton) remplacées.
const JETONS = new Map<string, string>(
  (JSON.parse(readFileSync(new URL("../app/design/jetons.json", import.meta.url), "utf8")) as {
    jetons: { variable: string; valeur: string }[];
  }).jetons.map((j) => [j.variable, j.valeur]),
);
const resoudre = (texte: string): string => {
  let avant = "";
  while (avant !== texte) {
    avant = texte;
    texte = texte.replace(/var\((--[\w-]+)\)/g, (m, nom: string) => JETONS.get(nom) ?? m);
  }
  return texte;
};
const css = resoudre(
  readFileSync(new URL("../app/styles/mouvement.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
);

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
  for (const f of readdirSync(styles).filter((n) => n.endsWith(".css") && n !== "critique.css")) {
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

// Skill animate d'Emil Kowalski (.claude/skills/animate, 14/12/2026) : ce qu'il
// refuse d'office, vérifié sur toutes les feuilles de l'outil.
// critique.css est une copie générée (scripts/css-critique.mjs) : elle reprend
// les jetons de mouvement.css et se régénère avec eux. jetons.css est générée
// depuis app/design/jetons.json : les courbes y sont déclarées, une seule fois.
const feuilles = readdirSync(new URL("../app/styles/", import.meta.url))
  .filter((f) => f.endsWith(".css") && f !== "critique.css" && f !== "jetons.css")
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
    const n =
      [...c.matchAll(/cubic-bezier\(/g)].length +
      [...c.matchAll(/var\((--courbe-[\w-]+)\)/g)].filter((m) => JETONS.get(m[1]!)?.startsWith("cubic-bezier(")).length;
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
