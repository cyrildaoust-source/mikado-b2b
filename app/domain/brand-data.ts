/**
 * Données de marque tenues par l'importateur (dépôt mikado-importer,
 * tools/outil_pro_references.py) et publiées en métachamps de la boutique,
 * espace `mikado`, type json. L'outil pro les lit par l'API Admin et n'en
 * garde aucune copie (Cyril, 14/12/2026). Une valeur absente ou illisible
 * compte comme vide : l'écran s'ouvre, sans vignette ni estimation.
 */

export const BRAND_DATA_KEYS = {
  leadTimes: "pro_lead_times",
  hay: "pro_hay_samples",
  vitra: "pro_vitra_materials",
  fermob: "pro_fermob_colours",
  kvadrat: "pro_kvadrat",
} as const;

/** [code HAY, matière, couleur, 1 quand la pastille existe]. */
export type HaySample = readonly [code: string, group: string, finish: string, swatch?: 1];
/** [matière, coloris tel que Vitra l'écrit, photo « asset/fichier »]. */
export type VitraMaterial = readonly [material: string, colour: string, image: string];
/** [nom Fermob, pastille sous mediatheque/1_pictos_techniques/COULEURS/]. */
export type FermobColour = readonly [name: string, image: string];

export type BrandData = {
  /** Délai habituel de chaque marque, en estimation. */
  usualLeadTimes: Record<string, string>;
  /** Marques dont `custom.lead_time` vient d'un document de la marque. */
  sourcedLeadTimes: ReadonlySet<string>;
  haySamples: readonly HaySample[];
  vitraMaterials: readonly VitraMaterial[];
  fermobColours: readonly FermobColour[];
  /** Collection Kvadrat normalisée → pages kvadrat.dk, dernière édition d'abord. */
  kvadratPages: Record<string, string[]>;
  /** Tissus Kvadrat que la bibliothèque peut importer. */
  kvadratProducts: { number: string; name: string }[];
};

export const EMPTY_BRAND_DATA: BrandData = {
  usualLeadTimes: {},
  sourcedLeadTimes: new Set(),
  haySamples: [],
  vitraMaterials: [],
  fermobColours: [],
  kvadratPages: {},
  kvadratProducts: [],
};

type Raw = Partial<Record<keyof typeof BRAND_DATA_KEYS, string | null | undefined>>;

const str = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

function json(value: string | null | undefined): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value);
    return v && typeof v === "object" && !Array.isArray(v) && v.version === 1 ? v : null;
  } catch {
    return null;
  }
}

const rows = (v: unknown): unknown[][] =>
  Array.isArray(v) ? v.filter((r): r is unknown[] => Array.isArray(r)) : [];

/** Valeurs des métachamps → données ; chaque ligne mal formée est écartée seule. */
export function parseBrandData(raw: Raw): BrandData {
  const lead = json(raw.leadTimes);
  const usualLeadTimes: Record<string, string> = {};
  const sourced = new Set<string>();
  const brands = lead?.brands;
  if (brands && typeof brands === "object")
    for (const [vendor, rule] of Object.entries(brands as Record<string, { usual?: unknown; sourced?: unknown }>)) {
      if (!rule || typeof rule !== "object") continue;
      if (str(rule.usual)) usualLeadTimes[vendor] = rule.usual.trim();
      if (rule.sourced === true) sourced.add(vendor);
    }

  const haySamples = rows(json(raw.hay)?.samples)
    .filter((r) => r.length >= 3 && r.slice(0, 3).every(str) && /^[A-Z0-9-]+$/.test(r[0] as string))
    .map((r) => (r[3] === 1 ? [r[0], r[1], r[2], 1] : [r[0], r[1], r[2]]) as unknown as HaySample);

  const vitraMaterials = rows(json(raw.vitra)?.materials)
    .filter((r) => r.length === 3 && r.every(str) && /^\d+\/\d+$/.test(r[2] as string))
    .map((r) => r as unknown as VitraMaterial);

  const fermobColours = rows(json(raw.fermob)?.colours)
    .filter((r) => r.length === 2 && r.every(str) && /^[a-z]+\/[A-Za-z0-9-]+\.jpg$/.test(r[1] as string))
    .map((r) => r as unknown as FermobColour);

  const kv = json(raw.kvadrat);
  const kvadratPages: Record<string, string[]> = {};
  if (kv?.pages && typeof kv.pages === "object")
    for (const [collection, pages] of Object.entries(kv.pages as Record<string, unknown>)) {
      const list = Array.isArray(pages) ? pages.filter((p): p is string => str(p) && /^\d+-[a-z0-9-]+$/.test(p)) : [];
      if (list.length) kvadratPages[collection] = list;
    }
  const kvadratProducts = (Array.isArray(kv?.products) ? kv.products : [])
    .filter((p: unknown): p is { number: string; name: string } => {
      const o = p as { number?: unknown; name?: unknown } | null;
      return !!o && str(o.number) && /^\d+$/.test(o.number) && str(o.name);
    })
    .map((p: { number: string; name: string }) => ({ number: p.number, name: p.name }));

  return {
    usualLeadTimes,
    sourcedLeadTimes: sourced,
    haySamples,
    vitraMaterials,
    fermobColours,
    kvadratPages,
    kvadratProducts,
  };
}
