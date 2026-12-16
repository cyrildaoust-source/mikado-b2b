// Constat 09 : recherche tolérante au clavier belge. « Carl Hansen & Son »
// trouve « Carl Hansen & Søn » : accents, ø, œ, æ, ß et esperluettes
// ramenés à une forme simple.
const LIGATURES: ReadonlyMap<string, string> = new Map(Object.entries({ ø: "o", œ: "oe", æ: "ae", ß: "ss", ł: "l", đ: "d" }));

/** Recherche littérale des références, titres et noms (ponctuation comprise). */
export function literalFold(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function paletteTerm(s: string) {
  // La même clé doit survivre à la limite du serveur et à l'encodage de l'URL.
  return s.trim().normalize("NFC").slice(0, 100).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
}

export function fold(s: string) {
  return s
    .toLowerCase()
    .replace(/[øœæßłđ]/g, (c) => LIGATURES.get(c) ?? c)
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

export function closest(names: string[], query: string) {
  const q = fold(query);
  if (q.length < 3) return null;
  let best: { name: string; d: number } | null = null;
  for (const name of names) {
    const f = fold(name);
    const d = Math.min(distance(q, f.slice(0, q.length)), distance(q, f));
    if (!best || d < best.d) best = { name, d };
  }
  return best && best.d <= Math.max(1, Math.floor(q.length / 4)) ? best.name : null;
}
