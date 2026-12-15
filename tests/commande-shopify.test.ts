import test from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, lineSchema, setDeliveryFee } from "../app/domain/quote";
import { draftInput } from "../app/services/shopify-api.server";
import {
  decisionOrderRef,
  decisionOrderState,
  decisionTag,
  orderFromDecision,
} from "../app/services/conversion.server";

// Audit S1 (15/12/2026) : la commande Shopify créée depuis « À facturer »
// reprend la composition acceptée par le client, pas le devis de travail.
const line = (id: string, price: number) =>
  lineSchema.parse({ id, name: id, qty: 1, price, discount: 0, vatRate: 21, priceConfirmed: true });

function revision() {
  let s = emptyQuote();
  s.schemaVersion = 2;
  s.groups = [
    { id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true, items: [line("a", 100000), line("b", 80000)] },
  ];
  s.extras = [{ ...line("opt", 20000), selected: false, parent: "g" }];
  s = setDeliveryFee(s, true, "liv", 5);
  return JSON.stringify(s);
}

const address = JSON.stringify({
  address1: "Avenue Brugmann 12",
  address2: "",
  zip: "1180",
  city: "Uccle",
  countryCode: "BE",
  phone: "+32 470 00 00 00",
});

test("S1 : la commande reprend l'alternative, l'option et l'adresse données à la commande", () => {
  const state = decisionOrderState(revision(), JSON.stringify({ groups: { g: "b" }, options: { opt: true } }), address);
  const ref = decisionOrderRef({ number: "D-2026-0012", publishedNumber: 2, direct: false, client: "Anne Dupont", billedNet: null });
  const input = draftInput(state, ref, decisionTag(7));
  const ids = input.lineItems.map((l) => l.uuid);
  assert.ok(ids.includes("b") && ids.includes("opt") && ids.includes("liv"));
  assert.ok(!ids.includes("a"));
  assert.deepEqual(input.tags, ["mikado-devis", "mikado-decision-7"]);
  assert.equal(input.visibleToCustomer, false);
  assert.equal(input.shippingAddress.city, "Uccle");
  assert.ok(input.note.startsWith("D-2026-0012 / R2 · accord de Anne Dupont\n"));
});

test("S1 : la note dit ce que Mikado Deco facture à l'architecte", () => {
  const ref = decisionOrderRef({ number: "D-1", publishedNumber: 1, direct: true, client: "Paul Martin", billedNet: 123456 });
  assert.match(ref, /^D-1 \/ R1 · commande directe de Paul Martin · facturé à l'architecte 1\s?234,56\s€ HTVA au prix pro$/);
});

test("S1 : sans boutique connectée (démo), aucune commande n'est créée", async () => {
  await assert.rejects(orderFromDecision("demo.local", 1, null), /Boutique non connectée/);
});

// Audit S2 : statut du programme et remise publiés sur l'entreprise Shopify.
test("S2 : mutation du statut sur l'entreprise, espace mikado_pro", async () => {
  const { statusMutation, emailQuery } = await import("../app/services/program-status.server");
  const m = statusMutation("gid://shopify/Company/42", { name: "Chêne", discount: 12.5 });
  assert.match(m.query, /metafieldsSet\(metafields: \$metafields\)/);
  assert.deepEqual(m.variables.metafields, [
    { ownerId: "gid://shopify/Company/42", namespace: "mikado_pro", key: "statut", type: "single_line_text_field", value: "Chêne" },
    { ownerId: "gid://shopify/Company/42", namespace: "mikado_pro", key: "remise", type: "number_decimal", value: "12.5" },
  ]);
  assert.equal(emailQuery('a"b@x.be'), 'email:"a\\"b@x.be"');
});

test("S2 : rien n'est appelé sans boutique connectée", async () => {
  const { publishOfficeStatus, publishAllStatuses } = await import("../app/services/program-status.server");
  assert.equal(await publishOfficeStatus("demo.local", 1, null), "demo");
  assert.deepEqual(await publishAllStatuses("demo.local", null), { written: 0, failed: 0 });
});
