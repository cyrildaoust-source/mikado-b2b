import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, setDeliveryFee } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { createShare } from "../../app/services/share.server";
import { CommitRefused } from "../../app/services/identity.server";
import { orderDirect, directOrderPreview } from "../../app/services/decision.server";
import { OfficeRefused, removeColleague, setColleagueCommit, transferQuotes } from "../../app/services/office.server";
import { currentUser, hashPassword, startSession } from "../../app/services/auth.server";

// Audit, constat 03 : un junior prépare sans engager ; reprise des dossiers ;
// après retrait, l'ancien accès est refusé côté serveur.
process.env.SESSION_SECRET ||= "s".repeat(40);
const shop = `rights-${Date.now()}.local`;
const mail = () => `rg-${Date.now()}-${Math.random()}@test.be`;

function state() {
  let s = emptyQuote();
  s.client = "Client fictif";
  s = { ...s, payment: "full", terms: "Comptant", delivery: "Sous 6 semaines",
    shipping: { ...s.shipping, address1: "Rue 1", city: "Bruxelles", zip: "1000" } };
  s.groups = [{ id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
    items: [lineSchema.parse({ id: "a", name: "a", qty: 1, price: 10000, discount: 0, vatRate: 21, sourcePrice: 10000 })] }];
  return setDeliveryFee(s, true, "liv", 5);
}

test("junior limité : prépare, mais ni lien client ni commande ; reprise par un autre membre", async () => {
  const owner = await db.user.create({ data: { email: mail(), name: "Rita Bureau", role: "architect" } });
  await saveFirm(owner.id, { name: "Atelier Droits", legalForm: "SRL", address: "Rue 1", vat: "BE0123456789", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const junior = await db.user.create({ data: { email: mail(), name: "Jules Junior", role: "architect", officeId: owner.id, passwordHash: await hashPassword("x-mot-de-passe-1") } });
  await setColleagueCommit(owner.id, junior.id, false);

  const q = await createQuote(shop, state(), junior.id);
  await publishQuote(shop, q.id, 1, null);
  await db.revision.update({ where: { quoteId_version: { quoteId: q.id, version: 1 } }, data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") } });
  await assert.rejects(() => createShare(shop, q.id, 1, junior.id), CommitRefused);
  assert.ok(await directOrderPreview(shop, q.id, 1, junior.id));
  await assert.rejects(
    () => orderDirect(shop, q.id, 1, { id: junior.id, role: "architect", name: junior.name }, { firstName: "J", lastName: "J", terms: "on", firm: "on" }),
    CommitRefused,
  );
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);
  assert.equal(await db.auditLog.count({ where: { kind: "office.commit", ref: String(junior.id) } }), 1);

  // Un collègue d'un autre bureau ne règle rien ici.
  await assert.rejects(() => setColleagueCommit(junior.id, owner.id, false), OfficeRefused);

  // Reprise : le devis passe à la fondatrice, qui peut l'envoyer.
  assert.equal(await transferQuotes(owner.id, junior.id, owner.id), 1);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).ownerId, owner.id);
  const { token } = await createShare(shop, q.id, 1, owner.id);
  assert.ok(token.length > 10);

  // Retrait : la session du junior ne vaut plus.
  const cookie = (await startSession(new Request("https://pro.example/connexion"), junior.id, "/app")).headers.get("Set-Cookie")!.split(";")[0];
  const req = new Request("https://pro.example/app", { headers: { cookie } });
  assert.equal((await currentUser(req))?.id, junior.id);
  await removeColleague(owner.id, junior.id);
  assert.equal(await currentUser(req), null);
  await assert.rejects(() => transferQuotes(owner.id, owner.id, junior.id), /actif/);
});
