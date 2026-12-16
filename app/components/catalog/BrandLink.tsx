import { Link } from "react-router";
import { useCatalogueLinks } from "./QuoteDestination";
import { brandHref } from "../../domain/relations";

/**
 * Nom d'une marque qui ouvre sa page (champs relationnels, Cyril, 14/12/2026).
 * À utiliser partout où l'outil écrit le nom d'une marque, sauf dans un lien
 * ou un bouton (carte du catalogue entière cliquable) : tests/relations.test.ts
 * refuse un nom de marque laissé en texte ailleurs.
 */
export function BrandLink({
  vendor,
  className,
  pieces,
  quoteId,
}: {
  vendor: string;
  className?: string;
  pieces?: boolean;
  quoteId?: number;
}) {
  const keepQuote = useCatalogueLinks(quoteId?.toString() ?? null);
  return (
    <Link to={keepQuote(brandHref(vendor, { pieces }))} className={className ? `brand-link ${className}` : "brand-link"}>
      {vendor}
    </Link>
  );
}
