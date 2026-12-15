/**
 * Fiche devis : décisions d'affichage sans rendu, testées à part
 * (tests/fiche-devis.test.ts).
 */

export type Montants = { net: number; gross: number };

/**
 * Montants figés à l'acceptation face au devis tel qu'il est maintenant. Si
 * le devis a changé depuis, la fiche montre les deux versions côte à côte
 * (« Version acceptée : … · Version actuelle : … ») au lieu de deux totaux
 * contradictoires sans explication (relecture du 14/12/2026, défaut 2).
 * Rend null quand les deux concordent au centime.
 */
export function acceptedVersusCurrent(
  accepted: Montants,
  current: Montants,
): { accepted: Montants; current: Montants } | null {
  const same = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);
  return same(accepted.net, current.net) && same(accepted.gross, current.gross)
    ? null
    : { accepted, current };
}

export type PrimaryAction = "prepare" | "remind" | "invoice" | "collect" | null;

/**
 * Action principale de l'en-tête selon l'étape du devis (défaut 30) : le PDF
 * passe en secondaire dès qu'une autre action fait avancer le dossier.
 * - brouillon sans PDF à jour : préparer le PDF ;
 * - accepté, contresignature en retard (vue Mikado Deco) : relancer l'architecte ;
 * - contresigné (vue Mikado Deco) : facturer ;
 * - facturé, non payé (vue Mikado Deco) : encaisser.
 * Ailleurs rien : le panneau de la décision ou du lien porte l'action.
 */
export function primaryAction(q: {
  status: string;
  pdfReady: boolean;
  admin: boolean;
  /** Adresse de l'architecte propriétaire, pour la relance. */
  ownerEmail?: string | null;
  decision?: {
    status: string;
    direct: boolean;
    late: boolean;
    paidAt?: string | null;
  } | null;
}): PrimaryAction {
  const d = q.decision;
  if (d && q.admin) {
    if (d.status === "accepted" && d.late && !d.direct && q.ownerEmail) return "remind";
    if (d.status === "signed") return "invoice";
    if (d.status === "invoiced" && !d.paidAt) return "collect";
  }
  if (q.status === "draft" && !q.pdfReady) return "prepare";
  return null;
}

/** Bandeau des lignes figées : rien pour un brouillon ou un devis déjà signalé ailleurs. */
export function lockedReason(q: {
  status: string;
  legacy: boolean;
  conversion?: string | null;
}): "accepted" | "converted" | null {
  if (q.legacy || ["archived", "deleted"].includes(q.status)) return null;
  if (["creating", "uncertain"].includes(q.conversion ?? "")) return null;
  if (q.status === "converted" || q.conversion === "complete") return "converted";
  return q.status === "draft" ? null : "accepted";
}
