import db from "../db.server";

type Tx = Pick<typeof db, "auditLog">;

/**
 * Trace une opération sensible dans le journal indépendant. `detail` ne porte
 * que des identifiants opaques et des compteurs, jamais un nom, une adresse
 * ou un montant de client. Une panne du journal ne bloque pas l'opération
 * hors transaction ; dans une transaction, passez `tx` pour qu'elle échoue
 * avec elle.
 */
export async function audit(
  entry: {
    kind: string;
    shop?: string | null;
    actor?: string | null;
    ref?: string | number | null;
    detail?: Record<string, string | number | boolean | null>;
  },
  tx: Tx = db,
) {
  const data = {
    kind: entry.kind,
    shop: entry.shop ?? null,
    actor: entry.actor ?? null,
    ref: entry.ref == null ? null : String(entry.ref),
    detail: JSON.stringify(entry.detail ?? {}),
  };
  if (tx !== db) return tx.auditLog.create({ data });
  try {
    return await db.auditLog.create({ data });
  } catch (e) {
    console.error("journal d'audit indisponible", entry.kind, e instanceof Error ? e.name : "");
    return null;
  }
}
