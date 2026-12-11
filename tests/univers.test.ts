import test from "node:test";
import assert from "node:assert/strict";
import { catalogQuery, listCatalog, universeQuery } from "../app/services/catalog.server";
import { categoryOfProduct, isVagueType, universeOfCategory } from "../app/domain/categories";

// Mobilier, Luminaires et Objets (Cyril, 11/12/2026).

test("chaque univers demande ses types, les objets tout le reste", () => {
  const f = {
    universeTerms: {
      mobilier: { types: ["Chaise", "Table"], ids: ["12"] },
      luminaires: { types: ["Suspension"], ids: ["34"] },
    },
  };
  assert.equal(
    universeQuery({ ...f, univers: "mobilier" }),
    '(product_type:"Chaise" OR product_type:"Table" OR id:12)',
  );
  assert.equal(universeQuery({ ...f, univers: "luminaires" }), '(product_type:"Suspension" OR id:34)');
  assert.equal(
    universeQuery({ ...f, univers: "objets" }),
    '(-product_type:"Chaise" AND -product_type:"Table" AND -id:12 AND -product_type:"Suspension" AND -id:34)',
  );
  // Une catégorie choisie suffit.
  assert.equal(universeQuery({ ...f, univers: "mobilier", types: ["Chaises"] }), "");
  assert.ok(catalogQuery([], { ...f, univers: "objets" }).includes('-product_type:"Chaise"'));
  assert.equal(universeQuery({}), "");
});

test("chaque catégorie a son univers, abat-jour compris dans les luminaires", () => {
  assert.equal(universeOfCategory("Chaises"), "mobilier");
  assert.equal(universeOfCategory("Suspensions"), "luminaires");
  assert.equal(universeOfCategory("Accessoires de luminaires"), "luminaires");
  assert.equal(categoryOfProduct({ productType: "Abat-jour", title: "Abat-jour en lin" }), "Accessoires de luminaires");
  assert.equal(universeOfCategory("Paniers et corbeilles"), "objets");
  assert.equal(universeOfCategory("Autres"), "objets");
});

test("les modules Stacked de Muuto quittent les paniers pour les étagères", () => {
  const caisse = (title: string) => categoryOfProduct({ productType: "Caisse de rangement", title });
  assert.ok(isVagueType("Caisse de rangement"));
  assert.equal(caisse("Module Stacked 65 x 35 x 44 cm"), "Étagères et bibliothèques");
  assert.equal(caisse("Module avec porte Stacked 44 x 35 x 65 cm"), "Étagères et bibliothèques");
  assert.equal(caisse("Module Mini Stacked 50 x 26 x 24 cm"), "Étagères et bibliothèques");
  assert.equal(caisse("Caisse de rangement Colour Crate Mini"), "Paniers et corbeilles");
  assert.equal(caisse("Organisateur de tiroir String System"), "Paniers et corbeilles");
  assert.equal(caisse("Boîte à outils Grib"), "Paniers et corbeilles");
  // Un module électrique reste un accessoire de luminaire.
  assert.equal(
    categoryOfProduct({ productType: "Accessoire", title: "Module électrique pour Edison The Giant" }),
    "Accessoires de luminaires",
  );
});

test("démonstration : les trois univers se partagent le catalogue", async () => {
  const all = await listCatalog(null, {}).catch(() => null);
  if (!all) return;
  const m = await listCatalog(null, { univers: "mobilier" });
  const l = await listCatalog(null, { univers: "luminaires" });
  const o = await listCatalog(null, { univers: "objets" });
  assert.ok(m.items.length > 0 && l.items.length > 0 && o.items.length > 0);
  assert.equal(m.items.length + l.items.length + o.items.length, all.items.length);
});
