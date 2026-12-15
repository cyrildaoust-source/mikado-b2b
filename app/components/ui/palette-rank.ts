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
