import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// La marge de l'architecte (volet « Financier », ProjectMargin) ne doit
// jamais atteindre son client : ni la page de la proposition, ni le PDF, ni
// les routes du lien client ne l'importent, même par un détour.

const FROM = /(?:import|export)[^"';]*?from\s+"(\.[^"]+)"|import\(\s*"(\.[^"]+)"\s*\)/g;

function file(base: string) {
  for (const f of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")])
    if (existsSync(f) && statSync(f).isFile()) return f;
  return null;
}

/** Fichiers atteints depuis `entry`, avec le nom importé de chaque module. */
function reach(entry: string) {
  const seen = new Map<string, string>();
  const todo = [resolve(entry)];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    const src = readFileSync(f, "utf8");
    seen.set(f, src);
    for (const m of src.matchAll(FROM)) {
      const next = file(resolve(dirname(f), m[1] ?? m[2]));
      if (next) todo.push(next);
    }
  }
  return seen;
}

const entries = [
  "app/components/ClientProposal.tsx",
  "app/components/QuoteDocument.tsx",
  ...readdirSync("app/routes")
    .filter((f) => f.startsWith("d.$token"))
    .map((f) => `app/routes/${f}`),
];

test("marge privée : jamais importée par la page client, le PDF ou le lien client", () => {
  assert.ok(entries.length >= 3);
  const margin = resolve("app/components/quote/Margin.tsx");
  for (const entry of entries) {
    const files = reach(entry);
    assert.ok(!files.has(margin), `${entry} atteint ProjectMargin`);
    for (const [f, src] of files)
      assert.doesNotMatch(src, /\bimport\s*\{[^}]*\bFinancier\b[^}]*\}/, `${entry} → ${f} importe Financier`);
  }
});

test("marge privée : le relevé suit bien les imports", () => {
  const files = reach("app/components/Editor.tsx");
  assert.ok(files.has(resolve("app/components/quote/Margin.tsx")), "l'éditeur, lui, montre la marge");
});
