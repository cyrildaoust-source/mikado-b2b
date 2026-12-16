/**
 * Pagination « Voir plus » des listes à chargement progressif (Cyril, 14/12/2026 :
 * « beaucoup de listes sont sans fin, et si j'ai 200 lignes de journal ? »).
 *
 * Pour les résultats numérotés à total connu, voir pagination.ts.
 * Une liste montre une première tranche ; « Voir plus » ajoute la suivante en
 * dessous. Le nombre de tranches affichées vit dans l'adresse (`?liste=3`),
 * lu par le loader, qui ne demande à la base que ces lignes plus une, pour
 * savoir s'il en reste. Pas de cache à côté du loader : après une action sur
 * une ligne, la liste revalidée garde ses tranches ; recharger la page ou
 * partager le lien redonne le même écran.
 *
 * Serveur : `const p = voirPlus(url, "journal")`, puis `take: p.take` dans la
 * requête Prisma et `p.cut(rows)`. Une liste déjà calculée en mémoire passe
 * aussi par `p.cut(rows)`. Écran : `<VoirPlus page={…} />`.
 */

/** Lignes par tranche, sauf liste qui demande autre chose. */
export const PAR_PAGE = 25;

/** Garde-fou : une adresse trafiquée ne demande pas un million de lignes. */
export const MAX_PAGES = 200;

/** Ce que l'écran reçoit d'une liste paginée. */
export type Tranche<T> = {
  items: T[];
  /** Paramètre d'adresse propre à cette liste. */
  key: string;
  /** Tranches affichées. */
  pages: number;
  /** Il reste des lignes après celles-ci. */
  more: boolean;
  /** Nombre total quand la liste le connaît sans effort, sinon null. */
  total: number | null;
};

export function pagesOf(search: URLSearchParams, key: string): number {
  const n = Math.floor(Number(search.get(key)));
  return Number.isFinite(n) && n > 1 ? Math.min(n, MAX_PAGES) : 1;
}

/**
 * Lecture d'une liste paginée dans l'adresse.
 * `take` va à Prisma (une ligne de plus que montré), `cut` coupe le résultat.
 */
export function voirPlus(url: URL | string, key: string, size = PAR_PAGE) {
  const search = new URL(url, "http://x").searchParams;
  const pages = pagesOf(search, key);
  const limit = pages * size;
  return {
    key,
    pages,
    limit,
    take: limit + 1,
    /**
     * Coupe la liste. `reveal` : une ligne visée par un lien (e-mail, ancre)
     * qui tombe plus loin agrandit la coupe jusqu'à sa tranche.
     */
    cut<T>(
      rows: T[],
      total: number | null = null,
      reveal?: (row: T) => boolean,
    ): Tranche<T> {
      const at = reveal ? rows.findIndex(reveal) : -1;
      const shown =
        at >= limit ? Math.min(Math.ceil((at + 1) / size), MAX_PAGES) : pages;
      return {
        items: rows.slice(0, shown * size),
        key,
        pages: shown,
        more: rows.length > shown * size,
        total,
      };
    },
  };
}

export type VoirPlusPage = ReturnType<typeof voirPlus>;

/** Adresse de la tranche suivante, à partir de l'adresse actuelle. */
export function nextSearch(search: string, key: string, pages: number): string {
  const params = new URLSearchParams(search);
  params.set(key, String(Math.min(pages + 1, MAX_PAGES)));
  return `?${params}`;
}
