// Jeu de test local de l'audit admin (jamais versionné).
import db from "../app/db.server";
import { proBilling } from "../app/domain/pro";
import { fiscalTotals } from "../app/domain/quote";
const url = process.env.DATABASE_URL ?? "";
if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) process.exit(1);
const owner = await db.user.findUniqueOrThrow({ where: { email: "demo-long@local" } });
const base = await db.quote.findMany({ where: { ownerId: owner.id, status: "draft" }, include: { revisions: true } });
const names = [
  "Luncher triple Patipie-Patiyette, salon d'hiver et véranda chauffée côté parc Brugmann",
  "Maison Coghen",
  "Penthouse avenue Louise, terrasse, cuisine ouverte, deux chambres et salle de bain parentale",
  "Cabinet dentaire Stockel",
  "Hôtel particulier rue Defacqz : hall, escalier d'honneur, salon de réception et bibliothèque",
  "Loft Tour & Taxis",
  "Résidence secondaire Knokke-Heist, Zoute, aménagement complet des espaces de vie",
  "Bureau Flagey",
];
const statuses = ["accepted", "signed", "signed", "invoiced", "invoiced", "invoiced-paid", "signed", "accepted"];
const day = 86400_000;
// Deuxième architecte et quelques accès.
const others = [
  ["jean.dupont@studio-dupont.be", "Jean Dupont"],
  ["a.vanderstraeten-de-merode@cabinet-architecture-interieure-vanderstraeten.be", "Alexandra-Charlotte Van der Straeten de Mérode-Westerloo"],
  ["lea@ll.be", "Léa L."],
];
for (const [email, name] of others) await db.user.upsert({ where: { email }, create: { email, name, role: "architect" }, update: {} });
for (const [i, title] of names.entries()) {
  const src = base[i % base.length];
  const rev = src.revisions.sort((a, b) => b.version - a.version)[0];
  const state = { ...JSON.parse(rev.state), project: title };
  const stateText = JSON.stringify(state);
  const f = fiscalTotals(state);
  const q = await db.quote.create({ data: { shop: src.shop, title, customer: src.customer, state: stateText, status: "accepted", ownerId: owner.id, number: `AAI-2026-01${String(i).padStart(2, "0")}`, createdAt: new Date(Date.now() - (i + 2) * 5 * day) } });
  const r = await db.revision.create({ data: { ...Object.fromEntries(Object.entries(rev).filter(([k]) => !["id", "quoteId", "version", "createdAt"].includes(k))), quoteId: q.id, state: stateText, version: 1, publishedNumber: 1, pdfGeneratedAt: new Date() } as never });
  const b = proBilling(state, 10);
  const s = statuses[i];
  const accepted = new Date(Date.now() - (i + 1) * 3 * day);
  await db.quoteDecision.create({ data: {
    quoteId: q.id, revisionId: r.id, status: s === "invoiced-paid" ? "invoiced" : s, choices: "{}",
    clientFirstName: "Anne-Sophie", clientLastName: "Van den Eynde-Schellekens de Liedekerke",
    acceptedAt: accepted, termsAccepted: true, firmOrder: true, net: f.net, tax: f.tax, gross: f.gross,
    deadline: new Date(accepted.getTime() + 2 * day),
    ...(s !== "accepted" ? { architectName: owner.name, architectUserId: owner.id, architectSignedAt: new Date(accepted.getTime() + day), billing: JSON.stringify(b) } : {}),
    ...(s.startsWith("invoiced") ? { invoicedAt: new Date(accepted.getTime() + 2 * day), dueDate: new Date(accepted.getTime() + 32 * day), invoiceNumber: i === 3 ? "FAC/2026/00000123456-REV2-AVOIR-PARTIEL" : `FAC/2026/0${i}41` } : {}),
    ...(s === "invoiced-paid" ? { paidAt: new Date() } : {}),
  } });
  if (s !== "accepted") {
    const vendors = [...new Set(state.groups.flatMap((g: { items: { vendor?: string }[] }) => g.items.map((it) => it.vendor).filter(Boolean)))] as string[];
    for (const [k, v] of vendors.entries())
      await db.brandOrder.create({ data: { quoteId: q.id, vendor: v, ...(k % 2 === 0 && i > 2 ? { orderedAt: new Date(accepted.getTime() + day), reference: `CMD-${v.toUpperCase().replace(/\W/g, "")}-2026-${1000 + i}`, expectedAt: new Date(Date.now() + (k + 1) * 9 * day) } : {}), ...(i === 5 ? { arrivedAt: new Date() } : {}) } });
  }
}
console.log("ok");
await db.$disconnect();
