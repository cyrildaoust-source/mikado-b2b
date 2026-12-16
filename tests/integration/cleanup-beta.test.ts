import test from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { removeFixtures } from "../../scripts/cleanup-beta";

test("le nettoyage des huit tests conserve les deux devis, les dossiers plus récents et les autres e-mails", async () => {
  const db = new PrismaClient();
  const rollback = new Error("fin de la simulation");
  try {
    await assert.rejects(db.$transaction(async (tx) => {
      // Chaque test d'intégration partage son schéma. Travailler dans une transaction annulée.
      const [schema] = await tx.$queryRaw<{ name: string }[]>`SELECT current_schema()::text AS name`;
      assert.match(schema.name, /^test_[0-9a-f]{8}$/);
      await tx.$executeRaw`TRUNCATE "Quote", "MailOutbox" CASCADE`;
      await tx.$executeRaw`INSERT INTO "Quote" (id,shop,title,customer,state,"updatedAt")
        SELECT i,'demo','titre','client','{}',now() FROM generate_series(11,21) i`;
      await tx.$executeRaw`INSERT INTO "Revision" (id,"quoteId",version,state)
        SELECT i,i,1,'{}' FROM generate_series(11,21) i`;
      await tx.quoteDecision.create({ data: {
        id: 1, quoteId: 19, revisionId: 19, clientFirstName: "A", clientLastName: "B", choices: "{}",
        net: 100, tax: 21, gross: 121, deadline: new Date(),
      } });
      await tx.quoteFeedback.create({ data: {
        id: 1, quoteId: 19, shareId: 1, revisionId: 19, name: "test", message: "test", choices: "{}", gross: 0,
      } });
      const kinds = ["feedback-architect", "accepted-architect", "client-accepted", "client-signed", "autre"];
      await tx.mailOutbox.createMany({ data: kinds.map((kind, i) => ({ kind, id: i+1, key: kind, refId: 1, sentAt: new Date() })) });
      await removeFixtures(tx);
      assert.deepEqual((await tx.quote.findMany({ orderBy: { id: "asc" } })).map(q => q.id), [11,12,21]);
      assert.equal(await tx.revision.count(), 3);
      assert.equal(await tx.quoteDecision.count(), 0);
      assert.equal(await tx.mailOutbox.count(), 1);
      assert.equal((await tx.mailOutbox.findFirstOrThrow()).kind, "autre");
      throw rollback;
    }), (e) => e === rollback);
  } finally {
    await db.$disconnect();
  }
});
