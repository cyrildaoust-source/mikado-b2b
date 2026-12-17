import { csvCell, sheetCsv } from "../app/domain/csv";
import test from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, lineSchema, setDeliveryFee, type Line, type QuoteState } from "../app/domain/quote";
import { findDimensions, sheetRows, splitFinish } from "../app/domain/site-sheet";

const l = (id: string, name: string, extra: Partial<Line> = {}) =>
  lineSchema.parse({
    id, name, qty: 2, price: 100000, discount: 0, vatRate: 21, sku: `SKU-${id}`, vendor: "Maison Exemple",
    sourcePrice: 121000, sourceIncludesTax: true, sourceVatRate: 21, ...extra,
  });

function quote(): QuoteState {
  const s = emptyQuote();
  s.project = "Maison Éloïse";
  s.groups = [
    { id: "g1", section: "Séjour", sectionId: "s1", selected: "b", syncQty: true,
      items: [l("a", "Canapé - Lin écru"), l("b", "Canapé - Velours vert", { detail: "Dimensions : 220 x 95 x 80 cm" })] },
    { id: "g2", section: "Chambre", sectionId: "s2", selected: "c", syncQty: true,
      items: [l("c", "Lot chevets", { qty: 1, price: 40000, parts: [
        { ...l("p1", "Chevet - Chêne"), qty: 2, price: 20000, sourcePrice: 24200 },
      ] })] },
  ];
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  s.extras = [
    { ...l("o1", "Coussin - Rouille", { qty: 3, price: 5000, sourcePrice: 6050 }), selected: true, parent: "g1" },
    { ...l("o2", "Plaid", { qty: 1, price: 9000 }), selected: false, parent: "g1" },
    { ...l("pose", "=HYPERLINK(\"http://x\")", { qty: 1, price: 30000, sourcePrice: null, sku: "" }), selected: true },
  ] as QuoteState["extras"];
  return setDeliveryFee(s, true, "liv", 5);
}

test("bordereau : seuls les choix retenus, par pièce, lots dépliés, sans livraison", () => {
  const rows = sheetRows(quote(), "chantier", null);
  assert.deepEqual(
    rows.map((r) => [r.piece, r.type, r.produit, r.finition, r.reference, r.quantite]),
    [
      ["Séjour", "Produit", "Canapé", "Velours vert", "SKU-b", 2],
      ["Séjour", "Option", "Coussin", "Rouille", "SKU-o1", 3],
      ["Chambre", "Produit", "Lot chevets", "", "", 1],
      ["Chambre", "Élément de lot", "Chevet", "Chêne", "SKU-p1", 2],
      ["Prestations", "Prestation", "=HYPERLINK(\"http://x\")", "", "", 1],
    ],
  );
  assert.equal(rows[0].dimensions, "220 x 95 x 80 cm");
});

test("bordereau chantier : aucun montant, accents gardés, formule neutralisée", () => {
  const csv = sheetCsv(sheetRows(quote(), "chantier", 10), "chantier", { numero: "D-1", projet: "Maison Éloïse", statut: "Non accepté" });
  assert.ok(csv.startsWith("﻿"));
  assert.ok(csv.includes("Séjour;Produit;Canapé;Velours vert;Maison Exemple;SKU-b;2;220 x 95 x 80 cm"));
  assert.ok(!/€|Prix|Coût|Marge|1000|900/.test(csv));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`));
  assert.ok(!/;=/.test(csv));
});

test("bordereau interne : prix client, coût pro et marge ; prestation sans coût", () => {
  const csv = sheetCsv(sheetRows(quote(), "interne", 10), "interne", { numero: "D-1", projet: "P", statut: "S" });
  const line = (start: string) => csv.split("\r\n").find((x) => x.startsWith(start))!;
  assert.ok(line("Séjour;Produit;Canapé").endsWith(";2000,00;1800,00;200,00"));
  assert.ok(line("Chambre;Produit;Lot chevets").endsWith(";400,00;360,00;40,00"));
  assert.ok(line("Chambre;Élément de lot").endsWith(";;;"));
  assert.ok(line("Prestations").endsWith(";300,00;;"));
});

test("bordereau interne : coût de prestation par quantité, sans remise ni diffusion au chantier", () => {
  const s = quote();
  const pose = s.extras.find((e) => e.id === "pose")!;
  pose.qty = 2;
  pose.discount = 10;
  pose.unitCost = 12345;
  const option = s.extras.find((e) => e.id === "o1")!;
  option.unitCost = 1;
  const rows = sheetRows(s, "interne", 10);
  assert.equal(rows.find((r) => r.type === "Option")?.coutPro, 13500);
  const csv = sheetCsv(rows, "interne", { numero: "D-1", projet: "P", statut: "S" });
  assert.match(csv, /^Prestations;.*;540,00;246,90;293,10\r?$/m);
  const chantier = sheetRows(s, "chantier", null);
  assert.ok(chantier.every((r) => !("coutPro" in r)));
  pose.unitCost = 0;
  assert.equal(sheetRows(s, "interne", null).find((r) => r.type === "Prestation")?.coutPro, 0);
});

test("bordereau : outils", () => {
  assert.deepEqual(splitFinish("Chaise - Chêne - Noir"), { produit: "Chaise", finition: "Chêne - Noir" });
  assert.equal(findDimensions("Table 80/120 cm", "<p>L 200 x P 90 cm</p>"), "L 200 x P 90 cm");
  assert.equal(findDimensions("Suspension", "Ø 45 cm"), "Ø 45 cm");
  assert.equal(csvCell("-5+A1"), "'-5+A1");
  assert.equal(csvCell("-140,00"), "-140,00");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("a;b"), '"a;b"');
  assert.equal(csvCell(3), "3");
});
