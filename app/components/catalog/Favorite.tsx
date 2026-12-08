import { useFetcher, useFetchers, useRouteLoaderData } from "react-router";
import { FAVORITES_API } from "../../domain/favorites";

type AppData = { favorites?: string[] | null } | undefined;

/**
 * Favoris du compte (Cyril, 07/12/2026), lus dans la barre du haut
 * (routes/app). Un cœur touché change tout de suite partout : les envois en
 * cours priment sur la liste chargée, jusqu'à ce qu'elle soit relue.
 */
export function useFavorites() {
  const data = useRouteLoaderData("routes/app") as AppData;
  const fetchers = useFetchers();
  const saved = data?.favorites;
  const pending = new Map<string, boolean>();
  for (const f of fetchers)
    if (f.formAction?.startsWith(FAVORITES_API) && f.formData)
      pending.set(String(f.formData.get("produit")), f.formData.get("intent") === "add");
  const known = new Set(saved ?? []);
  return {
    /** Faux : pas de favoris ici (présentation, compte Mikado Deco, démo). */
    enabled: Array.isArray(saved),
    has: (product: string) => pending.get(product) ?? known.has(product),
    count: () => {
      const all = new Set(known);
      for (const [p, on] of pending) on ? all.add(p) : all.delete(p);
      return all.size;
    },
  };
}

export function HeartIcon() {
  return (
    <svg className="favorite-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 13.6S1.8 9.9 1.8 5.8c0-1.9 1.4-3.3 3.2-3.3 1.3 0 2.4.7 3 1.8.6-1.1 1.7-1.8 3-1.8 1.8 0 3.2 1.4 3.2 3.3 0 4.1-6.2 7.8-6.2 7.8z" />
    </svg>
  );
}

/** Cœur d'un produit : l'ajoute aux favoris du compte, ou l'en retire. */
export function FavoriteButton({
  product,
  title,
  className = "",
}: {
  /** Identifiant numérique du produit Shopify. */
  product: string;
  title: string;
  className?: string;
}) {
  const { enabled, has } = useFavorites();
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>({
    key: `favori-${product}`,
  });
  if (!enabled || !product) return null;
  const on = has(product);
  const error = fetcher.state === "idle" ? fetcher.data?.error : undefined;
  return (
    <button
      type="button"
      className={`favorite-toggle${on ? " is-on" : ""}${className ? ` ${className}` : ""}`}
      aria-pressed={on}
      aria-label={`Favori : ${title}`}
      title={error || (on ? "Retirer des favoris" : "Ajouter aux favoris")}
      draggable={false}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        fetcher.submit(
          { intent: on ? "remove" : "add", produit: product },
          { method: "post", action: FAVORITES_API },
        );
      }}
    >
      <HeartIcon />
    </button>
  );
}
