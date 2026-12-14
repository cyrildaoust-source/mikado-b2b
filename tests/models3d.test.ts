import test from "node:test";
import assert from "node:assert/strict";
import { BRAND_LIBRARIES, parseModelRequestFormats, parseModels3d, productModels3d } from "../app/domain/models3d";
import type { RawMetafield } from "../app/domain/specs";

const field = (value: string): RawMetafield => ({
  namespace: "custom",
  key: "models_3d",
  type: "json",
  value,
  definition: { name: "Modèles 3D" },
});
const libraries = {
  HAY: { url: "https://hay.example/3d", access: "public" as const, formats: ["DWG"] },
};

test("fichiers du métachamp : https seulement, formats en capitales, doublons retirés", () => {
  const m = parseModels3d(
    JSON.stringify({
      files: [
        { format: "dwg", url: "https://cdn.example/a.dwg" },
        { format: "DWG", url: "https://cdn.example/a.dwg" },
        { format: "SKP", url: "http://cdn.example/a.skp" },
        { format: "<script>", url: "https://cdn.example/b.obj" },
        { format: "3DS", url: "javascript:alert(1)" },
      ],
      page: "https://brand.example/produit",
    }),
  );
  assert.deepEqual(m, {
    files: [{ format: "DWG", url: "https://cdn.example/a.dwg" }],
    page: "https://brand.example/produit",
  });
});

test("une liste seule est admise, une valeur cassée est ignorée", () => {
  assert.equal(parseModels3d('[{"format":"OBJ","url":"https://x.example/m.obj"}]').files.length, 1);
  assert.deepEqual(parseModels3d("{pas du json"), { files: [] });
  assert.deepEqual(parseModels3d('"texte"'), { files: [] });
  assert.deepEqual(parseModels3d(null), { files: [] });
});

test("la fiche passe avant la bibliothèque de la marque", () => {
  const own = productModels3d(
    [field('{"files":[{"format":"DWG","url":"https://x.example/m.dwg"}]}')],
    "HAY",
    libraries,
  );
  assert.equal(own?.files.length, 1);
  assert.equal(own?.library, undefined);
  const lib = productModels3d([], "HAY", libraries);
  assert.equal(lib?.library?.url, "https://hay.example/3d");
  assert.equal(lib?.library?.vendor, "HAY");
  assert.equal(productModels3d([], "Marque sans source", libraries), null);
});

test("le métachamp texte des modèles 3D ne s'affiche pas dans les caractéristiques", async () => {
  const { productSpecs } = await import("../app/domain/specs");
  const groups = productSpecs([
    { ...field('{"files":[]}'), type: "multi_line_text_field" },
  ]);
  assert.equal(groups.flatMap((g) => g.specs).length, 0);
});

test("la page Muuto de la médiathèque garde son fragment", () => {
  const page = "https://download.muuto.com/digitalshowroom/#/product/255769659278806?tag=573684022989939";
  assert.deepEqual(parseModels3d(JSON.stringify({ files: [], page })), { files: [], page });
});

test("Fermob et Serax ont une bibliothèque 3D", () => {
  assert.equal(BRAND_LIBRARIES.Fermob.access, "free_account");
  assert.equal(BRAND_LIBRARIES.Serax.url, "https://media.serax.com/");
});

test("Vitra : modèles 3D sur demande, sans bibliothèque", () => {
  assert.deepEqual(productModels3d([], "Vitra"), { files: [], onRequest: { vendor: "Vitra" } });
});

test("une fiche Vitra avec ses propres fichiers les montre", () => {
  const value = JSON.stringify({ files: [{ format: "DWG", url: "https://example.com/a.dwg" }] });
  assert.deepEqual(productModels3d([field(value)], "Vitra"), {
    files: [{ format: "DWG", url: "https://example.com/a.dwg" }],
  });
});

test("marque réservée aux revendeurs : bibliothèque et demande", () => {
  const m = productModels3d([], "Ethnicraft");
  assert.equal(m?.library?.access, "dealer_login");
  assert.deepEqual(m?.onRequest, { vendor: "Ethnicraft" });
});

test("formats demandés : seuls les formats connus, sans doublon", () => {
  assert.deepEqual(parseModelRequestFormats(["dwg2d", "revit", "dwg2d", "glb", 3]), ["dwg2d", "revit"]);
  assert.deepEqual(parseModelRequestFormats("skp"), ["skp"]);
  assert.deepEqual(parseModelRequestFormats(null), []);
});
