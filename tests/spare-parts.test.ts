import test from "node:test";
import assert from "node:assert/strict";
import {
  SPARE_EXCEPTIONS,
  isSparePart,
  showSparePartsNav,
  shelfOf,
  shelfQuery,
} from "../app/domain/spare-parts";
import { catalogQuery, demoProducts } from "../app/services/catalog.server";

test("navigation du rayon réservée à l’équipe Studio et à l’administration", () => {
  const architect = { id: 2, role: "architect" };
  assert.equal(showSparePartsNav(architect), false);
  assert.equal(showSparePartsNav({ ...architect, team: [1, 2] }), true);
  assert.equal(showSparePartsNav({ id: 1, role: "admin" }), true);
  assert.equal(showSparePartsNav(null), false);
});

test("une fiche étiquetée par l'importateur est une pièce détachée", () => {
  for (const tag of ["piece-de-rechange", "piece-detachee", "rechange"])
    assert.equal(isSparePart({ vendor: "Alessi", productType: "Pièce de rechange", tags: [tag] }), true);
  assert.equal(isSparePart({ vendor: "Fermob", productType: "Patin de meuble", tags: ["Piece-De-Rechange"] }), true);
  assert.equal(isSparePart({ vendor: "Alessi", productType: "Bouilloire", tags: ["cafe"] }), false);
  assert.equal(isSparePart({ vendor: "Alessi", productType: "Bouilloire" }), false);
});

test("les groupes vendus comme des produits restent au catalogue", () => {
  const tags = ["piece-de-rechange"];
  assert.equal(isSparePart({ vendor: "Airborne", productType: "Pièce de rechange", tags }), false);
  assert.equal(isSparePart({ vendor: "Vitra", productType: "Housse de coussin", tags }), false);
  assert.equal(isSparePart({ vendor: "RS Barcelona", productType: "Queue de billard", tags }), false);
  assert.equal(isSparePart({ vendor: "HKliving", productType: "Abat-jour", tags }), false);
  assert.equal(isSparePart({ vendor: "Fritz Hansen", productType: "Abat-jour", tags: ["piece-detachee"] }), true);
  assert.equal(isSparePart({ vendor: "Fatboy", productType: "Coussin", tags }), true);
});

test("seul rayon=pieces ouvre les pièces", () => {
  assert.equal(shelfOf("pieces"), "pieces");
  assert.equal(shelfOf(null), "catalogue");
  assert.equal(shelfOf("autre"), "catalogue");
});

test("les deux requêtes de rayon sont l'inverse l'une de l'autre", () => {
  const pieces = shelfQuery("pieces");
  const main = shelfQuery("catalogue");
  assert.match(pieces, /^\(\(tag:"piece-de-rechange" OR tag:"piece-detachee" OR tag:"rechange"\) AND /);
  assert.match(main, /^\(\(-tag:"piece-de-rechange" AND -tag:"piece-detachee" AND -tag:"rechange"\) OR /);
  for (const e of SPARE_EXCEPTIONS) {
    assert.ok(main.includes(`vendor:"${e.vendor}"`));
    assert.ok(pieces.includes(`-vendor:"${e.vendor}"`));
  }
  // Pas de NOT imbriqué : Shopify lit chaque terme seul.
  assert.doesNotMatch(pieces + main, /NOT|-\(/);
});

test("le catalogue principal écarte les pièces, sans élargir la visibilité", () => {
  const q = catalogQuery([{ vendor: "IHR", visible: false }], { vendors: ["Alessi"] });
  assert.ok(q.startsWith('(((status:active OR status:draft) AND -vendor:"IHR")) AND ((-tag:'));
  const p = catalogQuery([], { rayon: "pieces" });
  assert.ok(p.includes(' AND ((tag:"piece-de-rechange"'));
});

test("démonstration : des pièces détachées à côté des produits", () => {
  const pieces = demoProducts.filter((p) => p.sparePart);
  assert.ok(pieces.length >= 3);
  assert.ok(demoProducts.some((p) => !p.sparePart));
  assert.ok(pieces.some((p) => p.title.includes("Noma")));
});

test("les produits d'entretien étiquetés restent au catalogue", () => {
  const tags = ["piece-de-rechange"];
  assert.equal(isSparePart({ title: "Aérosol antirouille 150 ml", vendor: "Fermob", productType: "Accessoire", tags }), false);
  assert.equal(isSparePart({ title: "Stylo de retouche 15 g", vendor: "Fermob", productType: "Accessoire", tags }), false);
  // Même lecture que Shopify : un mot du titre, pas seulement le premier.
  assert.equal(isSparePart({ title: "Pièce de rechange Recharge pour stylo", vendor: "Alessi", productType: "Pièce de rechange", tags }), false);
  assert.equal(isSparePart({ title: "Pièce de rechange Joint pour cafetière 9090", vendor: "Alessi", productType: "Pièce de rechange", tags }), true);
  assert.match(shelfQuery("pieces"), /-title:Aérosol\*/);
  assert.match(shelfQuery("catalogue"), / OR title:Stylo\*\)$/);
});
