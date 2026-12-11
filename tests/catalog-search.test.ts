import test from "node:test";
import assert from "node:assert/strict";
import {
  didYouMean,
  distance,
  fold,
  groupVersions,
  search,
  versionsOf,
} from "../app/domain/catalog-search";

const fabrics = ["Cento", "Credo", "Dumet", "Hola", "Iroko 2", "Laser RE", "Cuir Premium F"];
const titles = [
  ...fabrics.map((f) => `Fauteuil Bascule Highback ${f}`),
  ...fabrics.map((f) => `Fauteuil Bascule Highback ${f} & Ottoman`),
  ...fabrics.map((f) => `Fauteuil Repos ${f}`),
  ...fabrics.map((f) => `Canapé Mariposa 3 places ${f}`),
  ...fabrics.map((f) => `Chaise Mikado ${f}`),
  "Table basse Noguchi",
  "Table Noguchi Dining",
  "Table Prouvé EM 180 × 90 cm",
  "Table Prouvé EM 200 × 90 cm",
  "Canapé Alcove Highback 2 places Laser RE",
  "Canapé Alcove Highback 2 places Cento",
];

test("accents, œ et ponctuation ne comptent pas", () => {
  assert.equal(fold("Studio Œ — Prouvé’s"), "studio oe prouve s");
});

test("distance d'édition avec interversion", () => {
  assert.equal(distance("nogushi", "noguchi"), 1);
  assert.equal(distance("eams", "eames"), 1);
  assert.equal(distance("tabel", "table"), 1);
  assert.ok(distance("table", "chaise") > 2);
});

test("une fiche par tissu se range sous son modèle, le tissu au milieu du titre compris", () => {
  const v = versionsOf(titles);
  assert.deepEqual(v.get("Fauteuil Bascule Highback Credo"), {
    model: "Fauteuil Bascule Highback",
    version: "Credo",
  });
  assert.deepEqual(v.get("Fauteuil Bascule Highback Iroko 2 & Ottoman"), {
    model: "Fauteuil Bascule Highback & Ottoman",
    version: "Iroko 2",
  });
  assert.equal(v.get("Fauteuil Repos Cuir Premium F")?.version, "Cuir Premium F");
  assert.equal(v.get("Canapé Alcove Highback 2 places Laser RE")?.version, "Laser RE");
});

test("les modèles distincts restent séparés", () => {
  const v = versionsOf(titles);
  assert.deepEqual(v.get("Table basse Noguchi"), { model: "Table basse Noguchi", version: "" });
  assert.equal(v.get("Table Prouvé EM 180 × 90 cm")?.version, "");
  const groups = groupVersions(
    titles.map((title) => ({ title, vendor: "Vitra" })),
    new Map([["Vitra", titles]]),
  );
  const models = groups.map((g) => g.model);
  assert.ok(models.includes("Fauteuil Bascule Highback"));
  assert.ok(models.includes("Fauteuil Bascule Highback & Ottoman"));
  assert.equal(groups.find((g) => g.model === "Fauteuil Repos")?.members.length, 7);
  assert.ok(models.includes("Table basse Noguchi"));
  assert.ok(models.includes("Table Noguchi Dining"));
  assert.equal(groups.reduce((n, g) => n + g.members.length, 0), titles.length);
});

test("une marque n'en regroupe pas une autre", () => {
  const items = [
    ...fabrics.map((f) => ({ title: `Fauteuil Repos ${f}`, vendor: "Vitra" })),
    { title: "Fauteuil Repos Cento", vendor: "Autre" },
  ];
  const groups = groupVersions(items, new Map([["Vitra", titles]]));
  assert.equal(groups.length, 2);
  assert.equal(groups[0].members.length, 7);
});

const catalogue = [
  { title: "Table basse Noguchi", vendor: "Vitra", productType: "Table basse", designer: "Isamu Noguchi", tags: ["noguchi-coffee-table"] },
  { title: "Table Noguchi Dining", vendor: "Vitra", productType: "Table", designer: "Isamu Noguchi" },
  { title: "Fauteuil Bascule Highback Credo", vendor: "Vitra", productType: "Fauteuil", designer: "Studio Œ" },
  { title: "Fauteuil Eames Lounge Chair Cuir", vendor: "Vitra", productType: "Fauteuil", designer: "Charles & Ray Eames" },
  { title: "Lampadaire Akari 10A", vendor: "Vitra", productType: "Lampadaire", designer: "Isamu Noguchi" },
];

test("le designer, le type, une faute ou l'anglais retrouvent la table Noguchi", () => {
  const titlesOf = (q: string) => search(catalogue, q).map((p) => p.title);
  assert.deepEqual(titlesOf("noguchi table"), ["Table basse Noguchi", "Table Noguchi Dining"]);
  assert.ok(titlesOf("nogushi").includes("Table basse Noguchi"));
  assert.equal(titlesOf("table basse")[0], "Table basse Noguchi");
  assert.equal(titlesOf("coffee table")[0], "Table basse Noguchi");
  assert.equal(titlesOf("tables noguchi").length, 2);
  assert.deepEqual(titlesOf("studio oe"), ["Fauteuil Bascule Highback Credo"]);
  assert.deepEqual(titlesOf("eams lounge"), ["Fauteuil Eames Lounge Chair Cuir"]);
  assert.deepEqual(titlesOf("canapé"), []);
});

test("un mot sans résultat reçoit le mot connu le plus proche", () => {
  assert.equal(didYouMean("nogushi", ["Isamu Noguchi", "Vitra"]), "noguchi");
  assert.equal(didYouMean("table nogushi", ["Isamu Noguchi", "Table"]), "table noguchi");
  assert.equal(didYouMean("noguchi", ["Isamu Noguchi"]), null);
  assert.equal(didYouMean("xyzzy", ["Isamu Noguchi"]), null);
});
