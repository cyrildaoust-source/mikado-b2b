import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, readState } from "../../app/domain/quote";
import { createQuote, listQuotes, repairQuote, unreadableQuote } from "../../app/services/quotes.server";

// Constat 70 : une ligne illisible parmi 25 devis n'empêche pas les 24 autres.
const shop = `unreadable-${Date.now()}.local`;

test("devis illisible : isolé dans la liste, jamais à zéro, réparé depuis la dernière version lisible", async () => {
  const ids: number[] = [];
  for (let i = 0; i < 25; i++) ids.push((await createQuote(shop, { ...emptyQuote(), project: `Projet ${i}` })).id);
  const bad = ids[7];
  // Donnée ancienne mal migrée : le brouillon courant n'est plus du JSON valide.
  await db.quote.update({ where: { id: bad }, data: { state: '{"groups": [', version: 2 } });
  await db.revision.create({ data: { quoteId: bad, version: 2, state: '{"groups": [' } });

  const { quotes, total } = await listQuotes(shop, "", "all", 1, null);
  assert.equal(total, 25);
  const unreadable = quotes.filter((q) => !readState(q.state));
  assert.deepEqual(unreadable.map((q) => q.id), [bad]);

  const info = await unreadableQuote(shop, bad);
  assert.equal(info?.source?.version, 1);
  assert.equal(await unreadableQuote(shop, ids[0]), null);
  await assert.rejects(repairQuote(shop, bad, 1), /a changé/);
  await repairQuote(shop, bad, 2);
  const fixed = await db.quote.findUniqueOrThrow({ where: { id: bad } });
  assert.equal(fixed.version, 3);
  assert.equal(readState(fixed.state)?.project, "Projet 7");
  // L'état illisible reste dans l'historique.
  assert.equal((await db.revision.findFirstOrThrow({ where: { quoteId: bad, version: 2 } })).state, '{"groups": [');
});

test("devis illisible non brouillon : pas de réparation silencieuse", async () => {
  const q = await createQuote(shop, { ...emptyQuote(), project: "Accepté" });
  await db.quote.update({ where: { id: q.id }, data: { state: "{}", status: "accepted" } });
  await assert.rejects(repairQuote(shop, q.id, 1), /plus un brouillon/);
});
