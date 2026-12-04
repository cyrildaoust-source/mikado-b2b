import db from "../db.server";
import { officeMemberIds } from "./office.server";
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
// Le chiffre compte les devis acceptés (commande créée) des 12 derniers mois,
// d'après la date de la commande, sur ce que Mikado Deco facture à
// l'architecte : la marchandise au prix pro HTVA, après sa remise de classe,
// sans la livraison (Cyril, 02/12/2026). Le prix demandé au client final et
// les remises que l'architecte lui accorde n'entrent pas en compte. La garantie de 12 mois relit les 12 mois
// d'avant : l'historique remonte donc à 24 mois.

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
  owner: number | number[] | null = null,
  now = new Date(),
  // Démo : les devis sans propriétaire comptent, sous l'identifiant 0.
  unowned = false,
) {
  const since = new Date(now.getTime() - HISTORY);
  const rows = await db.quote.findMany({
    where: {
      shop,
      status: "converted",
      ...(unowned
        ? {}
        : {
            ownerId:
              owner === null
                ? { not: null }
                : Array.isArray(owner)
                  ? { in: owner }
                  : owner,
          }),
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
      select: { house: true },
    }),
  ]);
  // Compte boutique de Mikado Deco : ni classe ni remise pro.
  if (!classes.length || user?.house) return null;
  // Bureau partagé (Cyril, 03/12/2026) : le chiffre de tous les collègues fait
  // le statut de chacun ; la classe choisie et l'ancienneté sont celles du
  // bureau, c'est-à-dire de la personne qui l'a créé.
  const members = await officeMemberIds(userId);
  const office = await db.user.findUnique({
    where: { id: members[0] },
    select: { classId: true, createdAt: true },
  });
  const history = await acceptedHistory(shop, members, now);
  const accepted = members.flatMap((id) => history.get(id) || []);
  return loyaltyStatus(
    classes,
    office?.classId ?? null,
    accepted,
    office?.createdAt ?? null,
    now,
  );
}

/** Historiques regroupés par bureau : chaque compte reçoit celui de son bureau. */
export function byOffice<T>(history: Map<number, T[]>, offices: Map<number, number>, ids: number[]) {
  const owner = (id: number) => offices.get(id) ?? id;
  const sums = new Map<number, T[]>();
  for (const [id, rows] of history) sums.set(owner(id), [...(sums.get(owner(id)) || []), ...rows]);
  return new Map(ids.map((id) => [id, sums.get(owner(id)) || []]));
}
