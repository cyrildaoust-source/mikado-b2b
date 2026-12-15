// Constat 09 : recherche tolérante au clavier belge. « Carl Hansen & Son »
// trouve « Carl Hansen & Søn » : accents, ø, œ, æ, ß et esperluettes
// ramenés à une forme simple.
const LIGATURES: Record<string, string> = { ø: "o", œ: "oe", æ: "ae", ß: "ss", ł: "l", đ: "d" };

export function fold(s: string) {
  return s
    .toLowerCase()
    .replace(/[øœæßłđ]/g, (c) => LIGATURES[c])
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/&|\band\b|\bet\b|\bund\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function matches(name: string, query: string) {
  const q = fold(query);
  return !q || fold(name).includes(q);
}

/** Distance d'édition, une inversion de deux lettres comptant pour une. */
function distance(a: string, b: string) {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** Nom le plus proche quand rien ne correspond (faute de frappe), ou null. */
export function closest(names: string[], query: string) {
  const q = fold(query);
  if (q.length < 3) return null;
  let best: { name: string; d: number } | null = null;
  for (const name of names) {
    const f = fold(name);
    // Compare au début du nom, à la longueur de la saisie.
    const d = Math.min(distance(q, f.slice(0, q.length)), distance(q, f));
    if (!best || d < best.d) best = { name, d };
  }
  return best && best.d <= Math.max(1, Math.floor(q.length / 4)) ? best.name : null;
}

/**
 * Pourquoi un devis sort pour une recherche (relecture 4, W8 Vapi) : quand ni
 * son titre, ni son client, ni son numéro ne contiennent la saisie, c'est une
 * de ses lignes. On dit laquelle : la marque et le nombre de lignes, la
 * référence ou la désignation (la palette l'écrit « Verpan · 3 lignes »,
 * « Réf. 1234-56 »). null si le titre, le client ou le numéro suffisent, ou
 * si rien n'est lisible.
 */
export type MatchReason = { vendor: string; lines: number } | { sku: string } | { name: string };

export function matchReason(
  quote: { title?: string | null; customer?: string | null; number?: string | null; state?: string | null },
  query: string,
): MatchReason | null {
  const q = fold(query);
  if (!q) return null;
  if ([quote.title, quote.customer, quote.number].some((v) => v && fold(v).includes(q))) return null;
  let state: unknown;
  try {
    state = JSON.parse(quote.state || "null");
  } catch {
    return null;
  }
  const vendors = new Map<string, number>();
  let sku: string | null = null;
  let name: string | null = null;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.vendor === "string" && fold(o.vendor).includes(q)) vendors.set(o.vendor, (vendors.get(o.vendor) ?? 0) + 1);
    else if (!sku && typeof o.sku === "string" && fold(o.sku).includes(q)) sku = o.sku;
    else if (!name && typeof o.name === "string" && fold(o.name).includes(q)) name = o.name;
    Object.values(o).forEach(walk);
  };
  walk(state);
  if (vendors.size) {
    const [vendor, lines] = [...vendors].sort((a, b) => b[1] - a[1])[0];
    return { vendor, lines };
  }
  if (sku) return { sku };
  return name ? { name } : null;
}
