import db from "../db.server";
import { quoteSchema } from "../domain/quote";
import { applyChoices } from "../domain/proposal";
import { proBilling } from "../domain/pro";
import {
  GUARANTEE_DAYS,
  WINDOW_DAYS,
  loyaltyStatus,
  sortClasses,
  type Accepted,
  type ArchitectClass,
} from "../domain/dashboard";

// Classes d'architectes : remise et palier de chiffre, réglés dans « Accès ».
// Le chiffre compte les devis acceptés (commande créée) des 15 derniers mois,
// d'après la date de la commande, sur ce que Mikado Deco facture à
// l'architecte : la marchandise au prix pro HTVA, après sa remise de classe,
// sans la livraison (Cyril, 02/12/2026). Le prix demandé au client final et
// les remises que l'architecte lui accorde n'entrent pas en compte. La garantie de 15 mois relit les 15 mois
// d'avant : l'historique remonte donc à 30 mois.

const HISTORY = (WINDOW_DAYS + GUARANTEE_DAYS) * 86400000;

export async function listClasses(): Promise<ArchitectClass[]> {
  const rows = await db.architectClass.findMany({
    select: { id: true, name: true, discount: true, threshold: true },
  });
  return sortClasses(rows);
}

/**
 * Marchandise facturée par Mikado Deco, en centimes HTVA : celle notée à la
 * contresignature (remise de classe du moment). Sans contresignature, le
 * devis tel qu'il est, au prix catalogue HTVA des produits Mikado Deco.
 */
export function billedMerchandise(
  decision: { billing: string | null; choices: string; revision: { state: string } } | null,
  state: string,
) {
  if (decision?.billing) {
    const b = JSON.parse(decision.billing) as { kind?: string; merchandisePro?: unknown };
    if (b.kind === "architect" && typeof b.merchandisePro === "number")
      return b.merchandisePro;
  }
  const base = quoteSchema.parse(
    JSON.parse(decision ? decision.revision.state : state),
  );
  const chosen = decision ? applyChoices(base, JSON.parse(decision.choices)) : base;
  return proBilling(chosen, 0).merchandisePro;
}

/** Devis acceptés par architecte sur deux ans : date et montant HTVA en centimes. */
export async function acceptedHistory(
  shop: string,
  owner: number | null = null,
  now = new Date(),
  // Démo : les devis sans propriétaire comptent, sous l'identifiant 0.
  unowned = false,
) {
  const since = new Date(now.getTime() - HISTORY);
  const rows = await db.quote.findMany({
    where: {
      shop,
      status: "converted",
      ...(unowned ? {} : { ownerId: owner === null ? { not: null } : owner }),
      conversion: {
        OR: [
          { acceptedAt: { gte: since } },
          { acceptedAt: null, updatedAt: { gte: since } },
        ],
      },
    },
    select: {
      ownerId: true,
      state: true,
      conversion: { select: { acceptedAt: true, updatedAt: true } },
      decisions: {
        where: { status: { in: ["signed", "invoiced"] } },
        orderBy: { acceptedAt: "desc" },
        take: 1,
        select: { billing: true, choices: true, revision: { select: { state: true } } },
      },
    },
  });
  const history = new Map<number, Accepted[]>();
  for (const r of rows) {
    const key = r.ownerId ?? (unowned ? 0 : null);
    const at = r.conversion?.acceptedAt || r.conversion?.updatedAt;
    if (key === null || !at) continue;
    try {
      const amount = billedMerchandise(r.decisions[0] ?? null, r.state);
      history.set(key, [...(history.get(key) || []), { at, amount }]);
    } catch {
      // Un devis illisible ne compte pas : il reste visible dans la liste.
    }
  }
  return history;
}

/** Classe d'un architecte pour son tableau de bord. Null si aucune classe n'existe. */
export async function architectStatus(
  shop: string,
  userId: number,
  now = new Date(),
) {
  const [classes, user] = await Promise.all([
    listClasses(),
    db.user.findUnique({
      where: { id: userId },
      select: { classId: true, createdAt: true, house: true },
    }),
  ]);
  // Compte boutique de Mikado Deco : ni classe ni remise pro.
  if (!classes.length || user?.house) return null;
  const accepted = (await acceptedHistory(shop, userId, now)).get(userId) || [];
  return loyaltyStatus(
    classes,
    user?.classId ?? null,
    accepted,
    user?.createdAt ?? null,
    now,
  );
}
