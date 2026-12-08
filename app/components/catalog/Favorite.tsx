import { useRef, useState } from "react";
import { useFetcher, useFetchers, useRouteLoaderData } from "react-router";
import {
  FAVORITES_API,
  FOLDER_NAME_MAX,
  type FavoriteFolder,
} from "../../domain/favorites";

type AppData =
  | { favorites?: string[] | null; favoriteFolders?: FavoriteFolder[] }
  | undefined;

/**
 * Favoris du compte (Cyril, 07/12/2026) et leurs dossiers (08/12/2026), lus
 * dans la barre du haut (routes/app). Un cœur touché ou un produit rangé
 * change tout de suite partout : les envois en cours priment sur la liste
 * chargée, jusqu'à ce qu'elle soit relue.
 */
export function useFavorites() {
  const data = useRouteLoaderData("routes/app") as AppData;
  const fetchers = useFetchers();
  const saved = data?.favorites;
  const pending = new Map<string, boolean>();
  const moves = new Map<string, boolean>();
  for (const f of fetchers) {
    if (!f.formAction?.startsWith(FAVORITES_API) || !f.formData) continue;
    const intent = String(f.formData.get("intent"));
    const product = String(f.formData.get("produit") || "");
    if (intent === "add" || intent === "remove") pending.set(product, intent === "add");
    if (intent === "folder-put" || intent === "folder-take") {
      moves.set(`${f.formData.get("dossier")}|${product}`, intent === "folder-put");
      if (intent === "folder-put") pending.set(product, true);
    }
  }
  const known = new Set(saved ?? []);
  const has = (product: string) => pending.get(product) ?? known.has(product);
  const folders = (data?.favoriteFolders ?? []).map((folder) => {
    const items = new Map(folder.items.map((i) => [i.productId, i.variantId]));
    for (const [key, on] of moves) {
      const [id, product] = key.split("|");
      if (Number(id) !== folder.id) continue;
      if (on && !items.has(product)) items.set(product, null);
      if (!on) items.delete(product);
    }
    // Un produit retiré des favoris quitte aussi les dossiers.
    for (const [product, on] of pending) if (!on) items.delete(product);
    return {
      id: folder.id,
      name: folder.name,
      items: [...items].map(([productId, variantId]) => ({ productId, variantId })),
    };
  });
  return {
    /** Faux : pas de favoris ici (compte Mikado Deco, démo anonyme). */
    enabled: Array.isArray(saved),
    has,
    folders,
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

/**
 * Cœur d'un produit. Vide : le produit entre dans les favoris d'un toucher.
 * Plein : un menu le range dans des dossiers, en crée un, ou le retire des
 * favoris (Cyril, 08/12/2026).
 */
export function FavoriteButton({
  product,
  title,
  variant,
  className = "",
}: {
  /** Identifiant numérique du produit Shopify. */
  product: string;
  title: string;
  /** Finition vue (gid) : gardée quand le produit est rangé dans un dossier. */
  variant?: string;
  className?: string;
}) {
  const { enabled, has, folders } = useFavorites();
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>({
    key: `favori-${product}`,
  });
  const creator = useFetcher<{ ok?: boolean; error?: string; folder?: number }>();
  const menu = useRef<HTMLDetailsElement>(null);
  const [naming, setNaming] = useState(false);
  if (!enabled || !product) return null;
  const on = has(product);
  const error =
    (creator.state === "idle" ? creator.data?.error : undefined) ||
    (fetcher.state === "idle" ? fetcher.data?.error : undefined);
  const send = (fields: Record<string, string>, f = fetcher) =>
    f.submit(
      { produit: product, ...(variant ? { variante: variant } : {}), ...fields },
      { method: "post", action: FAVORITES_API },
    );
  const classes = `favorite-toggle${on ? " is-on" : ""}${className ? ` ${className}` : ""}`;
  if (!on)
    return (
      <button
        type="button"
        className={classes}
        aria-pressed={false}
        aria-label={`Favori : ${title}`}
        title={error || "Ajouter aux favoris"}
        draggable={false}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          send({ intent: "add" });
        }}
      >
        <HeartIcon />
      </button>
    );
  return (
    <details
      ref={menu}
      className={`action-menu favorite-menu${className ? ` ${className}-menu` : ""}`}
      onToggle={(e) => {
        if (!e.currentTarget.open) return setNaming(false);
        // Sur téléphone, le menu ne reste pas sous la barre du devis.
        const pop = e.currentTarget.querySelector(":scope > div");
        requestAnimationFrame(() => pop?.scrollIntoView({ block: "nearest" }));
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <summary
        className={classes}
        aria-label={`Favori : ${title}, ranger dans un dossier`}
        title="Dans vos favoris · ranger dans un dossier"
        draggable={false}
      >
        <HeartIcon />
      </summary>
      <div className="favorite-menu-list" role="group" aria-label={`Dossiers de ${title}`}>
        <p className="favorite-menu-title">Ranger dans un dossier</p>
        {folders.map((folder) => (
          <FolderToggle
            key={folder.id}
            folder={folder}
            product={product}
            variant={variant}
          />
        ))}
        {naming ? (
          <div className="favorite-menu-new">
            <input
              autoFocus
              aria-label="Nom du nouveau dossier"
              placeholder="Nom du dossier"
              maxLength={FOLDER_NAME_MAX}
              onKeyDown={(e) => {
                if (e.key === "Escape") setNaming(false);
                if (e.key !== "Enter") return;
                e.preventDefault();
                const name = e.currentTarget.value.trim();
                if (!name) return;
                send({ intent: "folder-create", nom: name }, creator);
                setNaming(false);
              }}
            />
            <button
              type="button"
              onClick={(e) => {
                const input = e.currentTarget.previousElementSibling as HTMLInputElement;
                const name = input.value.trim();
                if (!name) return input.focus();
                send({ intent: "folder-create", nom: name }, creator);
                setNaming(false);
              }}
            >
              Créer
            </button>
          </div>
        ) : (
          <button type="button" className="favorite-menu-add" onClick={() => setNaming(true)}>
            <span className="favorite-check" aria-hidden="true">+</span>
            <span>Nouveau dossier</span>
          </button>
        )}
        {error && (
          <p className="favorite-menu-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="favorite-menu-remove"
          onClick={() => {
            if (menu.current) menu.current.open = false;
            send({ intent: "remove" });
          }}
        >
          Retirer des favoris
        </button>
      </div>
    </details>
  );
}

/** Un dossier du menu : son propre envoi, pour cocher vite plusieurs dossiers. */
function FolderToggle({
  folder,
  product,
  variant,
}: {
  folder: { id: number; name: string; items: { productId: string }[] };
  product: string;
  variant?: string;
}) {
  const fetcher = useFetcher<{ error?: string }>({ key: `favori-${product}-${folder.id}` });
  const inside = folder.items.some((i) => i.productId === product);
  return (
    <button
      type="button"
      aria-pressed={inside}
      title={fetcher.state === "idle" ? fetcher.data?.error : undefined}
      onClick={() =>
        fetcher.submit(
          {
            intent: inside ? "folder-take" : "folder-put",
            dossier: String(folder.id),
            produit: product,
            ...(variant ? { variante: variant } : {}),
          },
          { method: "post", action: FAVORITES_API },
        )
      }
    >
      <span className="favorite-check" aria-hidden="true">
        {inside ? "✓" : ""}
      </span>
      <span>{folder.name}</span>
    </button>
  );
}
