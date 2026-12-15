import test from "node:test";
import assert from "node:assert/strict";
import {
  BRAND_LIBRARIES,
  PCON_CATALOGS,
  parseModelRequestFormats,
  parseModels3d,
  pconLink,
  productModels3d,
} from "../app/domain/models3d";
import { summarizeModels3dUsage } from "../app/domain/models3d-usage";
import type { RawMetafield } from "../app/domain/specs";

const field = (value: string): RawMetafield => ({
  namespace: "custom",
  key: "models_3d",
  type: "json",
  value,
  definition: { name: "Modèles 3D" },
});
const libraries = new Map([
  ["HAY", { url: "https://hay.example/3d", access: "public" as const, formats: ["DWG"] }],
]);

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

test("Serax a une bibliothèque 3D, Fermob passe par pCon", () => {
  assert.equal(BRAND_LIBRARIES.get("Serax")?.url, "https://media.serax.com/");
  assert.equal(BRAND_LIBRARIES.get("Fermob"), undefined);
  assert.deepEqual(productModels3d([], "Fermob"), { files: [], pcon: { vendor: "Fermob" } });
});

test("Vitra : modèles 3D sur demande, sans bibliothèque", () => {
  assert.deepEqual(productModels3d([], "Vitra"), {
    files: [],
    onRequest: { vendor: "Vitra" },
    pcon: { vendor: "Vitra" },
  });
});

test("une fiche Vitra avec ses propres fichiers les montre", () => {
  const value = JSON.stringify({ files: [{ format: "DWG", url: "https://example.com/a.dwg" }] });
  assert.deepEqual(productModels3d([field(value)], "Vitra"), {
    files: [{ format: "DWG", url: "https://example.com/a.dwg" }],
    pcon: { vendor: "Vitra" },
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

test("pCon : bouton pour une marque qui a un catalogue, à côté de sa bibliothèque", () => {
  const m = productModels3d([], "HAY");
  assert.deepEqual(m?.pcon, { vendor: "HAY" });
  assert.equal(m?.library?.vendor, "HAY");
  const own = productModels3d(
    [field('{"files":[{"format":"DWG","url":"https://x.example/m.dwg"}]}')],
    "HAY",
  );
  assert.equal(own?.files.length, 1);
  assert.deepEqual(own?.pcon, { vendor: "HAY" });
  assert.equal(productModels3d([], "Marque sans source")?.pcon, undefined);
});

test("pCon : chaque adresse est une page de marque de pCon.catalog", () => {
  for (const [vendor, url] of Object.entries(PCON_CATALOGS)) {
    assert.match(url, /^https:\/\/catalogs\.pcon-solutions\.com\/welcome\/o-[0-9a-f]{32}$/, vendor);
  }
  assert.ok(PCON_CATALOGS.HAY && PCON_CATALOGS.Fermob);
});

test("pCon : le lien passe par l'outil pour compter l'ouverture", () => {
  assert.equal(pconLink("Martinelli Luce", "123"), "/app/pcon/Martinelli%20Luce?p=123");
});

test("pCon : seules les ouvertures des architectes comptent", () => {
  const rows = [
    { kind: "models3d.pcon", actor: "user:1", detail: '{"vendor":"HAY"}' },
    { kind: "models3d.pcon", actor: "user:1", detail: '{"vendor":"HAY"}' },
    { kind: "models3d.pcon", actor: "user:2", detail: '{"vendor":"Fermob"}' },
    { kind: "models3d.pcon", actor: "user:9", detail: '{"vendor":"HAY"}' },
    { kind: "models3d.pcon", actor: null, detail: '{"vendor":"HAY"}' },
    { kind: "models3d.request", actor: "user:2", detail: "{}" },
  ];
  assert.deepEqual(summarizeModels3dUsage(rows, new Set(["user:1", "user:2"])), {
    pconOpens: 3,
    pconArchitects: 2,
    pconByVendor: [
      { vendor: "HAY", opens: 2 },
      { vendor: "Fermob", opens: 1 },
    ],
    requests: 1,
  });
});
