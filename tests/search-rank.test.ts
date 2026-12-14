import { test } from "node:test";
import assert from "node:assert/strict";
import { rankBySearch } from "../app/domain/search-rank";

// Test complet du 14/12/2026 : le titre et la catégorie passent devant.
test("recherche : les tables avant les tabourets, le nom exact en tête", () => {
  const items = [
    { title: "Tabouret Bar Stool", productType: "Tabourets" },
    { title: "Boîte de rangement Table Top", productType: "Rangement" },
    { title: "Lampe de table Panthella", productType: "Lampes de table" },
    { title: "Table basse Bebop", productType: "Tables basses" },
    { title: "Palissade Cone Table", productType: "Tables" },
  ];
  const names = (q: string) => rankBySearch(items, q).map((i) => i.title);
  assert.equal(names("table basse")[0], "Table basse Bebop");
  assert.equal(names("Palissade Cone Table")[0], "Palissade Cone Table");
  const tables = names("tables");
  assert.ok(tables.indexOf("Tabouret Bar Stool") > tables.indexOf("Palissade Cone Table"));
  assert.equal(tables.at(-1), "Tabouret Bar Stool");
  // Sans recherche : l'ordre reçu.
  assert.deepEqual(rankBySearch(items, ""), items);
});
