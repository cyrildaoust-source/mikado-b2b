/**
 * « a, b et c » : énumération française pour les messages (audit du 11/12/2026 :
 * « la date de livraison souhaitée, l'adresse de livraison restent à confirmer »
 * se lisait comme une phrase coupée).
 */
export function liste(items: readonly string[]): string {
  return new Intl.ListFormat("fr", { style: "long", type: "conjunction" }).format(items);
}
