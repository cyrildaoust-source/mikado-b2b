export type CompatiblePart = {
  numericId: string;
  title: string;
  skus?: string[];
  variant?: string;
};

export const SPARE_TAGS = ["piece-de-rechange", "piece-detachee", "rechange"] as const;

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

export const SPARE_TITLE_EXCEPTIONS = ["Aérosol", "Nettoyant", "Stylo"];

export type Shelf = "catalogue" | "pieces";

// Les comptes Studio ont aussi le rôle architecte. Seule la navigation
// change : une recherche ou un lien direct peut toujours ouvrir le rayon.
export function showSparePartsNav(user?: { id: number; role: string; team?: number[] } | null) {
  return user?.role === "admin" || !!user?.team?.includes(user.id);
}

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
