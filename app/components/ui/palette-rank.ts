/**
 * Classement des résultats de la palette ⌘K (relecture 5, défaut 17 ; Mobbin
 * W8) : une correspondance sur le nom passe avant une correspondance dans le
 * contenu. « Ver » ouvre la marque Verpan avant les devis qui citent un
 * « Vert foncé » dans une ligne.
 *
 *   0 nom exact · 1 début du nom · 2 début d'un mot du nom · 3 dans le nom
 *   4 autre champ (marque d'une commande, e-mail, SKU) · 5 contenu seul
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
  if (n.includes(q)) return 3;
  return NO_MATCH;
}

/** Meilleur rang parmi des noms ; `other` (4) si un autre champ correspond,
 * sinon 5 (contenu). */
export function bestRank(names: (string | null | undefined)[], term: string, others: (string | null | undefined)[] = []) {
  const r = Math.min(NO_MATCH, ...names.map((n) => nameRank(n, term)));
  if (r < NO_MATCH) return r;
  return others.some((o) => nameRank(o, term) < NO_MATCH) ? 4 : 5;
}

/** Trie sans casser l'ordre du serveur à rang égal. */
export function byRank<T>(items: T[], rank: (x: T) => number): T[] {
  return items
    .map((x, i) => ({ x, i, r: rank(x) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((e) => e.x);
}

/** Groupes classés par leur meilleur résultat ; à rang égal, l'ordre donné. */
export function rankGroups<G extends { rank: number }>(groups: G[]): G[] {
  return byRank(groups, (g) => g.rank);
}
