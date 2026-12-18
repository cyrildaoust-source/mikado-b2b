import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { styleZone } from "../app/lib/style-zone";

// Constat 19 : la page client et les pages d'entrée chargent ensemble.css sans
// les feuilles des écrans de l'outil qu'elles n'affichent pas, dans le même ordre.
const imports = (name: string) =>
  [...readFileSync(new URL(`../app/styles/${name}`, import.meta.url), "utf8").matchAll(/@import "\.\/([\w-]+\.css)"/g)].map(
    (m) => m[1],
  );

const EXCLUES = {
  "ensemble-client.css": [
    "admin.css",
    "finition-moodboard.css",
    "classes.css",
    "parrainage.css",
    "marques.css",
    "delais.css",
    "presentations-ecran.css",
    "pratique.css",
    "moodboard-editeur.css",
    "journal-diaporama.css",
    "carnet.css",
    "devis-entete.css",
    "volets.css",
    "apercus.css",
    "voir-plus.css",
    "logo.css",
    "fiche.css",
    "navigation.css",
    "sans-sauts.css",
  ],
  "ensemble-entree.css": [
    "admin.css",
    "finition-moodboard.css",
    "classes.css",
    "marques.css",
    "delais.css",
    "moodboard-editeur.css",
    "journal-diaporama.css",
    "carnet.css",
    "verification.css",
    "presentations-ecran.css",
    "suivi-apres-vente.css",
    "adresse.css",
    "devis-entete.css",
    "volets.css",
    "apercus.css",
    "voir-plus.css",
    "fiche.css",
    "navigation.css",
    "sans-sauts.css",
  ],
};

for (const [zone, exclues] of Object.entries(EXCLUES))
  test(`${zone} : les feuilles de ensemble.css, même ordre, sans les écrans de l'outil`, () => {
    assert.deepEqual(
      imports(zone),
      imports("ensemble.css").filter((f) => !exclues.includes(f)),
    );
  });

test("zone de style d'après la route affichée", () => {
  assert.equal(styleZone(["root", "routes/d.$token"]), "client");
  assert.equal(styleZone(["root", "routes/d.$token_.adresses"]), "client");
  assert.equal(styleZone(["root", "routes/inscription"]), "entree");
  assert.equal(styleZone(["root", "routes/parrainage.$code"]), "entree");
  assert.equal(styleZone(["root", "routes/app", "routes/app._index"]), "outil");
  assert.equal(styleZone(["root", "routes/app", "routes/app.quotes.$id_.moodboard"]), "dessin");
  assert.equal(styleZone(["root", "routes/app", "routes/app.carnets.$id"]), "dessin");
  assert.equal(styleZone(["root", "routes/app", "routes/app.quotes.$id_.carnet"]), "outil");
  assert.equal(styleZone(["root", "routes/app", "routes/app.quotes.$id"]), "outil");
  assert.equal(styleZone(["root", "routes/app", "routes/app.parrainage"]), "outil");
  assert.equal(styleZone([]), "outil");
});

test("feuille critique en ligne, feuille de la zone en fin de page", () => {
  const root = readFileSync(new URL("../app/root.tsx", import.meta.url), "utf8");
  assert.match(root, /critique\.css\?inline/);
  const body = root.slice(root.indexOf("<body>"), root.indexOf("</body>"));
  assert.match(body, /rel="stylesheet"/);
});
