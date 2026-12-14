import test from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, fiscalTotals, lineSchema, setDeliveryFee } from "../app/domain/quote";
import { clientQuote, fromClientQuote } from "../app/domain/client-quote";
import { applyChoices } from "../app/domain/proposal";

test("lien client : liste blanche, sans identifiants Shopify ni données internes", () => {
  let s = emptyQuote();
  s.client = "Anne Dupont";
  s.email = "anne@example.be";
  s.customerId = "gid://shopify/Customer/42";
  s.customerVat = "BE0123456789";
  s.shipping = { ...s.shipping, address1: "Rue secrète 1" };
  s.groups = [
    {
      id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
      items: [
        lineSchema.parse({
          id: "a", name: "Canapé", sku: "INT-SKU-9", qty: 2, price: 100000, discount: 10, vatRate: 21,
          variantId: "gid://shopify/ProductVariant/77", sourcePrice: 121000,
          sourceIncludesTax: true, sourceVatRate: 21, family: "Canapés",
        }),
      ],
    },
  ];
  s = setDeliveryFee(s, true, "liv", 5);
  s.phone = "0470 99 88 77";
  const sent = JSON.stringify(clientQuote(s));
  assert.ok(sent.includes("Rue secrète 1"));
  // 1 210,00 € TVAC est le prix public du site : il peut partir (règle TVAC du 27/11).
  // L'adresse de livraison part (14/12/2026) : elle est déjà sur le PDF du même
  // lien, et le client la confirme en acceptant. Le téléphone reste interne.
  for (const secret of ["gid://", "INT-SKU-9", "anne@example.be", "BE0123456789", "0470 99 88 77", "Canapés", "sourcePrice", "variantId", "customerId"])
    assert.ok(!sent.includes(secret), `fuite : ${secret}`);
  // Les montants du client restent exacts.
  const back = fromClientQuote(JSON.parse(sent));
  assert.deepEqual(
    fiscalTotals(applyChoices(back, {})),
    fiscalTotals(applyChoices(s, {})),
  );
});

test("lien client : même total TVAC que le devis pour une ligne au prix de la boutique", () => {
  const s = emptyQuote();
  s.groups = [
    {
      id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
      items: [
        lineSchema.parse({
          id: "a", name: "Chaise", qty: 2, price: 4132, discount: 0, vatRate: 21,
          sourcePrice: 5000, sourceIncludesTax: true, sourceVatRate: 21, exactGross: true,
        }),
      ],
    },
  ];
  const back = fromClientQuote(JSON.parse(JSON.stringify(clientQuote(s))));
  assert.equal(fiscalTotals(applyChoices(back, {})).gross, 10000);
  assert.equal(fiscalTotals(applyChoices(s, {})).gross, 10000);
});

// Constat 37 : accès au lieu de livraison.
test("accès : lignes lisibles, manque signalé seulement avec une livraison", async () => {
  const { accessLines, accessMissing, emptyQuote, quoteSchema } = await import("../app/domain/quote");
  const { clientQuote, fromClientQuote } = await import("../app/domain/client-quote");
  const s = emptyQuote();
  assert.deepEqual(accessLines(s.access), []);
  assert.deepEqual(accessMissing(s), []);
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  s.extras = [{ ...(s.extras[0] ?? {}), id: "liv", name: "Livraison", qty: 1, price: 0, discount: 0, deliveryFee: true, chargePercent: 5, selected: true } as never];
  assert.deepEqual(accessMissing(s), ["l'étage", "l'ascenseur"]);
  s.access = { floor: "2e", lift: "yes", hoist: "unknown", parking: "", hours: "matin", notes: "Porte de 80 cm" };
  assert.deepEqual(accessMissing(s), []);
  assert.deepEqual(accessLines(s.access), ["Étage : 2e", "Ascenseur : oui", "Horaires : matin", "Porte de 80 cm"]);
  assert.deepEqual(fromClientQuote(clientQuote(s)).access, s.access);
  // Ancienne révision sans le champ : accès vide.
  const old = JSON.parse(JSON.stringify(emptyQuote()));
  delete old.access;
  old.project = "P";
  assert.deepEqual(quoteSchema.parse(old).access, { floor: "", lift: "unknown", hoist: "unknown", parking: "", hours: "", notes: "" });
});

test("page client : nom du produit séparé de sa finition, détail raccourci", async () => {
  const { nameParts } = await import("../app/components/ClientProposal");
  assert.deepEqual(nameParts("Eames DSR - Blanc - Pieds chromés"), {
    title: "Eames DSR",
    finish: "Blanc · Pieds chromés",
  });
  assert.deepEqual(nameParts("Table Palissade"), { title: "Table Palissade", finish: "" });
});
