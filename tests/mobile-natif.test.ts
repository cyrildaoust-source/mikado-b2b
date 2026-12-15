import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// Skill mobile-native d'Emil Kowalski (Cyril, 14/12/2026) : sur téléphone et
// tablette, l'outil doit se comporter comme une app installée. Ce qui se
// vérifie sans téléphone se vérifie ici ; le reste demande un vrai appareil.
const dir = new URL("../app/styles/", import.meta.url);
const sheets = readdirSync(dir)
  .filter((f) => f.endsWith(".css"))
  .map(
    (f) =>
      [
        f,
        readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
      ] as const,
  );
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

/** Chaque règle de la feuille avec les en-têtes des blocs qui l'entourent. */
function rules(css: string) {
  const out: { selector: string; parents: string[] }[] = [];
  const stack: string[] = [];
  let buf = "";
  for (const ch of css) {
    if (ch === "{") {
      const head = buf.trim();
      if (!head.startsWith("@"))
        out.push({ selector: head, parents: [...stack] });
      stack.push(head);
      buf = "";
    } else if (ch === "}") {
      stack.pop();
      buf = "";
    } else if (ch === ";") buf = "";
    else buf += ch;
  }
  return out;
}

test("survol : jamais d'effet de survol collé après un toucher", () => {
  const ungated: string[] = [];
  for (const [file, css] of sheets)
    for (const r of rules(css)) {
      // « :not(:hover) » est vrai au doigt comme à la souris : il ne colle pas.
      if (!/:hover/.test(r.selector.replace(/:not\([^()]*:hover[^()]*\)/g, "")))
        continue;
      if (
        r.parents.some(
          (p) => p.startsWith("@media") && p.includes("(hover: hover)"),
        )
      )
        continue;
      ungated.push(`${file} : ${r.selector.replace(/\s+/g, " ").slice(0, 90)}`);
    }
  assert.deepEqual(
    ungated,
    [],
    "à mettre sous @media (hover: hover) and (pointer: fine)",
  );
});

test("hauteur d'écran : dvh ou svh, jamais vh (la barre d'adresse le fausse)", () => {
  for (const [file, css] of sheets)
    assert.doesNotMatch(
      css,
      /\d(\.\d+)?vh\b/,
      `${file} : 100vh déborde sous la barre d'adresse`,
    );
});

test("en-tête : encoche couverte, zoom permis, couleur de la barre d'état", () => {
  const root = read("../app/root.tsx");
  const viewport = root.match(/const VIEWPORT = "([^"]+)"/)?.[1] ?? "";
  assert.match(viewport, /viewport-fit=cover/);
  assert.match(viewport, /interactive-widget=resizes-content/);
  assert.doesNotMatch(viewport, /user-scalable|maximum-scale/);
  assert.equal(
    (root.match(/content=\{VIEWPORT\}/g) ?? []).length,
    2,
    "page et page d'erreur",
  );
  assert.equal((root.match(/name="theme-color"/g) ?? []).length, 2);
});

test("mobile-natif.css : chargée par l'outil pro, avant les mouvements", () => {
  const imports = [
    ...read("../app/styles/ensemble.css").matchAll(
      /@import "\.\/([\w-]+)\.css"/g,
    ),
  ].map((m) => m[1]);
  const at = imports.indexOf("mobile-natif");
  assert.ok(at >= 0 && at < imports.indexOf("mouvement"), "mobile-natif.css avant mouvement.css");
  const css = sheets.find(([f]) => f === "mobile-natif.css")![1];
  assert.match(css, /-webkit-tap-highlight-color:\s*transparent/);
  assert.match(
    css,
    /@media \(pointer: coarse\)\s*\{[^}]*:is\(input[\s\S]*?font-size:\s*(?:16px|var\(--texte-16\))/,
  );
  assert.match(css, /env\(safe-area-inset-left/);
  assert.doesNotMatch(css, /body\s*\{[^}]*user-select:\s*none/);
});

test("aucun champ n'interdit le zoom ni ne bloque le défilement de la page", () => {
  for (const [file, css] of sheets)
    assert.doesNotMatch(css, /(html|body)\s*\{[^}]*touch-action:\s*none/, file);
});

test("survol en JavaScript : un doigt n'est pas une souris", () => {
  const files = (d: string): string[] =>
    readdirSync(new URL(d, import.meta.url), { withFileTypes: true }).flatMap(
      (e) =>
        e.isDirectory()
          ? files(`${d}${e.name}/`)
          : /\.tsx?$/.test(e.name)
            ? [`${d}${e.name}`]
            : [],
    );
  const offenders = files("../app/").filter((f) =>
    /onMouseEnter\b/.test(read(f)),
  );
  assert.deepEqual(offenders, [], 'onPointerEnter et pointerType === "mouse"');
});
