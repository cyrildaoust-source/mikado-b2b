import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { backupPro, resetPro } from "../../app/services/purge.server";

const shop = `reset-${Date.now()}.myshopify.com`;

// Repartir de zéro (Cyril, 05/12/2026) : seul le compte de l'équipe reste.
test("repartir de zéro : devis et accès effacés, l'équipe reste", async () => {
  const admin = await db.user.create({
    data: { email: `admin-${Date.now()}@local`, name: "Équipe", role: "admin" },
  });
  const owner = await db.user.create({
    data: { email: `owner-${Date.now()}@local`, name: "Léa", role: "architect" },
  });
  await db.user.create({
    data: { email: `coll-${Date.now()}@local`, name: "Tom", role: "architect", officeId: owner.id, referredById: owner.id },
  });
  await db.firmProfile.create({ data: { userId: owner.id, name: "Atelier", vat: "BE1" } });
  await db.referralRequest.create({ data: { name: "X", email: "x@local", referrerId: owner.id } });
  await createQuote(shop, { ...emptyQuote(), project: "À effacer" }, owner.id);

  const backup = await backupPro(shop);
  assert.ok(backup.users.some((u) => u.id === owner.id));
  assert.ok(backup.users.every((u) => !("passwordHash" in u)));
  assert.equal(backup.quotes.length, 1);

  const frozen = (await db.referralStatement.count()) + (await db.referralCreditUse.count());
  if (frozen) {
    // Relevés de parrainage d'un autre test : la base les garde, rien ne part.
    await assert.rejects(() => resetPro(shop), /parrainage/);
    assert.equal(await db.user.count({ where: { id: owner.id } }), 1);
    return;
  }
  const r = await resetPro(shop);
  assert.ok(r.quotes >= 1);
  assert.ok(r.users >= 2);
  assert.equal(await db.user.count({ where: { role: { not: "admin" } } }), 0);
  assert.equal(await db.user.count({ where: { id: admin.id } }), 1);
  assert.equal(await db.quote.count({ where: { shop } }), 0);
  assert.equal(await db.firmProfile.count(), 0);
  assert.equal(await db.referralRequest.count(), 0);
});
