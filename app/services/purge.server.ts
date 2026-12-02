import db from "../db.server";

/**
 * Supprime tous les devis de la boutique et ce qui en dépend : versions,
 * liens client, acceptations, mood boards, demandes de facturation. Demandé
 * par Cyril le 02/12/2026 avant le lancement. Les commandes déjà créées dans
 * Shopify et les factures Odoo ne sont pas touchées. Sans devis restant, la
 * numérotation repart à MD-année-0001.
 */
export async function purgeQuotes(shop: string) {
  return db.$transaction(async (tx) => {
    const where = { quote: { shop } };
    await tx.billingRequest.deleteMany({ where });
    await tx.quoteDecision.deleteMany({ where });
    const { count } = await tx.quote.deleteMany({ where: { shop } });
    if ((await tx.quote.count()) === 0) await tx.quoteCounter.deleteMany({});
    return count;
  });
}
