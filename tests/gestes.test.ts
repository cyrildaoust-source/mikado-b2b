import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import postcss from "postcss";
import viteConfig from "../vite.config";
import { POINTER_MEDIA, survolPointeur } from "../scripts/survol-pointeur";
import { releaseDuration, rubberBand, velocityTracker } from "../app/components/gestures";

// Gestes au doigt (skill gestures, 14/12/2026).

const run = (css: string) => postcss([survolPointeur()]).process(css, { from: undefined }).css;

test("survols : une règle :hover passe sous la souris seulement", () => {
  const out = run(".a:hover { color: red; }");
  assert.equal(out.replace(/\s+/g, " "), `@media ${POINTER_MEDIA} {.a:hover { color: red; } }`);
});

test("survols : une liste est coupée, le focus clavier reste pour tous", () => {
  const out = postcss.parse(run(".a:hover, .a:focus-visible { color: red; }"));
  const rules: string[] = [];
  out.walkRules((r) => {
    rules.push(`${r.parent?.type === "atrule" ? "media " : ""}${r.selector}`);
  });
  assert.deepEqual(rules, [".a:focus-visible", "media .a:hover"]);
});

test("survols : :not(:hover) et les règles déjà réservées ne bougent pas", () => {
  const kept = `.a:not(:hover) { color: red; }`;
  assert.equal(run(kept), kept);
  const gated = `@media ${POINTER_MEDIA} { .a:hover { color: red; } }`;
  assert.equal(run(gated), gated);
});

test("survols : la configuration de Vite réserve les survols à la souris", async () => {
  const config = viteConfig.css?.postcss;
  assert.ok(config && typeof config !== "string");
  const { root } = await postcss(config.plugins).process(".carte:hover { opacity: 1; }", { from: undefined });
  const media = root.first;
  assert.ok(media?.type === "atrule" && media.name === "media");
  assert.equal(media.params, POINTER_MEDIA);
  assert.ok(media.first?.type === "rule" && media.first.selector === ".carte:hover");
});

test("butée élastique : au-delà de la borne, 20 % du geste", () => {
  assert.equal(rubberBand(50, 0, 100), 50);
  assert.equal(rubberBand(150, 0, 100), 110);
  assert.equal(rubberBand(-100, 0, 100), -20);
});

test("lâcher : un balayage rapide arrive plus vite qu'un geste lent", () => {
  const fast = releaseDuration(300, 3);
  const slow = releaseDuration(300, 0.3);
  assert.ok(fast < slow);
  assert.ok(fast >= 180 && slow <= 500);
  assert.equal(releaseDuration(300, 0), 420);
});

test("vitesse : mesurée sur les 100 dernières millisecondes", () => {
  const v = velocityTracker();
  v.add(0, 0);
  v.add(500, 50);
  v.add(1000, 100);
  assert.equal(v.velocity(), 10);
  v.add(1010, 300);
  assert.equal(v.velocity(), 0);
});

// Une animation par images clés repart de zéro : un élément qu'on attrape au
// doigt ne doit jamais en porter (on ne pourrait pas le rattraper en vol).
const GESTURE_TARGETS = [
  ".photo-viewer-stage img",
  ".mbe-present-board",
  ".mood-item",
  ".mbe-library",
  ".mbe-sheet-handle",
];

test("gestes : aucun élément tenu au doigt n'a d'animation par images clés", () => {
  const dir = new URL("../app/styles/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".css"))) {
    const root = postcss.parse(readFileSync(new URL(file, dir), "utf8"));
    root.walkDecls(/^animation(-name)?$/, (d) => {
      if (/^none\b/.test(d.value)) return;
      const rule = d.parent;
      if (rule?.type !== "rule") return;
      // SAFETY: type "rule" vient d'être vérifié.
      for (const sel of (rule as postcss.Rule).selectors)
        for (const target of GESTURE_TARGETS)
          assert.ok(
            !sel.trim().endsWith(target),
            `${file} : « ${sel} » anime ${target}, qu'on tient au doigt`,
          );
    });
  }
});
