import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { addRoom, emptyQuote, quoteSchema } from "../../app/domain/quote";
import {
  assertQuoteAccess,
  createQuote,
  getQuote,
  listQuotes,
} from "../../app/services/quotes.server";
import {
  acceptInvite,
  createInvite,
  findInvite,
  verifyPassword,
} from "../../app/services/auth.server";
import { addToQuote, openQuotes, undoAdd } from "../../app/services/catalog-quote.server";
import { demoProducts } from "../../app/services/catalog.server";

const shop = "pro-test.myshopify.com";

test("chaque architecte ne voit que ses devis ; Mikado Deco voit tout", async () => {
  const a = await db.user.create({ data: { email: "a@test.be", name: "A" } }),
    b = await db.user.create({ data: { email: "b@test.be", name: "B" } });
  const qa = await createQuote(shop, { ...emptyQuote(), project: "Projet A" }, a.id),
    qb = await createQuote(shop, { ...emptyQuote(), project: "Projet B" }, b.id);
  assert.deepEqual(
    (await listQuotes(shop, "", "all", 1, a.id)).quotes.map((q) => q.id),
    [qa.id],
  );
  assert.equal((await listQuotes(shop, "", "all", 1, null)).total, 2);
  await assertQuoteAccess(shop, qa.id, a.id);
  await assertQuoteAccess(shop, qb.id, null);
  await assert.rejects(
    () => assertQuoteAccess(shop, qb.id, a.id),
    (cause: unknown) => cause instanceof Response && cause.status === 404,
  );
  assert.deepEqual(
    (await openQuotes(shop, a.id)).map((q) => q.id),
    [qa.id],
  );
  const product = demoProducts[0];
  await assert.rejects(() =>
    addToQuote({
      shop,
      admin: null,
      owner: a.id,
      ownerId: a.id,
      product,
      variantId: product.productVariants[0].id,
      qty: 1,
      quoteId: qb.id,
    }),
  );
  const { id, lineId } = await addToQuote({
    shop,
    admin: null,
    owner: a.id,
    ownerId: a.id,
    product,
    variantId: product.productVariants[1].id,
    qty: 3,
    quoteId: qa.id,
  });
  const state = JSON.parse((await getQuote(shop, id)).state);
  assert.equal(state.groups.length, 1);
  assert.equal(state.groups[0].items[0].qty, 3);
  assert.equal(state.groups[0].items[0].price, product.productVariants[1].price);
  assert.equal(state.groups[0].items[0].id, lineId);
  await assert.rejects(() => undoAdd({ shop, owner: a.id + 999, quoteId: id, lineId }));
  await undoAdd({ shop, owner: a.id, quoteId: id, lineId });
  assert.equal(JSON.parse((await getQuote(shop, id)).state).groups.length, 0);
  const { id: fresh } = await addToQuote({
    shop,
    admin: null,
    owner: a.id,
    ownerId: a.id,
    product,
    variantId: product.productVariants[0].id,
    qty: 1,
    quoteId: "new",
  });
  assert.equal((await getQuote(shop, fresh)).ownerId, a.id);
  await assert.rejects(() =>
    addToQuote({
      shop,
      admin: null,
      owner: a.id,
      ownerId: a.id,
      product,
      variantId: demoProducts[1].productVariants[0].id,
      qty: 1,
      quoteId: qa.id,
    }),
  );
});

test("répartition atomique et annulation du devis choisi", async () => {
  const owner = await db.user.create({ data: { email: "rooms@test.be", name: "Rooms" } });
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  const q = await createQuote(shop, addRoom(addRoom(emptyQuote(), "Salon", a), "Bureau", b), owner.id);
  const product = demoProducts[0];
  const opts = { shop, admin: null, owner: owner.id, ownerId: owner.id, product,
    variantId: product.productVariants[0].id, qty: 3, quoteId: q.id };
  const read = async () => quoteSchema.parse(JSON.parse((await getQuote(shop, q.id)).state));
  await assert.rejects(() => addToQuote({ ...opts, rooms: [a, crypto.randomUUID()] }), /pièce/);
  assert.equal((await read()).groups.length, 0);
  const result = await addToQuote({ ...opts, rooms: [a, b] });
  assert.deepEqual((await read()).groups.map((g) => [g.sectionId, g.items[0].qty]), [[a, 3], [b, 3]]);
  const later = await addToQuote({ ...opts, rooms: [] });
  await undoAdd({ shop, owner: owner.id, quoteId: q.id, lineId: result.lineId, otherLines: result.lines?.slice(1) });
  const after = await read();
  assert.equal(after.groups.length, 1);
  assert.equal(after.groups[0].items[0].id, later.lineId);
});

test("une invitation sert une seule fois et fixe le mot de passe", async () => {
  const u = await db.user.create({ data: { email: "c@test.be", name: "C" } });
  const token = await createInvite(u.id);
  assert.ok(await findInvite(token));
  await assert.rejects(() => acceptInvite(token, "court"));
  await acceptInvite(token, "mot-de-passe-solide");
  assert.equal(await findInvite(token), null);
  await assert.rejects(() => acceptInvite(token, "mot-de-passe-solide"));
  const stored = await db.user.findUnique({ where: { id: u.id } });
  assert.equal(await verifyPassword("mot-de-passe-solide", stored!.passwordHash), true);
  const again = await createInvite(u.id);
  await db.user.update({ where: { id: u.id }, data: { active: false } });
  assert.equal(await findInvite(again), null);
});
