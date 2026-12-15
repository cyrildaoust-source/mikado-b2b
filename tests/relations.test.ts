// Champs relationnels (Cyril, 14/12/2026) : « sur l'abat-jour Arc de A, je
// dois pouvoir cliquer sur A pour ouvrir la page marque ; le fil d'Ariane ne
// suffit pas ». Un nom de marque écrit dans l'outil est un lien vers sa page
// (BrandLink, domain/relations.ts). Ce test relève tout nom de marque laissé en
// texte nu, hors des endroits listés ci-dessous avec leur raison.
import test from "node:test";
import assert from "node:assert/strict";
import { fichiers } from "./_fichiers";
import {
  brandHref,
  categoryHref,
  collectionHref,
  designerHref,
} from "../app/domain/relations";
import { productSpecs } from "../app/domain/specs";
import { designerOf } from "../app/components/catalog/Specs";

/** Endroits où le nom reste du texte, et pourquoi. */
const ADMIS: ReadonlyMap<string, string> = new Map(Object.entries({
  "app/components/catalog/BrandLink.tsx": "le lien lui-même",
  "app/routes/app.catalogue._index.tsx": "la carte entière est déjà un lien vers la fiche",
  "app/components/quote/CatalogueBrowser.tsx": "volet d'ajout du devis : on ne quitte pas le devis",
  "app/components/samples/StockBrowser.tsx": "titre d'un volet qui s'ouvre au clic",
  "app/components/documents/InspirationDocument.tsx": "document remis au client, hors de l'outil",
  "app/routes/app.catalogue.$id.tsx": "nom posé à la place d'une photo manquante",
}));

test("relations : un nom de marque affiché est un lien vers sa page", () => {
  const nu = /^\s*(?:\{[^}]*&&\s*)?(?:<(?!Link|a\b)[a-z]+[^>]*>)?\{[\w?.]*vendor\}(?:<\/[a-z]+>)?\)?\}?\s*$/;
  const fautifs = fichiers("app", /\.tsx$/)
    .filter(({ path }) => !ADMIS.has(path))
    .flatMap(({ path, text }) =>
      text.split("\n").flatMap((l, i) => (nu.test(l) ? [`${path}:${i + 1} ${l.trim()}`] : [])),
    );
  assert.deepEqual(fautifs, []);
});

test("relations : les adresses des pages liées", () => {
  assert.equal(brandHref("&Tradition"), "/app/catalogue?marque=%26Tradition");
  assert.equal(brandHref("Fermob", { pieces: true }), "/app/catalogue?rayon=pieces&marque=Fermob");
  assert.equal(
    categoryHref("&Tradition", "Canapés"),
    "/app/catalogue?marque=%26Tradition&famille=Canap%C3%A9s",
  );
  assert.equal(designerHref("Hans J. Wegner"), "/app/catalogue?designer=Hans%20J.%20Wegner");
  assert.equal(collectionHref("Serax", "Inku"), "/app/catalogue?marque=Serax&q=Inku");
});

test("relations : le designer d'une fiche se lit dans ses caractéristiques", () => {
  const f = (key: string, name: string, value: string) => ({
    namespace: "custom",
    key,
    type: "single_line_text_field",
    value,
    definition: { name },
  });
  const groups = productSpecs([f("designer", "Designer", "Space Copenhagen"), f("width_cm", "Largeur", "40")]);
  assert.equal(designerOf(groups), "Space Copenhagen");
  assert.equal(designerOf(productSpecs([f("width_cm", "Largeur", "40")])), "");
});
