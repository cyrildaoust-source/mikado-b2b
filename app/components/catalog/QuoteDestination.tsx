import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useNavigationType, useRouteLoaderData } from "react-router";
import { catalogueLinks, NO_QUOTE, QUOTE_PARAM } from "../../domain/add-target";

const Destination = createContext<string | null>(null);
const AfterAdd = createContext<(id: number) => void>(() => {});

export function useAfterProductAdd() {
  return useContext(AfterAdd);
}

// Le contexte appartient à l’onglet et au compte, jamais à un cookie partagé.
// L’adresse prend le dessus, y compris au retour arrière ou après « aucun ».
export function QuoteDestination({ children }: { children: ReactNode }) {
  const { pathname, search, key } = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const grid = useRouteLoaderData<typeof import("../../routes/app.catalogue._index").loader>("routes/app.catalogue._index");
  const images = useRouteLoaderData<typeof import("../../routes/app.inspirations").loader>("routes/app.inspirations");
  const board = images?.project?.id.toString() ?? (images?.suggested?.startsWith("p:") ? images.suggested.slice(2) : undefined);
  const detail = useRouteLoaderData<typeof import("../../routes/app.catalogue.$id").loader>("routes/app.catalogue.$id");
  const param = new URLSearchParams(search).get(QUOTE_PARAM);
  const explicit = grid ? grid.openQuote?.id.toString() ?? (param === null ? null : NO_QUOTE)
    : detail ? detail.catalogueTarget
    : board ?? pathname.match(/^\/app\/quotes\/(\d+)(?:\/|$)/)?.[1] ?? (param === "" ? NO_QUOTE : param);
  const [last, remember] = useState<string | null>(explicit);
  const catalogue = !!(grid || detail);
  useEffect(() => {
    if (catalogue || explicit) remember(explicit);
  }, [catalogue, explicit]);

  // Seul un ajout confirmé depuis une fiche peut modifier la grille d’origine
  // au retour. Ni une simple visite ni une nouvelle entrée ne changent de devis.
  const origin = useRef<{ key: string; added?: number }>();
  useEffect(() => {
    if (!grid) {
      if (!detail) origin.current = undefined;
      return;
    }
    const previous = origin.current;
    origin.current = { key };
    if (navigationType !== "POP" || previous?.key !== key || !previous.added || previous.added === grid.openQuote?.id) return;
    const params = new URLSearchParams(search);
    params.set(QUOTE_PARAM, String(previous.added));
    void navigate({ search: params.toString() }, { replace: true, preventScrollReset: true });
  }, [grid, detail, key, navigationType, search, navigate]);
  const afterAdd = useCallback((id: number) => {
    if (origin.current) origin.current.added = id;
  }, []);
  return (
    <Destination.Provider value={catalogue ? explicit : explicit ?? last}>
      <AfterAdd.Provider value={afterAdd}>{children}</AfterAdd.Provider>
    </Destination.Provider>
  );
}

export function useQuoteDestination() {
  const { search } = useLocation();
  return useContext(Destination) ?? new URLSearchParams(search).get(QUOTE_PARAM);
}
export function useCatalogueLinks(quote?: string | null) {
  const selected = useQuoteDestination();
  return catalogueLinks(quote ?? selected);
}
