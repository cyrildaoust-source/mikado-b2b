import { tagLabel } from "./relations";
import { shelfOf } from "./spare-parts";
import { universeOf } from "./categories";

/**
 * Adresse du catalogue (/app/catalogue?…) : lue par le chargeur, réécrite par
 * la page pour la page suivante, l'autre rayon ou une autre recherche. Les
 * paramètres gardent toujours le même ordre, pour que les adresses restent
 * identiques d'une page à l'autre.
 */
export type CatalogSort = "prix-asc" | "prix-desc" | "delai" | "finitions" | "";

function catalogSort(value: string | null): CatalogSort {
  return value === "prix-asc" || value === "prix-desc" || value === "delai" || value === "finitions" ? value : "";
}

export type CatalogQuery = ReturnType<typeof parseCatalogQuery>;

/** Une nouvelle première page remplace le classement qui a changé en cours de lecture. */
export function mergeCatalogPage<T extends { id: string }>(
  shown: T[], page: { items: T[]; restart: boolean },
): T[] {
  if (page.restart) return page.items;
  const known = new Set(shown.map((item) => item.id));
  return [...shown, ...page.items.filter((item) => !known.has(item.id))];
}

const list = (p: URLSearchParams, key: string, max: number) =>
  [...new Set(p.getAll(key))].flatMap((v) => v.slice(0, max) || []).slice(0, 30);

export function parseCatalogQuery(p: URLSearchParams) {
  // Pièces détachées : un catalogue à part (Cyril, 10/12/2026).
  const rayon = shelfOf(p.get("rayon"));
  const tag = p.get("tag") || "";

  return {
    sort: catalogSort(p.get("tri")),
    tag: tagLabel(tag) ? tag : "",
    vendors: list(p, "marque", 150),
    type: "",
    types: list(p, "famille", 150),
    designers: list(p, "designer", 150),
    model: (p.get("modele") || "").slice(0, 200),
    q: (p.get("q") || "").slice(0, 150),
    after: p.get("apres") || undefined,
    rayon,
    // En stock : une case des filtres (Cyril, 11/12/2026), pièces détachées à part.
    enStock: p.get("stock") === "1" && rayon !== "pieces",
    // Mobilier, luminaires ou objets (Cyril, 11/12/2026) ; sans univers, tout le catalogue.
    univers: rayon === "pieces" ? undefined : universeOf(p.get("univers")),
  };
}

/** Paramètres d'une adresse du catalogue, dans l'ordre fixe. */
export function catalogSearch(f: {
  rayon?: string;
  univers?: string;
  enStock?: boolean;
  q?: string;
  tag?: string;
  vendors?: string[];
  types?: string[];
  designers?: string[];
  model?: string;
  after?: string;
  sort?: CatalogSort;
}) {
  const p = new URLSearchParams();
  if (f.rayon === "pieces") p.set("rayon", "pieces");
  if (f.univers) p.set("univers", f.univers);
  if (f.enStock) p.set("stock", "1");

  if (f.tag) p.set("tag", f.tag);

  if (f.q) p.set("q", f.q);
  f.vendors?.forEach((v) => p.append("marque", v));
  f.types?.forEach((t) => p.append("famille", t));
  f.designers?.forEach((d) => p.append("designer", d));
  if (f.model) p.set("modele", f.model);
  if (f.sort) p.set("tri", f.sort);
  if (f.after) p.set("apres", f.after);
  return p;
}
