import db from "../db.server";
import { quoteSchema, totals } from "../domain/quote";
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
// HTVA, d'après la date de la commande. La garantie de 15 mois relit les 15 mois
// d'avant : l'historique remonte donc à 30 mois.
// Depuis le 02/12/2026, la classe et le chiffre sont ceux du cabinet : les devis
// de tous ses architectes s'additionnent (Cyril).

const HISTORY = (WINDOW_DAYS + GUARANTEE_DAYS) * 86400000;

export async function listClasses(): Promise<ArchitectClass[]> {
  const rows = await db.architectClass.findMany({
    select: { id: true, name: true, discount: true, threshold: true },
  });
  return sortClasses(rows);
}

/**
 * Devis acceptés par cabinet sur 30 mois : date et montant HTVA en centimes.
 * Un devis compte pour le cabinet de son architecte au moment où il a été créé.
 */
export async function acceptedHistory(
  shop: string,
  firm: number | null = null,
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
        : firm === null
          ? { ownerId: { not: null } }
          : {
              OR: [
                { firmId: firm },
                { firmId: null, owner: { firmId: firm } },
              ],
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
      firmId: true,
      owner: { select: { firmId: true } },
      state: true,
      conversion: { select: { acceptedAt: true, updatedAt: true } },
    },
  });
  const history = new Map<number, Accepted[]>();
  for (const r of rows) {
    const key =
      r.firmId ?? r.owner?.firmId ?? (unowned ? 0 : null);
    const at = r.conversion?.acceptedAt || r.conversion?.updatedAt;
    if (key === null || !at) continue;
    try {
      const amount = totals(quoteSchema.parse(JSON.parse(r.state))).total;
      history.set(key, [...(history.get(key) || []), { at, amount }]);
    } catch {
      // Un devis illisible ne compte pas : il reste visible dans la liste.
    }
  }
  return history;
}

/**
 * Classe du cabinet d'un architecte, pour son tableau de bord et ses prix.
 * Null si aucune classe n'existe.
 */
export async function architectStatus(
  shop: string,
  userId: number,
  now = new Date(),
) {
  const [classes, user] = await Promise.all([
    listClasses(),
    db.user.findUnique({
      where: { id: userId },
      select: {
        house: true,
        createdAt: true,
        firm: { select: { id: true, classId: true, createdAt: true } },
      },
    }),
  ]);
  // Compte boutique de Mikado Deco : ni classe ni remise pro.
  if (!classes.length || !user || user.house) return null;
  const firm = user.firm;
  const accepted = firm
    ? (await acceptedHistory(shop, firm.id, now)).get(firm.id) || []
    : [];
  return loyaltyStatus(
    classes,
    firm?.classId ?? null,
    accepted,
    firm?.createdAt ?? user.createdAt,
    now,
  );
}
