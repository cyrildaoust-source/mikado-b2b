/**
 * Classement d'une page de résultats du catalogue (test complet du
 * 14/12/2026 : « table » donnait des tabourets et des boîtes avant les
 * tables, un nom exact n'arrivait pas en tête). Shopify cherche dans tous les
 * champs ; ici, le titre et la catégorie passent devant, sans rien retirer.
 */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Mots singuliers : « tables » trouve « table », « chaises » trouve « chaise ». */
const stem = (w: string) => (w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : w);

export function searchScore(p: { title: string; productType?: string }, q: string) {
  const query = fold(q);
  if (!query) return 0;
  const title = fold(p.title);
  const words = query.split(" ").map(stem);
  const titleWords = title.split(" ").map(stem);
  const typeWords = fold(p.productType || "").split(" ").map(stem);
  const inTitle = words.filter((w) => titleWords.some((t) => t.startsWith(w))).length;
  const inType = words.filter((w) => typeWords.some((t) => t.startsWith(w))).length;
  let score = 0;
  if (title === query) score += 1000;
  else if (title.startsWith(query)) score += 500;
  if (inTitle === words.length) score += 200;
  // Premier mot du titre : « Table basse » avant « Lampe de table ».
  if (titleWords[0] && words.some((w) => titleWords[0].startsWith(w))) score += 60;
  if (inType === words.length) score += 120;
  score += inTitle * 20 + inType * 10;
  return score;
}

/** Tri stable : à score égal, l'ordre de Shopify est gardé. */
export function rankBySearch<T extends { title: string; productType?: string }>(items: T[], q?: string) {
  if (!q?.trim()) return items;
  return items
    .map((item, i) => ({ item, i, s: searchScore(item, q) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.item);
}
