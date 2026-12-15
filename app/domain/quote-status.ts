// État d'un devis vu par toutes les pages : verrouillé par sa conversion,
// conversion à vérifier, version publiée avec son PDF. Ces règles étaient
// recopiées dans l'éditeur, les services et le tableau de bord ; elles vivent ici
// pour que le navigateur et le serveur lisent la même chose.
//
// Les filtres SQL de services/quotes.server.ts (draft, ready, sent, relance)
// traduisent les mêmes règles et doivent rester alignés sur ce fichier.

type ConversionLike =
  { status: string; orderStatus?: string | null } | null | undefined;

/** Conversion en cours, incertaine ou faite : le devis ne se modifie plus. */
const LOCKING = ["creating", "uncertain", "complete"];
/** Création interrompue : à vérifier dans Shopify. */
const PENDING = ["creating", "uncertain"];

export function conversionLocks(conversion: ConversionLike) {
  return !!conversion && LOCKING.includes(conversion.status);
}

/** Le brouillon Shopify n'est pas confirmé : le devis attend une vérification. */
export function conversionPending(conversion: ConversionLike) {
  return !!conversion && PENDING.includes(conversion.status);
}

/** Brouillon ou commande Shopify à vérifier (liste, tableau de bord, relances). */
export function conversionNeedsCheck(conversion: ConversionLike) {
  return (
    conversionPending(conversion) ||
    (!!conversion && PENDING.includes(conversion.orderStatus || ""))
  );
}

/** Le devis se modifie encore : brouillon sans conversion qui le fige. */
export function quoteEditable(q: {
  status: string;
  conversion?: ConversionLike;
}) {
  return q.status === "draft" && !conversionLocks(q.conversion);
}

type RevisionLike = {
  version: number;
  publishedNumber: number | null;
  pdfGeneratedAt?: unknown;
  sentAt?: unknown;
};

/** Révision numérotée dont le PDF existe : elle peut partir chez le client. */
export function isReleased(
  r:
    Pick<RevisionLike, "publishedNumber" | "pdfGeneratedAt"> | null | undefined,
) {
  return !!r?.publishedNumber && !!r.pdfGeneratedAt;
}

/** Dernière révision publiée avec son PDF (les révisions arrivent de la plus récente à la plus ancienne). */
export function lastReleased<R extends RevisionLike>(revisions?: R[]) {
  return revisions?.find(isReleased);
}

/** La version en cours a son PDF. */
export function currentRelease<R extends RevisionLike>(q: {
  version: number;
  revisions?: R[];
}) {
  return q.revisions?.find((r) => isReleased(r) && r.version === q.version);
}

/** Décision rouverte par le client ou annulée par Mikado : elle n'a plus de suite. */
const ENDED_DECISION = ["reopened", "cancelled"];

/** Filtre Prisma des décisions en cours, partagé par tous les services. */
export const LIVE_DECISION_STATUS = { notIn: ENDED_DECISION };

export function isLiveDecision(d: { status: string }) {
  return !ENDED_DECISION.includes(d.status);
}
