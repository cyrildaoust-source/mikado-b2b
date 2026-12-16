import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { archiveQuote, createQuote, unarchiveQuote } from "../../app/services/quotes.server";

const shop = `archive-conflit-${Date.now()}.local`;
const loss = { reason: "delay", note: "Report en janvier" } as const;
const read = (id: number) => db.quote.findUniqueOrThrow({ where: { id } });

test("un second archivage ne peut pas effacer le motif, la précision et la date de perte", async () => {
  const { id, version } = await createQuote(shop);
  await archiveQuote(shop, id, version, loss);
  const saved = await read(id);
  assert.equal(saved.lostNote, loss.note);
  assert.equal(saved.lostReason, loss.reason);
  assert.ok(saved.lostAt);
  await assert.rejects(() => archiveQuote(shop, id, version), /changé/);
  assert.deepEqual(await read(id), saved);
});

test("un onglet périmé ne peut ni réarchiver après restauration, ni défaire l'archivage suivant", async () => {
  const { id, version, updatedAt } = await createQuote(shop);
  await archiveQuote(shop, id, version, loss, updatedAt.getTime());
  const first = await read(id);
  await unarchiveQuote(shop, id, version, { expectedUpdatedAt: first.updatedAt.getTime() });
  const restored = await read(id);
  assert.equal(restored.status, "draft");
  assert.equal(restored.version, version);
  await assert.rejects(() => archiveQuote(shop, id, version, loss, updatedAt.getTime()), /changé/);
  await archiveQuote(shop, id, version, loss, restored.updatedAt.getTime());
  const second = await read(id);
  for (const undo of [false, true]) {
    await assert.rejects(
      () => unarchiveQuote(shop, id, version, { undo, expectedUpdatedAt: first.updatedAt.getTime() }),
      /changé/,
    );
    assert.deepEqual(await read(id), second);
  }
  await unarchiveQuote(shop, id, version, { undo: true, expectedUpdatedAt: second.updatedAt.getTime() });
  assert.equal((await read(id)).status, "draft");
  assert.equal(await db.revision.count({ where: { quoteId: id } }), 1);
});
