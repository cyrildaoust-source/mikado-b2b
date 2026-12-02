import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { architectStatus } from "../../app/services/classes.server";
import { documentSeller } from "../../app/services/seller.server";
import {
  addMember,
  dismissMemberRequest,
  ensureFirmId,
  getFirm,
  moveMember,
  requestMember,
  saveFirm,
  setOwner,
} from "../../app/services/firm.server";

const shop = `firm-${Date.now()}.local`;
const mail = (k: string) => `${k}-${Date.now()}-${Math.random()}@test.be`;

/** Devis accepté (commande créée) de 25 000 € HTVA. */
async function accepted(ownerId: number) {
  const s = emptyQuote();
  s.client = "Client";
  s.groups = [
    {
      id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
      items: [lineSchema.parse({ id: "a", name: "a", qty: 1, price: 2500000, discount: 0, vatRate: 21, sourcePrice: 2500000 })],
    },
  ];
  const q = await createQuote(shop, s, ownerId);
  await db.quote.update({ where: { id: q.id }, data: { status: "converted" } });
  await db.conversion.create({
    data: { quoteId: q.id, version: 1, status: "order", preview: "{}", acceptedAt: new Date() },
  });
  return q;
}

test("cabinet à plusieurs architectes : une fiche, un chiffre, une classe", async () => {
  const anne = await db.user.create({ data: { email: mail("anne"), name: "Anne", role: "architect" } });
  const firmId = (await ensureFirmId(anne.id))!;
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: anne.id } })).firmOwner, true);
  await saveFirm(firmId, {
    kind: "company", name: "Atelier A", street: "Avenue Brugmann 12", box: "3",
    postalCode: "1180", city: "Uccle", country: "BE", vat: "BE0403170701",
    contactFirstName: "Anne", contactLastName: "Lemaire",
    phone: "02 000 00 00", email: "atelier@test.be", website: "",
    legalForm: "SRL", rpm: "Bruxelles", iban: "BE68 5390 0754 7034", orderNumber: "B-123",
  });

  // Le titulaire demande, Mikado Deco crée l'accès dans le même cabinet.
  const r = await requestMember(firmId, anne.id, { name: "Marc", email: mail("marc") });
  await assert.rejects(() => requestMember(firmId, anne.id, { name: "Marc", email: r.email }), /déjà en cours/);
  const marc = await addMember(firmId, r, r.id);
  assert.equal(marc.firmId, firmId);
  assert.equal(marc.firmOwner, false);
  await assert.rejects(() => addMember(firmId, r, r.id), /déjà un accès|déjà traitée/);
  const r2 = await requestMember(firmId, anne.id, { name: "Paul", email: mail("paul") });
  await dismissMemberRequest(r2.id);
  await assert.rejects(() => dismissMemberRequest(r2.id), /déjà traitée/);

  // Les devis des deux architectes s'additionnent : 50 000 € ouvrent Travertin.
  const q1 = await accepted(anne.id);
  await accepted(marc.id);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q1.id } })).firmId, firmId);
  for (const id of [anne.id, marc.id]) {
    const st = await architectStatus(shop, id);
    assert.equal(st?.volume, 5000000);
    assert.equal(st?.current?.name, "Travertin");
  }

  // Le devis porte l'adresse du cabinet, quel que soit l'architecte.
  const seller = await documentSeller(marc.id);
  assert.equal(seller.name, "Atelier A SRL");
  assert.deepEqual(seller.legal, [
    "TVA BE 0403.170.701 · RPM Bruxelles",
    "IBAN BE68 5390 0754 7034",
    "Ordre des architectes n° B-123",
  ]);
  assert.equal(seller.address, "Avenue Brugmann 12, bte 3\n1180 Uccle");
  assert.equal(seller.contactName, "Anne Lemaire");

  // Un seul titulaire.
  await setOwner(firmId, marc.id);
  const owners = await db.user.findMany({ where: { firmId, firmOwner: true } });
  assert.deepEqual(owners.map((u) => u.id), [marc.id]);

  // Marc part : ses devis restent au chiffre de l'ancien cabinet, Anne redevient titulaire.
  const newFirm = await moveMember(marc.id, "new");
  assert.notEqual(newFirm, firmId);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: anne.id } })).firmOwner, true);
  assert.equal((await architectStatus(shop, anne.id))?.volume, 5000000);
  assert.equal((await architectStatus(shop, marc.id))?.volume, 0);
});

test("ancienne fiche : adresse libre découpée, gardée telle quelle sinon", async () => {
  const f = await db.firm.create({
    data: { name: "Ancien", vat: "BE0403170701", legacyAddress: "Rue Haute 5\n1000 Bruxelles" },
  });
  const read = await getFirm(f.id);
  assert.equal(read.legacyParsed, true);
  assert.equal(read.address, "Rue Haute 5\n1000 Bruxelles");
  const g = await db.firm.create({ data: { legacyAddress: "Place du Marché" } });
  const odd = await getFirm(g.id);
  assert.equal(odd.legacyParsed, false);
  assert.equal(odd.address, "Place du Marché");
  assert.equal(odd.legacyAddress, "Place du Marché");
});
