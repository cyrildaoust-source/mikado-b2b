/**
 * En-tête de page (relecture du 14/12/2026, défauts 61 et 84) : titre,
 * sous-titre facultatif, actions à droite, hauteur fixe. Le titre est à la
 * même place sur toutes les pages, qu'il y ait un bouton ou non.
 *
 * Sous-titre : seulement s'il change une décision, court, sans point final,
 * 13 px gris (design.css). Les pages qui écrivent encore
 * `<header className="list-header">` ont le même dessin.
 */
import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

export function PageHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Boutons de la page, taille par défaut (36 px). */
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("list-header page-header", className)}>
      <div className="page-header-text">
        <h1>{title}</h1>
        {subtitle && <p className="page-header-sub">{subtitle}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  );
}
