import db from "../app/db.server";
import { audit } from "../app/services/audit-log.server";

const ENTERED_BEFORE = new Date("2026-12-13T15:50:07Z");
const KIND = "samples.stock.reset";

const already = await db.auditLog.findFirst({ where: { kind: KIND }, select: { at: true } });
if (already) {
  console.log(`Remise à zéro déjà faite le ${already.at.toISOString()} : rien à faire.`);
  await db.$disconnect();
  process.exit(0);
}

const rows = await db.sampleStock.findMany({
  where: { createdAt: { lt: ENTERED_BEFORE } },
  select: {
    id: true,
    vendor: true,
    model: true,
    finish: true,
    kind: true,
    group: true,
    reference: true,
    note: true,
  },
});
console.log(JSON.stringify(rows.map(({ id: _id, ...r }) => r), null, 1));
await db.sampleStock.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
await audit({ kind: KIND, detail: { removed: rows.length } });
console.log(
  `${rows.length} échantillon(s) encodé(s) avant le ${ENTERED_BEFORE.toISOString()} retiré(s) du magasin.`,
);
await db.$disconnect();
