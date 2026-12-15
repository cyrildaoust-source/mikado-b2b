import test from "node:test";
import assert from "node:assert/strict";
import { KVADRAT_IMAGE, kvadratPages, parseKvadratPage } from "../app/domain/kvadrat-colours";
import { thumbUrl } from "../app/domain/sample-stock";

// Extrait d'une page kvadrat.dk relevée le 13/12/2026 (identifiants raccourcis).
const PAGE =
  `{&quot;hexCode&quot;:&quot;FFFFFF&quot;,&quot;images&quot;:[{&quot;name&quot;:&quot;Colour setting image - Hallingdal 65 - 1000;;;0100;&quot;,&quot;url&quot;:&quot;https://kvadrat-imageresizer.azureedge.net/iri/862BD5DE-2C30-4A1B-9F00AA11BB22CC33&quot;},` +
  `{&quot;name&quot;:&quot;Tileable images - Hallingdal 65 - 1000;;;0100;&quot;,&quot;url&quot;:&quot;https://kvadrat-imageresizer.azureedge.net/iri/AAAAAAAA-0000-0000-000000000000AAAA&quot;}]}` +
  `{&quot;hexCode&quot;:&quot;898D8D&quot;,&quot;images&quot;:[{&quot;name&quot;:&quot;Colour setting image - Hallingdal 65 - 1000;;;0126;&quot;,&quot;url&quot;:&quot;https://kvadrat-imageresizer.azureedge.net/iri/6F5C33C3-41A2-48B1-9DF234F9D09D62D0&quot;}]}`;

test("Kvadrat : une vignette par couleur, tirée de la page de la collection", () => {
  const m = parseKvadratPage(PAGE);
  assert.deepEqual([...m.keys()], ["0100", "0126"]);
  assert.match(m.get("0126")!, /iri\/6F5C33C3-41A2-48B1-9DF234F9D09D62D0\?width=240/);
  for (const url of m.values()) assert.ok(KVADRAT_IMAGE.test(url), url);
  // Extrait de mikado.pro_kvadrat (importateur, config/outil_pro/kvadrat.yaml).
  const pages = {
    "steelcut trio": ["2965-steelcut-trio-3"],
    divina: ["1200-divina-3", "1078-divina", "1219-divina-md"],
  };
  assert.deepEqual(kvadratPages(pages, "Steelcut Trio"), ["https://www.kvadrat.dk/en/products/upholstery/2965-steelcut-trio-3"]);
  assert.equal(kvadratPages(pages, "Divina").length, 3);
  assert.deepEqual(kvadratPages(pages, "Inconnu"), []);
  assert.match(thumbUrl({ vendor: "Kvadrat", model: "Hallingdal", finish: "0126", kind: "carte" }), /marque=Kvadrat&modele=Hallingdal&finition=0126/);
});
