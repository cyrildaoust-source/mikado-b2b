import db from "/home/user/mikado-b2b/app/db.server";
const qs = await db.quote.findMany({ where: { number: { startsWith: "AAI-2026-01" } }, select: { id: true } });
const ids = qs.map((q) => q.id);
const ds = await db.quoteDecision.findMany({ where: { quoteId: { in: ids } }, select: { id: true } });
for (const m of Object.keys(db).filter((k) => !k.startsWith("$") && !k.startsWith("_"))) {}
await db.brandOrder.deleteMany({ where: { quoteId: { in: ids } } });
try { await db.quoteDecision.deleteMany({ where: { quoteId: { in: ids } } }); } catch (e) { console.log(String(e).slice(0, 400)); }
try { await db.revision.deleteMany({ where: { quoteId: { in: ids } } }); } catch (e) { console.log(String(e).slice(0, 400)); }
try { await db.quote.deleteMany({ where: { id: { in: ids } } }); } catch (e) { console.log(String(e).slice(0, 400)); }
console.log("deleted", ids.length, ds.length);
await db.$disconnect();
