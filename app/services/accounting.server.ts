import db from "../db.server";
import { parseAccountingCsv, reconcile } from "../domain/accounting-csv";
import { audit } from "./audit-log.server";

/**
 * Constat 84 : import contrôlé de l'export comptable. Chaque facture émise
 * dans Mikado Pro est comparée à sa pièce ; l'écart est noté sur la ligne et
 * journalisé. Rien d'autre ne change : un paiement, une annulation ou un
 * avoir se notent ensuite à la main, après vérification.
 */
export async function reconcileAccounting(
  shop: string,
  csv: string,
  actor: string | null,
) {
  const rows = parseAccountingCsv(csv);
  if (!rows.length) throw Error("Aucune facture lue dans le fichier.");
  const invoiced = await db.quoteDecision.findMany({
    where: { status: "invoiced", quote: { shop } },
    select: { id: true, invoiceNumber: true, billing: true, paidAt: true },
  });
  const uses = new Map(
    (
      await db.referralCreditUse.findMany({
        where: {
          decisionId: { in: invoiced.map((d) => d.id) },
          cancelledAt: null,
        },
        select: { decisionId: true, amount: true },
      })
    ).map((u) => [u.decisionId!, u.amount]),
  );
  const pro = invoiced.map((d) => {
    // SAFETY: billing est écrit par decision.server.ts (JSON.stringify du bilan), qui porte net.
    const b = d.billing ? (JSON.parse(d.billing) as { net?: number }) : {};
    return {
      id: d.id,
      invoiceNumber: d.invoiceNumber,
      net: (b.net ?? 0) - (uses.get(d.id) ?? 0),
      paid: !!d.paidAt,
    };
  });
  const result = reconcile(pro, rows);
  const now = new Date();
  await db.$transaction(
    result.map((r) =>
      db.quoteDecision.update({
        where: { id: r.id },
        data: { accountingCheckedAt: now, accountingIssue: r.issue },
      }),
    ),
  );
  const known = new Set(
    pro.flatMap((p) =>
      p.invoiceNumber ? [p.invoiceNumber.toLowerCase()] : [],
    ),
  );
  const summary = {
    checked: result.length,
    issues: result.filter((r) => r.issue).length,
    exportRows: rows.length,
    outsidePro: rows.filter((r) => !known.has(r.number.toLowerCase())).length,
  };
  await audit({ kind: "accounting.reconcile", shop, actor, detail: summary });
  return summary;
}
