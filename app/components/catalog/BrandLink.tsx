import { Link } from "react-router";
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
}: {
  vendor: string;
  className?: string;
  pieces?: boolean;
}) {
  return (
    <Link to={brandHref(vendor, { pieces })} className={className ? `brand-link ${className}` : "brand-link"}>
      {vendor}
    </Link>
  );
}
