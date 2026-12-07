/**
 * Titres affichés : une dimension ne se coupe pas en fin de ligne (« 119 ×
 * 150 / cm », « Ø 35 / cm »). Espaces insécables autour de ×, après Ø et
 * entre un nombre et son unité. Pour l'affichage seulement : la valeur
 * enregistrée, cherchée ou envoyée à Shopify reste le titre d'origine.
 */
export function tidy(title: string): string {
  return title
    .replace(/(\d) (?=(?:cm|mm|m|kg|g|l|L|W|V|%)(?![\p{L}\d]))/gu, "$1 ")
    .replace(/ × /g, " × ")
    .replace(/Ø (?=\d)/g, "Ø ");
}
