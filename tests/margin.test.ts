import test from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, lineSchema, setDeliveryFee, type Line, type QuoteState } from "../app/domain/quote";
import { lineMargin, marginWarning, projectMargin } from "../app/domain/margin";

// 1 000 € HTVA au catalogue (1 210 € TVAC).
const sofa = (extra: Partial<Line> = {}) =>
  lineSchema.parse({
    id: "a", name: "Canapé", qty: 1, price: 100000, discount: 0, vatRate: 21,
    sourcePrice: 121000, sourceIncludesTax: true, sourceVatRate: 21, ...extra,
  });

function quote(lines: ReturnType<typeof sofa>[]): QuoteState {
  const s = emptyQuote();
  s.groups = lines.map((l, i) => ({
    id: `g${i}`, section: "Salon", sectionId: "s", selected: l.id, syncQty: true, items: [l],
  }));
  return s;
}

test("marge : 1 000 € moins 10 % au client contre 900 € pro, marge nulle", () => {
  const m = lineMargin(sofa({ discount: 10 }), 10);
  assert.deepEqual(m, { sale: 90000, cost: 90000, margin: 0, percent: 0 });
  assert.equal(marginWarning(m, null), "Marge nulle");
});

test("marge : remise client plus forte que la remise pro, marge négative", () => {
  const m = lineMargin(sofa({ discount: 15 }), 10);
  assert.equal(m.margin, -5000);
  assert.equal(marginWarning(m, null), "Marge négative");
});

test("marge : prix catalogue, 10 % de marge, sous un seuil de 15 %", () => {
  const m = lineMargin(sofa(), 10);
  assert.equal(m.margin, 10000);
  assert.equal(m.percent, 10);
  assert.equal(marginWarning(m, null), null);
  assert.equal(marginWarning(m, 10), null);
  assert.equal(marginWarning(m, 15), "Sous votre seuil de 15 %");
});

test("marge du projet : livraison comprise des deux côtés", () => {
  const s = setDeliveryFee(quote([sofa()]), true, "liv", 5);
  const m = projectMargin(s, 10);
  // Client : 1 000 + 50 ; Mikado Deco : 900 + 45.
  assert.equal(m.sale, 105000);
  assert.equal(m.cost, 94500);
  assert.equal(m.margin, 10500);
  assert.equal(m.percent, 10);
  assert.equal(m.outside, 0);
});

test("marge du projet : ligne saisie à la main et prestation hors calcul, nommées", () => {
  const manual = lineSchema.parse({ id: "m", name: "Table sur mesure", qty: 1, price: 50000, discount: 0, vatRate: 21, sourcePrice: null });
  const s = quote([sofa(), manual]);
  s.extras = [
    // SAFETY: une ligne du devis à laquelle on ajoute selected est une extra.
    { ...lineSchema.parse({ id: "pose", name: "Pose", qty: 1, price: 30000, discount: 0, vatRate: 21 }), selected: true } as QuoteState["extras"][number],
  ];
  const m = projectMargin(s, 10);
  assert.equal(m.sale, 100000);
  assert.equal(m.cost, 90000);
  assert.equal(m.outside, 2);
  assert.equal(m.outsideAmount, 80000);
});

test("marge du projet : seule l'alternative retenue compte", () => {
  const s = quote([sofa()]);
  s.groups[0].items.push(sofa({ id: "b", price: 150000, sourcePrice: 181500 }));
  s.groups[0].selected = "b";
  const m = projectMargin(s, 10);
  assert.equal(m.sale, 150000);
  assert.equal(m.cost, 135000);
});

test("marge du projet : la livraison des lignes hors catalogue reste hors calcul", () => {
  const manual = lineSchema.parse({ id: "m", name: "Étagère sur mesure", qty: 1, price: 50000, discount: 0, vatRate: 21, sourcePrice: null });
  const s = setDeliveryFee(quote([sofa(), manual]), true, "liv", 5);
  const m = projectMargin(s, 10);
  // Client : 1 000 + 5 % ; Mikado Deco : 900 + 5 %. L'étagère et sa part de livraison sont à part.
  assert.equal(m.sale, 105000);
  assert.equal(m.cost, 94500);
});
