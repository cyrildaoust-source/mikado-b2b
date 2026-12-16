import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogPageSearch, catalogSearch, parseCatalogQuery } from "../app/domain/catalog-query";

test("adresse du catalogue : lue puis réécrite à l'identique", () => {
  const url = "univers=mobilier&stock=1&q=chaise&marque=Vitra&marque=HAY&famille=Chaises&designer=Eames&modele=DSW&apres=abc";
  const f = parseCatalogQuery(new URLSearchParams(url));
  assert.equal(catalogSearch(f).toString(), url);
});

test("la suite des résultats utilise la correction et conserve la saisie et les filtres", () => {
  const url = "univers=mobilier&stock=1&q=tabel&marque=Vitra&marque=HAY&famille=Tables";
  const filters = parseCatalogQuery(new URLSearchParams(url));
  const page = catalogPageSearch(filters, "table", "a+b=");
  assert.equal(page.toString(), url.replace("tabel", "table") + "&apres=a%2Bb%3D");
  assert.equal(catalogSearch(filters).toString(), url);
  assert.equal(catalogPageSearch(filters, null, "2").toString(), url + "&apres=2");
});

test("pièces détachées : ni univers ni case « en stock »", () => {
  const f = parseCatalogQuery(new URLSearchParams("rayon=pieces&univers=mobilier&stock=1"));
  assert.equal(f.univers, undefined);
  assert.equal(f.enStock, false);
  assert.equal(catalogSearch(f).toString(), "rayon=pieces");
});

test("listes dédoublonnées, tronquées, 30 valeurs au plus", () => {
  const p = new URLSearchParams();
  for (let i = 0; i < 40; i++) p.append("marque", `M${i % 35}`);
  p.append("marque", "");
  p.append("famille", "x".repeat(200));
  const f = parseCatalogQuery(p);
  assert.equal(f.vendors.length, 30);
  assert.equal(f.types[0].length, 150);
});
