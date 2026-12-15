/**
 * Champ de recherche d'une liste (relecture du 14/12/2026, défaut 85) : le
 * même dessin que le bouton « Rechercher » de la barre latérale (loupe dans
 * le champ, filet fin, fond de page), une largeur maximale de 24rem.
 * Placeholder : ce qu'on cherche, « Rechercher un devis, un client… ».
 */
import * as React from "react";
import { Search } from "lucide-react";
import { Input } from "./input";
import { cn } from "~/lib/utils";

type Props = Omit<React.ComponentPropsWithoutRef<"input">, "type"> & {
  /** Classe du conteneur (largeur, marge). */
  wrapperClassName?: string;
};

export const SearchField = React.forwardRef<HTMLInputElement, Props>(function SearchField(
  { className, wrapperClassName, ...props },
  ref,
) {
  return (
    <div data-slot="search-field" className={cn("relative w-full max-w-sm", wrapperClassName)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input ref={ref} type="search" className={cn("bg-background pl-8", className)} {...props} />
    </div>
  );
});
