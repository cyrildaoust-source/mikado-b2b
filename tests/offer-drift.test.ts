import test from "node:test";
import assert from "node:assert/strict";
import { liveOlderLink, offerChanged, offerFingerprint } from "../app/domain/offer-drift";
import { emptyQuote, lineSchema, type QuoteState } from "../app/domain/quote";

function quote(fabric: string, price: number): QuoteState {
  const s = emptyQuote();
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  s.groups = [
    {
      id: "g",
      section: "Salon",
      sectionId: "s",
      selected: "a",
      syncQty: true,
      items: [lineSchema.parse({ id: "a", name: `Canapé - ${fabric}`, sku: fabric, qty: 1, price, discount: 0, vatRate: 21 })],
    },
  ] as QuoteState["groups"];
  return s;
}

test("test de la variante : un tissu changé après l'envoi change l'offre", () => {
  const sent = quote("Tissu catégorie 1", 239900);
  assert.equal(offerChanged(sent, quote("Tissu catégorie 1", 239900)), false);
  assert.equal(offerChanged(sent, quote("Tissu catégorie 5", 418900)), true);
  const other = { ...quote("Tissu catégorie 1", 239900), delivery: "Fin février", validity: "2027-01-31" };
  assert.equal(offerFingerprint(sent), offerFingerprint(other));
});

test("test de la variante : lien encore ouvert sur une révision plus ancienne", () => {
  const share = { replaced: false, expired: false, version: 2 };
  assert.equal(liveOlderLink({ status: "draft", version: 3, ready: false, share }), true);
  assert.equal(liveOlderLink({ status: "draft", version: 2, ready: true, share }), false);
  assert.equal(liveOlderLink({ status: "draft", version: 3, ready: true, share }), false);
  assert.equal(liveOlderLink({ status: "draft", version: 3, ready: false, share: { ...share, replaced: true } }), false);
  assert.equal(liveOlderLink({ status: "draft", version: 3, ready: false, share: { ...share, expired: true } }), false);
  assert.equal(liveOlderLink({ status: "accepted", version: 3, ready: false, share }), false);
  assert.equal(liveOlderLink({ status: "draft", version: 3, ready: false, share: null }), false);
});
