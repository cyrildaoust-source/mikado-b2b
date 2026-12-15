/**
 * Classement des résultats de la palette ⌘K (relecture 5, défaut 17 ; Mobbin
 * W8) : dans chaque groupe, une correspondance sur le nom passe avant une
 * correspondance dans le contenu.
 *
 *   0 nom exact · 1 début du nom · 2 début d'un mot du nom
 *   3 début d'un mot d'un autre champ ou du contenu trouvé (marque d'une
 *     ligne, SKU, e-mail) · 4 milieu d'un mot du nom · 5 milieu d'un mot
 *     d'un autre champ · 6 contenu seul
 *
 * Un début de mot passe toujours avant un milieu de mot (relecture 6,
 * défaut 17) : pour « Ver », un devis qui cite Verpan passe avant un devis
 * « cuisine ouverte ».
 */
import { fold } from "../../domain/search-fold";

export const NO_MATCH = 9;

/** Rang d'un nom pour la saisie, NO_MATCH s'il ne la contient pas. */
export function nameRank(name: string | null | undefined, term: string): number {
  const q = fold(term);
  const n = fold(name ?? "");
  if (!q || !n) return NO_MATCH;
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  if (` ${n}`.includes(` ${q}`)) return 2;
  if (n.includes(q)) return 4;
  return NO_MATCH;
}

/** Rang d'un autre champ : 3 au début d'un mot, 5 au milieu. */
function otherRank(text: string | null | undefined, term: string): number {
  const r = nameRank(text, term);
  return r === NO_MATCH ? NO_MATCH : r <= 2 ? 3 : 5;
}

/** Meilleur rang parmi des noms et d'autres champs ; 6 (contenu seul) si
 * rien ne contient la saisie. */
export function bestRank(names: (string | null | undefined)[], term: string, others: (string | null | undefined)[] = []) {
  const r = Math.min(
    NO_MATCH,
    ...names.map((n) => nameRank(n, term)),
    ...others.map((o) => otherRank(o, term)),
  );
  return r < NO_MATCH ? r : 6;
}

/** Trie sans casser l'ordre du serveur à rang égal. */
export function byRank<T>(items: T[], rank: (x: T) => number): T[] {
  return items
    .map((x, i) => ({ x, i, r: rank(x) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((e) => e.x);
}

/**
 * Ordre des groupes, toujours le même quelle que soit la saisie (relecture 6,
 * défaut 17) : Devis, Commandes, Architectes, Marques, Produits.
 */
export const GROUP_ORDER = ["devis", "commandes", "architectes", "marques", "produits"] as const;

export function orderGroups<G extends { id: string }>(groups: G[]): G[] {
  const at = (id: string) => {
    const i = (GROUP_ORDER as readonly string[]).indexOf(id);
    return i < 0 ? GROUP_ORDER.length : i;
  };
  return [...groups].sort((a, b) => at(a.id) - at(b.id));
}

/**
 * Meilleur résultat (relecture 7, défaut 1 ; Mobbin W8, Vapi, Devin) : une
 * entité dont le nom est la saisie, ou commence par elle (architecte, marque,
 * produit), passe en tête, au-dessus des devis trouvés par leur contenu. Un
 * devis ou une commande n'y monte que sur un nom ou un numéro exact. Les
 * groupes gardent ensuite leur ordre fixe, sans ces lignes.
 */
export const ENTITY_GROUPS = ["architectes", "marques", "produits"] as const;
export const BEST_MAX = 3;

export function bestHits(
  hits: { key: string; group: string; rank: number }[],
  max = BEST_MAX,
): string[] {
  const at = (id: string) => (GROUP_ORDER as readonly string[]).indexOf(id);
  const entity = (g: string) => (ENTITY_GROUPS as readonly string[]).includes(g);
  return hits
    .map((h, i) => ({ ...h, i }))
    .filter((h) => h.rank === 0 || (h.rank <= 1 && entity(h.group)))
    .sort((a, b) => a.rank - b.rank || at(a.group) - at(b.group) || a.i - b.i)
    .slice(0, max)
    .map((h) => h.key);
}
