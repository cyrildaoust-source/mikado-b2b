/**
 * Numéro de facture proposé (relecture du 14/12/2026, défaut 49) : la suite de
 * la séquence réellement utilisée. Parmi les numéros déjà posés qui finissent
 * par des chiffres (« FAC/2026/0441 »), la série la plus fournie l'emporte
 * (à égalité, la plus récente) ; on propose son plus grand numéro plus un, à
 * la même largeur. Une série datée d'une autre année repart à 1 sur l'année
 * en cours. Sans série lisible : « FAC/<année>/0001 ».
 */
export type UsedInvoiceNumber = { number: string; at: string | null };

const SERIES = /^(.*?)(\d+)$/;
const YEAR = /(?<!\d)(20\d{2})(?!\d)/;

export function nextInvoiceNumbers(used: UsedInvoiceNumber[], count: number, year: number): string[] {
  const series = new Map<string, { width: number; max: number; size: number; last: number }>();
  for (const u of used) {
    const m = SERIES.exec(u.number.trim());
    if (!m || !m[1]) continue;
    const [, prefix, digits] = m;
    // Une référence trop longue n'est pas un compteur (« …00000123456 »).
    if (digits.length > 6) continue;
    const s = series.get(prefix) ?? { width: 0, max: 0, size: 0, last: 0 };
    s.width = Math.max(s.width, digits.length);
    s.max = Math.max(s.max, Number(digits));
    s.size += 1;
    s.last = Math.max(s.last, u.at ? Date.parse(u.at) || 0 : 0);
    series.set(prefix, s);
  }
  const best = [...series.entries()].sort((a, b) => b[1].size - a[1].size || b[1].last - a[1].last)[0];
  let prefix = `FAC/${year}/`;
  let width = 4;
  let start = 1;
  if (best) {
    const [p, s] = best;
    const y = YEAR.exec(p);
    width = s.width;
    if (y && Number(y[1]) !== year) prefix = p.replace(YEAR, String(year));
    else {
      prefix = p;
      start = s.max + 1;
    }
  }
  const taken = new Set(used.map((u) => u.number.trim()));
  const out: string[] = [];
  for (let n = start; out.length < Math.max(0, count); n++) {
    const candidate = `${prefix}${String(n).padStart(width, "0")}`;
    if (!taken.has(candidate)) out.push(candidate);
  }
  return out;
}
