// Recherche et regroupement du catalogue pro, sans appel à Shopify.
//
// Une architecte se souvient rarement du nom exact d'un produit : elle tape le
// designer (« noguchi »), le type (« table basse »), un mot anglais (« coffee
// table ») ou une faute (« nogushi »). Et une marque comme Vitra encode une fiche
// par tissu : 9 fiches « Fauteuil Bascule Highback <tissu> » repoussent les
// tables à plusieurs écrans. Ce module trouve malgré les fautes et range les
// versions d'un même modèle sous une seule carte. Rien ne change dans Shopify.

/** Minuscules, sans accents ni ponctuation : « Œuvre — Prouvé » → « oeuvre prouve ». */
export function fold(s: string) {
  return s
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’'`]/g, " ")
    .replace(/[^a-z0-9ø]+/g, " ")
    .trim();
}

/** Singulier approximatif : « tables » → « table », « bureaux » → « bureau ». */
export function stem(w: string) {
  if (w.length > 4 && w.endsWith("aux")) return w.slice(0, -1);
  if (w.length > 3 && /[sx]$/.test(w) && !w.endsWith("ss"))
    return w.slice(0, -1);
  return w;
}

export function words(s: string) {
  return fold(s).split(" ").filter(Boolean).map(stem);
}

/** Distance d'édition (insertion, suppression, substitution, interversion), arrêtée au-delà de `max`. */
export function distance(a: string, b: string, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, prev2[j - 2] + 1);
      row.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    prev2.splice(0, prev2.length, ...prev);
    prev = row;
  }
  return prev[b.length];
}

/** Fautes tolérées selon la longueur du mot tapé : aucune sous 4 lettres. */
const tolerance = (w: string) => (w.length < 4 ? 0 : w.length < 7 ? 1 : 2);

/** Mots courants des architectes, en anglais ou en raccourci, et le mot du catalogue. */
const SYNONYMS: Record<string, string[]> = {
  coffee: ["basse"],
  dining: ["manger", "repa"],
  side: ["appoint", "gueridon"],
  chair: ["chaise", "fauteuil"],
  armchair: ["fauteuil"],
  lounge: ["fauteuil"],
  sofa: ["canape"],
  couch: ["canape"],
  lamp: ["lampe", "luminaire", "lampadaire"],
  light: ["luminaire", "lampe", "suspension", "applique"],
  luminaire: ["lampe", "lampadaire", "suspension", "applique"],
  lampe: ["luminaire", "lampadaire"],
  stool: ["tabouret"],
  desk: ["bureau"],
  shelf: ["etagere", "bibliotheque"],
  rug: ["tapi"],
  rocking: ["bascule"],
  ottoman: ["pouf", "repose"],
  pouf: ["ottoman", "repose"],
  table: ["gueridon"],
  gueridon: ["table"],
  siege: ["chaise", "fauteuil", "tabouret", "banc"],
  assise: ["chaise", "fauteuil", "tabouret", "banc", "canape"],
};

export type SearchDoc = {
  title: string;
  vendor: string;
  productType: string;
  designer?: string;
  tags?: string[];
};

/** Mots d'une fiche, avec leur poids : le titre et le designer comptent plus que les étiquettes. */
export function docWords(d: SearchDoc) {
  const out = new Map<string, number>();
  const add = (s: string, weight: number) =>
    words(s).forEach((w) => out.set(w, Math.max(out.get(w) || 0, weight)));
  add(d.title, 3);
  add(d.designer || "", 3);
  add(d.productType, 2);
  add(d.vendor, 2);
  (d.tags || []).forEach((t) => add(t.replace(/-/g, " "), 1));
  return out;
}

/** Note d'un mot tapé contre les mots d'une fiche : 0 s'il n'y est pas. */
function wordScore(q: string, doc: Map<string, number>) {
  let best = 0;
  const alternatives = [q, ...(SYNONYMS[q] || [])];
  for (const [w, weight] of doc) {
    for (const a of alternatives) {
      const synonym = a !== q ? 0.8 : 1;
      let s = 0;
      if (w === a) s = 3;
      else if (a.length >= 2 && w.startsWith(a)) s = 2.4;
      else if (
        weight > 1 &&
        a.length >= 4 &&
        distance(a, w.slice(0, a.length + 1), tolerance(a)) <= tolerance(a)
      )
        s = distance(a, w, tolerance(a)) <= tolerance(a) ? 1.6 : 1.2;
      s *= weight * synonym;
      if (s > best) best = s;
    }
  }
  return best;
}

/** Note d'une fiche pour une recherche : 0 si un mot tapé n'y est pas, même avec une faute. */
export function score(query: string, doc: Map<string, number>) {
  const qs = words(query);
  if (!qs.length) return 1;
  let total = 0;
  for (const q of qs) {
    const s = wordScore(q, doc);
    if (!s) return 0;
    total += s;
  }
  return total;
}

/** Fiches qui répondent à la recherche, les plus proches d'abord, sinon l'ordre reçu. */
export function search<T extends SearchDoc>(items: T[], query: string): T[] {
  if (!words(query).length) return items;
  return items
    .map((item, i) => ({ item, i, s: score(query, docWords(item)) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.item);
}

// ——— Versions d'un même modèle ———

const keepsDigits = (span: string) => /^\p{L}+ \d$/u.test(span); // « Iroko 2 », « Cosy 2 »

/**
 * Matières qui reviennent en fin de titre d'au moins `min` modèles d'une marque :
 * chez Vitra, Cento, Credo, Dumet, Hola, Cuir Premium F… Un nom de modèle n'y
 * entre pas : il termine le titre d'un seul modèle à la fois.
 */
export function versionWords(titles: string[], min = 4) {
  const ends = new Map<string, Set<string>>();
  for (const t of titles) {
    const w = t.split(/\s+/);
    for (let k = 1; k <= 3 && k < w.length - 1; k++) {
      const span = w.slice(-k).join(" ");
      if (/\d/.test(span) && !keepsDigits(span)) continue;
      if (!ends.has(span)) ends.set(span, new Set());
      ends.get(span)!.add(w.slice(0, -k).join(" "));
    }
  }
  // « RE », « F » seuls ne sont pas des matières : « Laser RE », « Cuir Premium F » oui.
  const found = [...ends]
    .filter(([s, p]) => p.size >= min && s.length > 2)
    .map(([s]) => s);
  // « Highback Cento » n'est pas une matière quand « Cento » en est une ; « Cuir Premium F » oui.
  return new Set(
    found.filter(
      (s) =>
        s.startsWith("Cuir ") ||
        !found.some(
          (o) => o !== s && s.endsWith(" " + o) && !s.startsWith("Cuir "),
        ),
    ),
  );
}

export type Version = { model: string; version: string };

/**
 * Modèle et version de chaque titre : « Fauteuil Bascule Highback Credo & Ottoman »
 * → modèle « Fauteuil Bascule Highback & Ottoman », version « Credo ». Un titre
 * sans matière partagée avec un autre du même modèle reste seul.
 */
export function versionsOf(titles: string[], min = 4): Map<string, Version> {
  const vocab = versionWords(titles, min);
  const spans = (t: string) => {
    const w = t.split(/\s+/);
    const out: { key: string; span: string }[] = [];
    for (let i = 1; i < w.length; i++)
      for (let k = 1; k <= 3 && i + k <= w.length; k++) {
        const span = w.slice(i, i + k).join(" ");
        if (vocab.has(span))
          out.push({
            key: [...w.slice(0, i), "·", ...w.slice(i + k)].join(" "),
            span,
          });
      }
    return out;
  };
  const groups = new Map<string, Set<string>>();
  for (const t of new Set(titles))
    for (const { key, span } of spans(t)) {
      if (!groups.has(key)) groups.set(key, new Set());
      groups.get(key)!.add(span);
    }
  const out = new Map<string, Version>();
  for (const t of titles) {
    let best: { key: string; span: string } | null = null;
    for (const c of spans(t)) {
      const n = groups.get(c.key)!.size;
      if (n < 2) continue;
      const b = best ? groups.get(best.key)!.size : 0;
      if (!best || n > b || (n === b && c.span.length > best.span.length))
        best = c;
    }
    out.set(
      t,
      best
        ? {
            model: best.key.replace(/\s*·\s*/g, " ").trim(),
            version: best.span,
          }
        : { model: t, version: "" },
    );
  }
  return out;
}

export type Grouped<T> = {
  /** Fiche montrée sur la carte : la première du modèle dans l'ordre reçu. */
  lead: T;
  model: string;
  /** Toutes les fiches du modèle, la première comprise. */
  members: T[];
  versions: string[];
};

/** Une carte par modèle d'une même marque, dans l'ordre de la première fiche de chacun. */
export function groupVersions<T extends { title: string; vendor: string }>(
  items: T[],
  allTitlesByVendor: Map<string, string[]>,
): Grouped<T>[] {
  const maps = new Map<string, Map<string, Version>>();
  const versionOf = (p: T) => {
    if (!maps.has(p.vendor))
      maps.set(
        p.vendor,
        versionsOf(
          allTitlesByVendor.get(p.vendor) ||
            items.filter((i) => i.vendor === p.vendor).map((i) => i.title),
        ),
      );
    return maps.get(p.vendor)!.get(p.title) || { model: p.title, version: "" };
  };
  const out: Grouped<T>[] = [];
  const byKey = new Map<string, Grouped<T>>();
  for (const p of items) {
    const v = versionOf(p);
    const key = `${p.vendor}\u0000${v.model}`;
    const g = byKey.get(key);
    if (g && v.version) {
      g.members.push(p);
      g.versions.push(v.version);
    } else if (!g) {
      const fresh = {
        lead: p,
        model: v.version ? v.model : p.title,
        members: [p],
        versions: v.version ? [v.version] : [],
      };
      byKey.set(key, fresh);
      out.push(fresh);
    } else {
      out.push({ lead: p, model: p.title, members: [p], versions: [] });
    }
  }
  return out;
}

// ——— « Vouliez-vous dire » ———

/** Mot connu le plus proche de chaque mot tapé, quand la recherche ne trouve rien. */
export function didYouMean(query: string, known: string[]): string | null {
  const dict = new Map<string, string>();
  for (const k of known)
    for (const w of k.split(/[\s&,/-]+/)) {
      const f = fold(w);
      if (f.length >= 3 && !dict.has(f)) dict.set(f, w);
    }
  let changed = false;
  const fixed = fold(query)
    .split(" ")
    .filter(Boolean)
    .map((q) => {
      if (dict.has(q) || dict.has(stem(q))) return q;
      let best: string | null = null,
        bestD = 99;
      for (const [f] of dict) {
        const d = distance(q, f, 2);
        if (d < bestD && d <= Math.max(1, tolerance(q))) {
          best = f;
          bestD = d;
        }
      }
      if (best) {
        changed = true;
        return best;
      }
      return q;
    });
  return changed ? fixed.join(" ") : null;
}

/** Choix proposés sous la barre de recherche : designers, types et modèles qui répondent au début tapé. */
export function suggestions(
  query: string,
  pools: {
    kind: "designer" | "famille" | "marque" | "modèle";
    values: { label: string; count: number }[];
  }[],
  limit = 8,
) {
  const qs = words(query);
  if (!qs.length) return [];
  const out: { kind: string; label: string; count: number; s: number }[] = [];
  for (const pool of pools)
    for (const v of pool.values) {
      const s = score(
        query,
        docWords({ title: v.label, vendor: "", productType: "" }),
      );
      if (s > 0)
        out.push({ kind: pool.kind, label: v.label, count: v.count, s });
    }
  return out
    .sort((a, b) => b.s - a.s || b.count - a.count)
    .slice(0, limit)
    .map(({ s: _s, ...rest }) => rest);
}
