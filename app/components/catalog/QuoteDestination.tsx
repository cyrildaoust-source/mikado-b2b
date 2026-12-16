import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation, useRouteLoaderData } from "react-router";
import { catalogueLinks, NO_QUOTE, QUOTE_PARAM } from "../../domain/add-target";

const Destination = createContext<string | null>(null);

// Le contexte appartient à l’onglet et au compte, jamais à un cookie partagé.
// L’adresse prend le dessus, y compris au retour arrière ou après « aucun ».
export function QuoteDestination({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const grid = useRouteLoaderData<typeof import("../../routes/app.catalogue._index").loader>("routes/app.catalogue._index");
  const images = useRouteLoaderData<typeof import("../../routes/app.inspirations").loader>("routes/app.inspirations");
  const board = images?.project?.id.toString() ?? (images?.suggested?.startsWith("p:") ? images.suggested.slice(2) : undefined);
  const detail = useRouteLoaderData<typeof import("../../routes/app.catalogue.$id").loader>("routes/app.catalogue.$id");
  // Au retour par l'historique, la grille peut avoir chargé un devis par défaut.
  // Le lien de navigation doit suivre le devis que l'utilisateur voit.
  const param = new URLSearchParams(search).get(QUOTE_PARAM);
  const explicit = board ?? detail?.catalogueTarget ?? grid?.openQuote?.id.toString() ?? pathname.match(/^\/app\/quotes\/(\d+)(?:\/|$)/)?.[1]
    ?? (param === "" ? NO_QUOTE : param);
  const [last, remember] = useState<string | null>(null);
  useEffect(() => { if (explicit) remember(explicit); }, [explicit]);
  return <Destination.Provider value={explicit ?? last}>{children}</Destination.Provider>;
}

export function useQuoteDestination() {
  const { search } = useLocation();
  return useContext(Destination) ?? new URLSearchParams(search).get(QUOTE_PARAM);
}
export function useCatalogueLinks(quote?: string | null) {
  const selected = useQuoteDestination();
  return catalogueLinks(quote ?? selected);
}
