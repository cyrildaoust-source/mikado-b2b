import db from "../db.server";
import { isDemo } from "./context.server";
import { audit } from "./audit-log.server";
import { UserRefusal } from "../domain/refusal";

/**
 * Les actions qui effacent des devis en masse ne servent qu'avant le
 * lancement et sur des données de démonstration (audit Mikado Pro, constat
 * 46). En production elles sont refusées côté serveur, même pour un
 * administrateur, sauf si un opérateur pose volontairement
 * MIKADO_PURGE_ALLOWED=true dans l'environnement (opération tracée, à retirer
 * aussitôt après).
 */
export function purgeAllowed() {
  if (process.env.MIKADO_PURGE_ALLOWED === "true") return true;
  if (isDemo()) return true;
  return process.env.NODE_ENV !== "production";
}

export class PurgeRefused extends UserRefusal {
  constructor() {
    super("Effacement désactivé en production. Rien n'a été supprimé.");
  }
}

/**
 * Supprime tous les devis de la boutique et ce qui en dépend : versions,
 * liens client, acceptations, mood boards, demandes de facturation. Demandé
 * par Cyril le 02/12/2026 avant le lancement. Les commandes déjà créées dans
 * Shopify et les factures Odoo ne sont pas touchées. Sans devis restant, la
 * numérotation repart à MD-année-0001. Refusé en production (purgeAllowed).
 */
export async function purgeQuotes(shop: string, actor: string | null = null) {
  if (!purgeAllowed()) {
    await audit({ kind: "purge.refused", shop, actor });
    throw new PurgeRefused();
  }
  return db.$transaction(async (tx) => {
    const where = { quote: { shop } };
    const decisions = await tx.quoteDecision.count({ where });
    const conversions = await tx.conversion.count({ where });
    await tx.billingRequest.deleteMany({ where });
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

/**
 * Repartir de zéro (Cyril, 05/12/2026) : tous les devis, puis tous les accès
 * sauf l'équipe Mikado Deco (rôle admin), avec leurs fiches bureau,
 * invitations, suivi d'usage et demandes d'accès. Shopify n'est pas touché.
 * Les relevés et crédits de parrainage sont figés par la base : s'il en existe,
 * rien n'est supprimé.
 */
export async function resetPro(shop: string, actor: string | null = null) {
  // Même règle que purgeQuotes (Cyril, 06/12/2026 : « Bloqué sauf interrupteur »).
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
    await tx.billingRequest.deleteMany({ where });
    await tx.quoteDecision.deleteMany({ where });
    const quotes = (await tx.quote.deleteMany({ where: { shop } })).count;
    if ((await tx.quote.count()) === 0) await tx.quoteCounter.deleteMany({});
    const requests = (await tx.referralRequest.deleteMany({})).count;
    const gone = { role: { not: "admin" } };
    // Liens entre comptes d'abord : parrain et bureau pointent vers des comptes supprimés.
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

/**
 * Sauvegarde avant effacement : les comptes (sans mot de passe), fiches
 * bureau (sans logo), devis et ce qui en dépend, en JSON.
 */
export async function backupPro(shop: string) {
  const where = { quote: { shop } };
  return {
    at: new Date().toISOString(),
    users: await db.user.findMany({ omit: { passwordHash: true } }),
    firms: await db.firmProfile.findMany({ omit: { logo: true } }),
    quotes: await db.quote.findMany({ where: { shop } }),
    revisions: await db.revision.findMany({ where }),
    shares: await db.quoteShare.findMany({ where }),
    decisions: await db.quoteDecision.findMany({ where }),
    feedback: await db.quoteFeedback.findMany({ where }),
    conversions: await db.conversion.findMany({ where }),
    billing: await db.billingRequest.findMany({ where }),
    brandOrders: await db.brandOrder.findMany({ where }),
    referralRequests: await db.referralRequest.findMany(),
    classes: await db.architectClass.findMany(),
  };
}
