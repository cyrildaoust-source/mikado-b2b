import { expandLine, type QuoteState } from "./quote";

/**
 * Test de la variante (Cyril, 14/12/2026, addendum de l'étude de marché) :
 * l'architecte change un tissu après avoir envoyé le lien. Tant qu'il n'a pas
 * préparé le PDF suivant, son client peut encore accepter la version envoyée,
 * avec l'ancien tissu et l'ancien prix. Ces deux fonctions disent quand
 * l'éditeur doit le signaler.
 */

/** Empreinte de l'offre : produits, finitions, quantités, prix et remises. */
export function offerFingerprint(s: QuoteState) {
  const lines = [
    ...s.groups.flatMap((g) =>
      g.items.flatMap((i) =>
        expandLine(i).map((l) => [g.id, l.name, l.sku, l.variantId, l.qty, l.price, l.discount]),
      ),
    ),
    ...s.extras.map((l) => ["extra", l.name, l.sku, l.variantId, l.qty, l.price, l.discount]),
  ];
  return JSON.stringify(lines);
}

/** L'offre du brouillon diffère-t-elle de celle d'une révision envoyée ? */
export const offerChanged = (sent: QuoteState, draft: QuoteState) =>
  offerFingerprint(sent) !== offerFingerprint(draft);

/**
 * Un lien encore ouvert montre une révision plus ancienne que la version en
 * cours, et cette version n'a pas de PDF : le client peut accepter l'ancienne.
 */
export function liveOlderLink(input: {
  status: string;
  version: number;
  ready: boolean;
  share: { replaced: boolean; expired: boolean; version: number } | null;
}) {
  const { status, version, ready, share } = input;
  return (
    status === "draft" &&
    !ready &&
    !!share &&
    !share.replaced &&
    !share.expired &&
    share.version !== version
  );
}
