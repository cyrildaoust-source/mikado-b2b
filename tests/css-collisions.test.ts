import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collisions, bareLayoutClasses, jsxClasses } from "../scripts/collisions-css.mjs";

// Classes de mise en page partagées volontairement par plusieurs écrans
// (boutons, cartes du catalogue, pages de connexion…), relevées le 06/12/2026.
// Une classe nouvelle ne s'ajoute ici que si elle doit vraiment avoir la même
// mise en page partout ; sinon, la renommer (préfixe du composant).
const known: string[] = JSON.parse(
  readFileSync(new URL("./css-collisions.baseline.json", import.meta.url), "utf8"),
);

test("aucune nouvelle classe de mise en page partagée entre deux écrans", () => {
  // SAFETY: collisions() renvoie des objets classe, ecrans, proprietes.
  const fresh = (collisions() as { classe: string; ecrans: string[]; proprietes: string[] }[])
    .filter((c) => !known.includes(c.classe))
    .map((c) => `.${c.classe} (${c.proprietes.join(", ")}) posée par ${c.ecrans.join(", ")}`);
  assert.deepEqual(
    fresh,
    [],
    "Une classe stylée seule (.nom { display… }) est posée par plusieurs écrans : " +
      "sa mise en page s'applique partout (bug de la fiche produit, PR 91). " +
      "Renommer la classe du nouveau composant (préfixe du composant) ou la limiter à son parent.",
  );
});

test("la liste des classes partagées ne garde pas de classe disparue", () => {
  // SAFETY: collisions() renvoie des objets avec classe.
  const now = new Set((collisions() as { classe: string }[]).map((c) => c.classe));
  assert.deepEqual(known.filter((c) => !now.has(c)), []);
});

test("le relevé reconnaît le cas de la PR 91", () => {
  const css = ".product-info { display: grid; grid-template-columns: 220px 1fr; }\n@media (max-width: 600px) { .product-info { grid-template-columns: 1fr; } }\n.product-info.is-summary { display: grid; }";
  assert.deepEqual([...bareLayoutClasses(css).keys()], ["product-info"]);
  assert.ok(jsxClasses('<section className="product-info">').has("product-info"));
  assert.ok(jsxClasses('<div className={open ? "product-info open" : "x"}>').has("product-info"));
});
