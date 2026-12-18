import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { emptyQuote, lineSchema, setDeliveryFee, type Line, type QuoteState } from "../app/domain/quote";
import {
  DOCUMENT_MODELS,
  coverPhotos,
  documentFileName,
  documentImage,
  isFrozenLayout,
  optionsQuery,
  plainText,
  readOptions,
  retainedRooms,
  supplierGroups,
  supplierRows,
} from "../app/domain/documents";
import { QuoteDocument } from "../app/components/QuoteDocument";
import { SupplierDocument } from "../app/components/documents/SupplierDocument";
import { InspirationDocument } from "../app/components/documents/InspirationDocument";

const img = (n: string) => `https://cdn.shopify.com/s/files/${n}.jpg`;
const l = (id: string, name: string, extra: Partial<Line> = {}) =>
  lineSchema.parse({
    id, name, qty: 2, price: 100000, discount: 10, vatRate: 21, sku: `SKU-${id}`, vendor: "Artek",
    image: img(id), detail: "<p>Bouleau <strong>massif</strong>&nbsp;cintré.</p>", variantId: "gid://shopify/ProductVariant/1",
    ...extra,
  });

function quote(): QuoteState {
  const s = emptyQuote();
  s.project = "Maison Delvaux";
  s.client = "Claire Delvaux";
  s.groups = [
    { id: "g1", section: "Séjour", sectionId: "s1", selected: "b", syncQty: true,
      items: [l("a", "Canapé - Lin"), l("b", "Canapé - Velours", { vendor: "Vitra", qty: 1 })] },
    { id: "g2", section: "Chambre", sectionId: "s2", selected: "c", syncQty: true,
      items: [l("c", "Lot chevets", { qty: 2, price: 40000, variantId: null, vendor: undefined, sku: "", image: "", detail: "", parts: [
        { ...l("p1", "Chevet - Chêne - 45 x 40 cm"), qty: 1, price: 20000 },
      ] })] },
  ];
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  s.extras = [
    { ...l("o1", "Coussin - Rouille", { qty: 3, price: 5000 }), selected: true, parent: "g1" },
    { ...l("o2", "Plaid", { qty: 1, price: 9000 }), selected: false, parent: "g1" },
    { ...l("pose", "Pose", { qty: 1, price: 30000, variantId: null, vendor: undefined, sku: "" }), selected: true },
  ] as QuoteState["extras"];
  return setDeliveryFee(s, true, "liv", 5);
}

test("réglages : défauts du modèle, valeurs inconnues ou non proposées ignorées", () => {
  const p = new URLSearchParams("cover=1&images=large&prices=none&groupBy=room&moodboard=1&x=1");
  const o = readOptions("commercial", p);
  assert.equal(o.cover, true);
  assert.equal(o.images, "large");
  assert.equal(o.prices, "lines", "« sans prix » n'est pas proposé pour le devis commercial");
  assert.equal(o.moodboard, false, "pas de mood board dans le devis commercial");
  assert.equal(readOptions("fournisseur", p).groupBy, "room");
  assert.equal(readOptions("fournisseur", new URLSearchParams("prices=lines")).prices, "none", "jamais de prix au fournisseur");
  assert.equal(optionsQuery("commercial", o), "cover=1&images=large");
  assert.deepEqual(readOptions("commercial", new URLSearchParams(optionsQuery("commercial", o))), o);
});

test("le devis commercial aux réglages d'origine est le PDF figé", () => {
  assert.equal(isFrozenLayout("commercial", DOCUMENT_MODELS.commercial.defaults), true);
  assert.equal(isFrozenLayout("commercial", { ...DOCUMENT_MODELS.commercial.defaults, cover: true }), false);
  assert.equal(isFrozenLayout("inspiration", DOCUMENT_MODELS.inspiration.defaults), false);
});

test("devis commercial : sans réglage, le même document qu'avant", () => {
  const s = quote();
  const props = { state: s, number: "D1", version: 1, issuedAt: new Date(0) };
  const plain = renderToStaticMarkup(createElement(QuoteDocument, props));
  const same = renderToStaticMarkup(createElement(QuoteDocument, { ...props, layout: DOCUMENT_MODELS.commercial.defaults }));
  assert.equal(plain, same);
  assert.match(plain, /PRIX UNITAIRE/);
  assert.match(plain, /SKU-b/);
  assert.match(plain, /Canapé - Lin/);
});

test("devis commercial : alternatives masquées, références, prix par pièce ou total seul", () => {
  const s = quote();
  const render = (q: string) =>
    renderToStaticMarkup(createElement(QuoteDocument, { state: s, number: "D1", version: 1, issuedAt: new Date(0), layout: readOptions("commercial", new URLSearchParams(q)) }));
  const noAlt = render("alternatives=0&references=0&descriptions=1&images=none");
  assert.doesNotMatch(noAlt, /Canapé - Lin/);
  assert.doesNotMatch(noAlt, /Plaid/);
  assert.doesNotMatch(noAlt, /SKU-/);
  assert.doesNotMatch(noAlt, /<img/);
  assert.match(noAlt, /Bouleau massif cintré\./);
  const rooms = render("prices=rooms");
  assert.doesNotMatch(rooms, /PRIX UNITAIRE/);
  assert.match(rooms, /Sous-total Séjour/);
  assert.doesNotMatch(rooms, /Écart/);
  const total = render("prices=total");
  assert.doesNotMatch(total, /MONTANT|Sous-total|Sommaire|Options et prestations retenues|Ajustement d’arrondi fiscal/);
  assert.match(total, /Total TVAC/);
});

test("description Shopify en texte, coupée au mot", () => {
  assert.equal(plainText("<p>Un&nbsp;<b>beau</b> fauteuil</p><ul><li>chêne</li></ul>"), "Un beau fauteuil\n· chêne");
  const long = plainText(`<p>${"mot ".repeat(200)}</p>`, 50);
  assert.ok(long.length <= 51 && long.endsWith("…"));
  assert.equal(plainText("&lt;script&gt; &#233;t&eacute;"), "<script> été");
});

test("photos admises : CDN Shopify et images intégrées seulement", () => {
  assert.equal(documentImage(img("x")), img("x"));
  assert.equal(documentImage("https://exemple.be/x.jpg"), "");
  assert.equal(documentImage("javascript:alert(1)"), "");
  assert.ok(documentImage("data:image/svg+xml;utf8,<svg/>"));
  assert.deepEqual(coverPhotos(quote()), [img("b"), img("p1")]);
});

test("pièces retenues : produit choisi et ses options, budget HTVA", () => {
  const rooms = retainedRooms(quote());
  assert.deepEqual(rooms.map((r) => [r.title, r.products.map((p) => p.produit)]), [
    ["Séjour", ["Canapé"]],
    ["Chambre", ["Lot chevets"]],
  ]);
  assert.deepEqual(rooms[0].products[0].options.map((o) => o.name), ["Coussin - Rouille"]);
  assert.equal(rooms[0].total, 90000 + 13500);
});

test("fiche fournisseur : lots dépliés, options du catalogue, sans prestation ni livraison", () => {
  const s = quote();
  assert.deepEqual(supplierRows(s).map((r) => [r.marque, r.produit, r.finition, r.quantite, r.lot ?? "", r.dimensions]), [
    ["Vitra", "Canapé", "Velours", 1, "", ""],
    ["Artek", "Coussin", "Rouille", 3, "", ""],
    ["Artek", "Chevet", "Chêne - 45 x 40 cm", 2, "Lot chevets", "45 x 40 cm"],
  ]);
  assert.deepEqual(supplierGroups(s, "brand").map((g) => [g.title, g.units]), [["Artek", 5], ["Vitra", 1]]);
  assert.deepEqual(supplierGroups(s, "room").map((g) => g.title), ["Séjour", "Chambre"]);
  const html = renderToStaticMarkup(createElement(SupplierDocument, { state: s, options: DOCUMENT_MODELS.fournisseur.defaults, number: "D1", versionLabel: "Version R1" }));
  assert.doesNotMatch(html, /€/, "aucun prix");
  assert.doesNotMatch(html, /Pose/);
  assert.match(html, /Élément du lot « Lot chevets »/);
});

test("présentation inspiration : produits retenus, budget selon le réglage", () => {
  const s = quote();
  const render = (q: string) =>
    renderToStaticMarkup(createElement(InspirationDocument, { state: s, options: readOptions("inspiration", new URLSearchParams(q)), boards: [{ room: "s1", src: "data:image/jpeg;base64,AA==" }], number: "D1", versionLabel: "Version R1" }));
  const html = render("");
  assert.doesNotMatch(html, /Lin/, "pas d'alternative non retenue");
  assert.match(html, /Budget de la pièce/);
  assert.match(html, /Mood board Séjour/);
  assert.doesNotMatch(render("prices=none"), /€/);
  assert.doesNotMatch(render("moodboard=0"), /Mood board/);
});

test("nom de fichier lisible et sûr", () => {
  assert.equal(documentFileName("D2026/014", "fournisseur", "R2"), "D2026-014 fiche fournisseur R2");
});

test("présentations : inspiration et couverture dans la langue du client, fiche fournisseur dans celle du bureau", async () => {
  const { DocumentCover } = await import("../app/components/documents/DocumentCover");
  const s = { ...quote(), language: "nl" as const };
  const deck = renderToStaticMarkup(
    createElement(InspirationDocument, { state: s, options: readOptions("inspiration", new URLSearchParams("prices=rooms")), boards: [], number: "D1", versionLabel: "Versie 1" }),
  );
  assert.match(deck, /Projectbudget/);
  assert.match(deck, /Totaal excl\. btw|excl\. btw/);
  assert.doesNotMatch(deck, /Budget du projet|Quantité/);
  const cover = renderToStaticMarkup(
    createElement(DocumentCover, { state: { ...s, validity: "2027-01-13" }, title: "Offerte", number: "D1", versionLabel: "Versie 1", issuedAt: "2026-12-13", photos: [], landscape: false, validity: true }),
  );
  assert.match(cover, /Voor/);
  assert.match(cover, /13 december 2026/);
  assert.match(cover, /13\/01\/2027/);
  const sheet = renderToStaticMarkup(
    createElement(SupplierDocument, { state: s, options: DOCUMENT_MODELS.fournisseur.defaults, number: "D1", versionLabel: "Revision 1", lang: "en" }),
  );
  assert.match(sheet, /Supplier order sheet/);
  assert.match(sheet, /Item and configuration/);
  assert.doesNotMatch(sheet, /Fiche de commande|Référence/);
  const fr = renderToStaticMarkup(
    createElement(SupplierDocument, { state: quote(), options: DOCUMENT_MODELS.fournisseur.defaults, number: "D1", versionLabel: "Version R1" }),
  );
  assert.match(fr, /Fiche de commande fournisseur/);
  assert.match(fr, /articles · \d+ pièces à commander/);
});
