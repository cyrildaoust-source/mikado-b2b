import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, type QuoteState } from "../../app/domain/quote";
import { assertQuoteAccess, createQuote, listQuotes } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { acceptanceForRevision, createShare } from "../../app/services/share.server";
import { adminJournal } from "../../app/services/journal.server";
import { setMailTransport } from "../../app/services/mail.server";
import { acceptProposal, signDecision, signPreview } from "../../app/services/decision.server";
import { houseTeam, type SessionUser } from "../../app/services/auth.server";
import { ownerScope, type Context } from "../../app/services/context.server";
import { openQuotes } from "../../app/services/catalog-quote.server";
import { proPricing } from "../../app/services/pro-price.server";
import { viewPrice } from "../../app/domain/pro";

const shop = `house-${Date.now()}.local`;

const line = (id: string, price: number) =>
  lineSchema.parse({ id, name: id, qty: 1, price, discount: 0, vatRate: 21, sourcePrice: price });
function state(title: string): QuoteState {
  const s = emptyQuote();
  return { ...s, project: title, client: "Client Fictif", payment: "full", terms: "Comptant à la commande",
    delivery: "Livraison sous 6 semaines",
    shipping: { ...s.shipping, address1: "Rue Haute 1", city: "Bruxelles", zip: "1000" }, groups: [
    { id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true, items: [line("a", 100000)] },
  ] };
}

async function account(house: boolean, name: string) {
  const u = await db.user.create({
    data: { email: `h-${Date.now()}-${Math.random()}@test.be`, name, role: "architect", house },
  });
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", legacyAddress: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  return u;
}

const ctx = (u: { id: number; name: string; email: string }, team?: number[]): Context => {
  const user: SessionUser = { id: u.id, email: u.email, name: u.name, role: "architect" };
  if (team) user.team = team;
  return { shop, admin: null, demo: false, actor: `user:${u.id}`, user };
};

test("comptes boutique : devis communs à l'équipe, l'architecte reste chez lui", async () => {
  const a = await account(true, "Boutique A");
  const b = await account(true, "Boutique B");
  const archi = await account(false, "Archi Externe");
  const qa = await createQuote(shop, state("Projet de A"), a.id);
  const qx = await createQuote(shop, state("Projet externe"), archi.id);

  const teamB = await houseTeam({ id: b.id, role: "architect", house: true });
  assert.ok(teamB?.includes(a.id) && teamB.includes(b.id));
  assert.equal(await houseTeam({ id: archi.id, role: "architect", house: false }), undefined);

  const scopeB = ownerScope(ctx(b, teamB));
  const request = new Request("https://pro.example/app/catalogue", { headers: { cookie: "prix_affiche=pro" } });
  const pricing = await proPricing(request, ctx(b, teamB));
  assert.equal(pricing, null);
  assert.deepEqual(viewPrice(10000, "pro", pricing), { cents: 10000, kind: "HTVA" });
  assert.deepEqual(viewPrice(10000, "tvac", pricing), { cents: 12100, kind: "TVAC" });
  await assertQuoteAccess(shop, qa.id, scopeB);
  await assert.rejects(() => assertQuoteAccess(shop, qx.id, scopeB));
  const seenB = (await listQuotes(shop, "", "all", 1, scopeB)).quotes.map((q: { id: number }) => q.id);
  assert.ok(seenB.includes(qa.id) && !seenB.includes(qx.id));
  assert.ok((await openQuotes(shop, scopeB)).some((q) => q.id === qa.id));

  const scopeX = ownerScope(ctx(archi));
  assert.equal(scopeX, archi.id);
  await assert.rejects(() => assertQuoteAccess(shop, qa.id, scopeX));
  const seenX = (await listQuotes(shop, "", "all", 1, scopeX)).quotes.map((q: { id: number }) => q.id);
  assert.deepEqual(seenX, [qx.id]);
});

test("comptes boutique : un collègue contresigne, un architecte externe non", async () => {
  setMailTransport(async () => ({ sent: true as const, id: "x" }));
  try {
    const a = await account(true, "Boutique A2");
    const b = await account(true, "Boutique B2");
    const archi = await account(false, "Archi Externe 2");
    const q = await createQuote(shop, state("Projet signé"), a.id);
    await publishQuote(shop, q.id, 1, null);
    await db.revision.update({
      where: { quoteId_version: { quoteId: q.id, version: 1 } },
      data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") },
    });
    const { token } = await createShare(shop, q.id, 1, a.id);
    await acceptProposal(token, { firstName: "Anne", lastName: "Fictive", terms: "on", firm: "on", remark: "", choices: "{}" });
    await assert.rejects(
      () => signDecision(shop, q.id, { id: archi.id, role: "architect", name: archi.name }, { name: "Archi Externe", confirm: "on" }),
      /Seul l'architecte/,
    );
    const me = { id: b.id, role: "architect", name: b.name };
    const preview = await signPreview(shop, q.id, me);
    assert.ok(preview?.seal, "le collègue voit le montant à contresigner");
    assert.equal(preview.studioName, "Mikado Studio");
    const { seal } = preview;
    await assert.rejects(() => signDecision(shop, q.id, me, { seal }), /Cochez la confirmation/);
    await signDecision(shop, q.id, me, { firstName: "Autre", lastName: "Nom", confirm: "on", seal });
    const d = await db.quoteDecision.findFirstOrThrow({ where: { quoteId: q.id } });
    assert.equal(d.architectUserId, b.id);
    assert.equal(d.architectName, "Mikado Studio");
    const record = await acceptanceForRevision(q.id, d.revisionId);
    assert.equal(record?.architectName, "Mikado Studio");
    assert.ok(record && !("architectUserId" in record));
    const journal = await adminJournal(shop, { userId: b.id });
    const signed = journal.entries.find((e) => e.kind === "signed" && e.quoteId === q.id);
    assert.equal(signed?.userId, b.id);
    assert.match(signed!.text, /Boutique B2 \(Mikado Studio\)/);
    const author = await adminJournal(shop, { userId: a.id });
    assert.ok(!author.entries.some((e) => e.kind === "signed" && e.quoteId === q.id));
    assert.equal(JSON.parse(d.billing!).kind, "direct");
  } finally {
    setMailTransport(null);
  }
});
