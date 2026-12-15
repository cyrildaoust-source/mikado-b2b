// Tissus par catégorie de prix : l'importateur les écrit dans
// custom.product_features, après « Tissus par catégorie de prix : »
// (« Revêtements par catégorie de prix : » quand le cuir est proposé).
// Exemple : « Tissu catégorie 1 : Grain, Hot Madison. Cuir catégorie 2 : Noble Leather. »
// On en tire un tableau catégorie → tissus pour la fiche, et le reste du texte
// garde sa place dans les caractéristiques.

export type PriceCategory = { label: string; materials: string[] };
export type PriceCategories = { title: string; rows: PriceCategory[] };

const HEADING = /(Tissus|Revêtements)\s+par\s+catégorie\s+de\s+prix\s*:\s*/i;
// « Tissu catégorie 1 : a, b, c. » ; le point final est facultatif en fin de texte.
const ROW = /\s*([A-ZÀ-Ý][\p{L}-]*(?:\s[\p{L}-]+)?\s+catégorie\s+[\p{L}\d]+)\s*:\s*([^.:]+?)\s*(?:\.|$)/uy;

/** Sépare le tableau des catégories du reste du texte. Sans titre reconnu ou
 * sans ligne lisible, le texte reste tel quel et `categories` vaut null. */
export type SplitCategories = { categories: PriceCategories | null; rest: string };

export function splitPriceCategories(text: string): SplitCategories {
  const head = HEADING.exec(text);
  if (!head) return { categories: null, rest: text };
  const rows: PriceCategory[] = [];
  ROW.lastIndex = head.index + head[0].length;
  let end = ROW.lastIndex;
  for (let m = ROW.exec(text); m; m = ROW.exec(text)) {
    const materials = m[2]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!materials.length) break;
    rows.push({ label: m[1].replace(/\s+/g, " "), materials });
    end = ROW.lastIndex;
  }
  if (!rows.length) return { categories: null, rest: text };
  const title = `${head[1][0].toUpperCase()}${head[1].slice(1).toLowerCase()} par catégorie de prix`;
  const rest = `${text.slice(0, head.index)} ${text.slice(end)}`.replace(/\s+/g, " ").trim();
  return { categories: { title, rows }, rest };
}

const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Ligne qui correspond à la finition choisie : « Tissu catégorie 3 » par son
 * libellé, « Moss 0014 » par le tissu dont le nom ouvre la finition. */
export function categoryOf(
  categories: PriceCategories,
  finish: string,
): number {
  const f = fold(finish);
  if (!f) return -1;
  const byLabel = categories.rows.findIndex((r) => fold(r.label) === f);
  if (byLabel >= 0) return byLabel;
  let best = -1,
    len = 0;
  categories.rows.forEach((r, i) => {
    for (const m of r.materials) {
      const n = fold(m);
      if ((f === n || f.startsWith(`${n} `)) && n.length > len) {
        best = i;
        len = n.length;
      }
    }
  });
  return best;
}
