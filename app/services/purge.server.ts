import db from "../db.server";
import { readFile } from "./object-storage.server";
import { isDemo } from "./context.server";
import { audit } from "./audit-log.server";
import { KeyedError } from "../lib/keyed-error";

export function purgeAllowed() {
  if (process.env.MIKADO_PURGE_ALLOWED === "true") return true;
  if (isDemo()) return true;
  return process.env.NODE_ENV !== "production";
}

export class PurgeRefused extends KeyedError {
  constructor() {
    super("Effacement désactivé en production. Rien n'a été supprimé.");
  }
}

export async function purgeQuotes(shop: string, actor: string | null = null) {
  if (!purgeAllowed()) {
    await audit({ kind: "purge.refused", shop, actor });
    throw new PurgeRefused();
  }
  return db.$transaction(async (tx) => {
    const where = { quote: { shop } };
    const decisions = await tx.quoteDecision.count({ where });
    const conversions = await tx.conversion.count({ where });
    await tx.quoteDecision.deleteMany({ where });
    const { count } = await tx.quote.deleteMany({ where: { shop } });
    if ((await tx.quote.count()) === 0) await tx.quoteCounter.deleteMany({});
    await audit(
      {
        kind: "purge.quotes",
        shop,
        actor,
        detail: { quotes: count, decisions, conversions, demo: isDemo() },
      },
      tx,
    );
    return count;
  });
}

export async function resetPro(shop: string, actor: string | null = null) {
  if (!purgeAllowed()) {
    await audit({ kind: "reset.refused", shop, actor });
    throw new PurgeRefused();
  }
  return db.$transaction(async (tx) => {
    const frozen =
      (await tx.referralStatement.count()) + (await tx.referralCreditUse.count());
    if (frozen)
      throw Error(
        "Des relevés ou crédits de parrainage existent : la base les garde pour la comptabilité. Rien n'a été supprimé.",
      );
    const where = { quote: { shop } };
    const shopify = await tx.conversion.count({ where });
    await tx.quoteDecision.deleteMany({ where });
    const quotes = (await tx.quote.deleteMany({ where: { shop } })).count;
    if ((await tx.quote.count()) === 0) await tx.quoteCounter.deleteMany({});
    const requests = (await tx.referralRequest.deleteMany({})).count;
    const gone = { role: { not: "admin" } };
    await tx.user.updateMany({ where: gone, data: { referredById: null, officeId: null } });
    const firms = await tx.firmProfile.count({ where: { user: gone } });
    const users = (await tx.user.deleteMany({ where: gone })).count;
    await audit(
      { kind: "reset.pro", shop, actor, detail: { quotes, shopify, users, firms, requests, demo: isDemo() } },
      tx,
    );
    return { quotes, shopify, users, firms, requests };
  });
}

async function backupFiles<T, U>(rows: T[], includeBytes: (row: T) => Promise<U>) {
  const out: U[] = [];
  const batchSize = 5;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    out.push(...await Promise.all(batch.map(includeBytes)));
  }
  return out;
}

export async function backupPro(shop: string) {
  const where = { quote: { shop } };
  return {
    at: new Date().toISOString(),
    users: await db.user.findMany({ omit: { passwordHash: true, supabaseId: true } }),
    firms: await backupFiles(
      await db.firmProfile.findMany({ omit: { logo: true, logoPath: true } }),
      async ({ salesTermsPdf, salesTermsPdfPath, ...firm }) => ({
        ...firm,
        salesTermsPdf: await readFile(salesTermsPdf, salesTermsPdfPath),
      }),
    ),
    quotes: await db.quote.findMany({ where: { shop } }),
    revisions: await backupFiles(
      await db.revision.findMany({ where }),
      async ({ pdf, pdfPath, ...revision }) => ({ ...revision, pdf: await readFile(pdf, pdfPath) }),
    ),
    shares: await db.quoteShare.findMany({ where }),
    decisions: await backupFiles(
      await db.quoteDecision.findMany({ where }),
      async ({ termsPdf, termsPdfPath, ...decision }) => ({
        ...decision,
        termsPdf: await readFile(termsPdf, termsPdfPath),
      }),
    ),
    feedback: await db.quoteFeedback.findMany({ where }),
    conversions: await db.conversion.findMany({ where }),
    brandOrders: await db.brandOrder.findMany({ where }),
    referralRequests: await db.referralRequest.findMany(),
    classes: await db.architectClass.findMany(),
  };
}
