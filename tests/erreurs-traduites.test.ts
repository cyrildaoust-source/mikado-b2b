// Relecture du tour 3 (15/12/2026) : une erreur renvoyée par le serveur est
// une clé française ; l'écran la passe à t() pour le néerlandais et l'anglais.
// Ce test refuse dans le JSX un `{x.error}` ou `{x.data.error}` brut.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Écrans réservés à l'équipe Mikado Deco, en français seulement.
const EQUIPE = new Map([
  ["app/routes/app.a-facturer.tsx", "facturation, réservée à Mikado Deco"],
  ["app/routes/app.matieres.tsx", "bibliothèque de matières, réservée à Mikado Deco"],
  ["app/routes/app.echantillons_.magasin.tsx", "préparation des échantillons en boutique"],
  ["app/routes/app.utilisateurs.tsx", "gestion des accès, réservée à Mikado Deco"],
  ["app/routes/app.parrainage.tsx", "les erreurs brutes sont celles de la vue de l'équipe"],
  ["app/components/orders/OrderControls.tsx", "les contrôles de commande sont ceux de l'équipe"],
  // Décisions de Cyril (07/12 et 11/12/2026) : le code du showroom reste tel quel.
  ["app/routes/app.showroom.tsx", "showroom, laissé tel quel"],
]);

function* files(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (e.name.endsWith(".tsx")) yield p;
  }
}

const BRUT = /\{\s*[\w$]+(?:\??\.[\w$]+)*\??\.error\s*\}/g;

test("erreurs du serveur : traduites à l'écran", () => {
  const found: string[] = [];
  for (const f of files("app")) {
    if (EQUIPE.has(f)) continue;
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(BRUT)) {
      const line = text.slice(0, m.index).split("\n").length;
      found.push(`${f}:${line} ${m[0]}`);
    }
  }
  assert.deepEqual(found, [], "Écrire {t(x.error)} : la clé doit exister dans nl.ts et en.ts.");
});

test("erreurs du serveur : le motif reconnaît les formes brutes", () => {
  const brut = (s: string) => [...s.matchAll(BRUT)].length > 0;
  assert.ok(brut("<p>{result.error}</p>"));
  assert.ok(brut("<p>{f.data.error}</p>"));
  assert.ok(brut("<p>{f.data?.error}</p>"));
  assert.ok(!brut("<p>{t(f.data.error)}</p>"));
  assert.ok(!brut("{f.data?.error && (<p>…</p>)}"));
});

test("erreurs du serveur : chaque exception existe encore", () => {
  for (const f of EQUIPE.keys()) assert.ok(readFileSync(f, "utf8").length > 0, f);
});
