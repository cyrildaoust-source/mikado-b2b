// Pièces détachées : un catalogue à part (Cyril, 10/12/2026). Elles « pourrissent »
// le catalogue principal ; elles restent ajoutables à un devis comme un produit.
//
// Une fiche est une pièce détachée quand l'importateur lui a posé l'une des
// étiquettes ci-dessous (toutes les fiches du type « Pièce de rechange » portent la
// première). Quelques groupes étiquetés se vendent pourtant comme des produits à part
// entière : ils restent au catalogue principal (EXCEPTIONS).

/** Étiquettes Shopify posées par l'importateur sur les pièces. */
export const SPARE_TAGS = ["piece-de-rechange", "piece-detachee", "rechange"] as const;

/**
 * Fiches étiquetées qui restent au catalogue principal : tout cas douteux y reste
 * (Cyril, 10/12/2026 : « fais ce dont tu es sûr », les pièces se trouvent de toute
 * façon par la recherche). Par marque et, au besoin, par type de produit ; sans
 * `types`, toute la marque. Relevé du 10/12/2026.
 */
export const SPARE_EXCEPTIONS: { vendor: string; types?: string[]; why: string }[] = [
  { vendor: "Airborne", types: ["Pièce de rechange"], why: "la table AO n'existe qu'en plateau et piètement" },
  { vendor: "Vitra", types: ["Housse de coussin", "Coussin"], why: "coussins décoratifs" },
  { vendor: "Fatboy", types: ["Housse"], why: "housses Original, Paletti et Sumo" },
  { vendor: "Carl Hansen & Søn", types: ["Coussin"], why: "coussins des chaises" },
  { vendor: "HKliving", types: ["Abat-jour"], why: "abat-jour décoratifs" },
  { vendor: "Pols Potten", types: ["Abat-jour"], why: "abat-jour décoratifs" },
  { vendor: "RS Barcelona", why: "accessoires de jeu" },
  { vendor: "String Furniture", why: "pieds et plinthes de la commode Relief" },
  { vendor: "Anglepoise", types: ["Pied de lampe"], why: "pieds de lampe vendus seuls" },
  { vendor: "Fritz Hansen", types: ["Pied de lampe"], why: "pied de table de la lampe AQ01" },
];

/** Produits d'entretien étiquetés (aérosols, nettoyant, stylos de retouche) : au
 * catalogue principal, quelle que soit la marque. Un mot du titre qui commence
 * ainsi, comme la recherche Shopify (les recharges de stylo Alessi suivent). */
export const SPARE_TITLE_EXCEPTIONS = ["Aérosol", "Nettoyant", "Stylo"];

export type Shelf = "catalogue" | "pieces";

/** Valeur du paramètre d'adresse `rayon` : seul « pieces » ouvre les pièces. */
export const shelfOf = (v: string | null | undefined): Shelf =>
  v === "pieces" ? "pieces" : "catalogue";

const norm = (s: string) => s.trim().toLowerCase();

function excepted(p: { vendor: string; productType: string }) {
  return SPARE_EXCEPTIONS.some(
    (e) =>
      e.vendor === p.vendor &&
      (!e.types || e.types.some((t) => norm(t) === norm(p.productType))),
  );
}

/** La fiche va-t-elle dans le catalogue des pièces détachées ? */
export function isSparePart(p: {
  vendor: string;
  productType: string;
  title?: string;
  tags?: readonly string[] | null;
}) {
  const tags = new Set((p.tags || []).map(norm));
  // Comme la recherche Shopify (`title:Stylo*`) : un mot du titre qui commence ainsi.
  const words = norm(p.title || "").split(/[^\p{L}\p{N}]+/u);
  return (
    SPARE_TAGS.some((t) => tags.has(t)) &&
    !excepted(p) &&
    !SPARE_TITLE_EXCEPTIONS.some((t) => words.some((w) => w.startsWith(norm(t))))
  );
}

const quoted = (v: string) => '"' + v.replace(/[\\"]/g, "\\$&") + '"';

function exceptionTerm(e: (typeof SPARE_EXCEPTIONS)[number]) {
  const vendor = `vendor:${quoted(e.vendor)}`;
  if (!e.types?.length) return vendor;
  return `(${vendor} AND (${e.types.map((t) => `product_type:${quoted(t)}`).join(" OR ")}))`;
}

/** Négation d'une exception, sans NOT imbriqué (De Morgan) : Shopify la lit à coup sûr. */
function notExceptionTerm(e: (typeof SPARE_EXCEPTIONS)[number]) {
  const vendor = `-vendor:${quoted(e.vendor)}`;
  if (!e.types?.length) return vendor;
  return `(${vendor} OR (${e.types.map((t) => `-product_type:${quoted(t)}`).join(" AND ")}))`;
}

/**
 * Terme de recherche Shopify d'un rayon. Les deux rayons se partagent toutes les
 * fiches, sans doublon ni oubli (contrôlé sur la boutique le 10/12/2026).
 */
export function shelfQuery(shelf: Shelf) {
  // Un seul mot par début de titre : la recherche Shopify le lit comme un préfixe.
  const titles = SPARE_TITLE_EXCEPTIONS;
  if (shelf === "pieces")
    return `((${SPARE_TAGS.map((t) => `tag:${quoted(t)}`).join(" OR ")}) AND ${[
      ...SPARE_EXCEPTIONS.map(notExceptionTerm),
      ...titles.map((t) => `-title:${t}*`),
    ].join(" AND ")})`;
  return `((${SPARE_TAGS.map((t) => `-tag:${quoted(t)}`).join(" AND ")}) OR ${[
    ...SPARE_EXCEPTIONS.map(exceptionTerm),
    ...titles.map((t) => `title:${t}*`),
  ].join(" OR ")})`;
}
