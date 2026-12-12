import test from "node:test";
import assert from "node:assert/strict";
import { acceptanceTexts, LEGAL_TEXTS_SINCE } from "../app/domain/acceptance-pdf";

const after = new Date(LEGAL_TEXTS_SINCE.getTime() + 1000);
const before = new Date(LEGAL_TEXTS_SINCE.getTime() - 1000);

test("acceptation d'avant le 12/12/2026 : les textes cochés à l'époque", () => {
  const t = acceptanceTexts({ acceptedAt: before, seller: { name: "Atelier A", address: "", email: "", website: "", vat: "", kind: "firm" }, consumer: true });
  assert.match(t.terms, /Mikado Deco/);
  assert.match(t.firm, /ferme/);
});

test("client d'un bureau : conditions du bureau, rétractation d'un particulier", () => {
  const seller = { name: "Atelier A", address: "", email: "", website: "", vat: "", kind: "firm" as const };
  const t = acceptanceTexts({ acceptedAt: after, seller, consumer: true });
  assert.equal(t.terms, "J'accepte les conditions de vente de Atelier A indiquées dans cette proposition.");
  assert.match(t.firm, /fabriqués à ma demande/);
  assert.match(t.note, /14 jours/);
  const withUrl = acceptanceTexts({ acceptedAt: after, seller: { ...seller, termsUrl: "https://a.be/cgv" }, consumer: false });
  assert.equal(withUrl.terms, "J'accepte les conditions de vente de Atelier A.");
  assert.match(withUrl.firm, /ferme/);
  assert.equal(withUrl.note, "");
  assert.match(withUrl.link, /a\.be\/cgv/);
});

test("devis de Mikado Deco : conditions générales de Mikado Deco", () => {
  const t = acceptanceTexts({ acceptedAt: after, seller: null, consumer: false });
  assert.match(t.terms, /conditions générales de vente de Mikado Deco/);
});
