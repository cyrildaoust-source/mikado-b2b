/**
 * Données de marque tenues par l'importateur (dépôt mikado-importer,
 * tools/outil_pro_references.py) et publiées en métachamps de la boutique,
 * espace `mikado`, type json. L'outil pro les lit par l'API Admin et n'en
 * garde aucune copie (Cyril, 14/12/2026). Une valeur absente ou illisible
 * compte comme vide : l'écran s'ouvre, sans vignette ni estimation.
 */
import { z } from "zod";
import { decodeJson, listOf, objectOf, textOf, type Json, type JsonObject } from "./json-tree";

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

/** Le texte tel quel s'il n'est pas vide une fois les espaces retirés, sinon null. */
function filled(v: Json | undefined): string | null {
  const t = textOf(v);
  return t !== null && t.trim() !== "" ? t : null;
}

/** Charge d'un métachamp : un objet JSON de version 1, sinon null. */
function payload(value: string | null | undefined): JsonObject | null {
  if (!value) return null;
  const o = objectOf(decodeJson(value));
  return o && o.version === 1 ? o : null;
}

/** Lignes d'un tableau JSON ; ce qui n'est pas une ligne est écarté. */
const rows = (v: Json | undefined): Json[][] =>
  (listOf(v) ?? []).flatMap((r) => {
    const row = listOf(r);
    return row ? [row] : [];
  });

const filledSchema = z.string().refine((s) => s.trim() !== "");
const hayRowSchema = z.tuple([z.string().regex(/^[A-Z0-9-]+$/), filledSchema, filledSchema], z.json());
const vitraRowSchema = z.tuple([filledSchema, filledSchema, z.string().regex(/^\d+\/\d+$/)]);
const fermobRowSchema = z.tuple([filledSchema, z.string().regex(/^[a-z]+\/[A-Za-z0-9-]+\.jpg$/)]);

/** Lignes que `schema` accepte, chacune lue par `entry` ; les autres sont écartées seules. */
function validRows<S extends z.ZodType, T>(list: Json[][], schema: S, entry: (row: z.infer<S>) => T): T[] {
  return list.flatMap((r) => {
    const parsed = schema.safeParse(r);
    return parsed.success ? [entry(parsed.data)] : [];
  });
}

/** Valeurs des métachamps → données ; chaque ligne mal formée est écartée seule. */
export function parseBrandData(raw: Raw): BrandData {
  const usualLeadTimes: BrandData["usualLeadTimes"] = {};
  const sourced = new Set<string>();
  for (const [vendor, value] of Object.entries(objectOf(payload(raw.leadTimes)?.brands) ?? {})) {
    const rule = objectOf(value);
    if (!rule) continue;
    const usual = filled(rule.usual);
    if (usual !== null) usualLeadTimes[vendor] = usual.trim();
    if (rule.sourced === true) sourced.add(vendor);
  }

  const haySamples = validRows(rows(payload(raw.hay)?.samples), hayRowSchema, ([code, group, finish, swatch]): HaySample =>
    swatch === 1 ? [code, group, finish, 1] : [code, group, finish],
  );
  const vitraMaterials = validRows(rows(payload(raw.vitra)?.materials), vitraRowSchema, (r): VitraMaterial => r);
  const fermobColours = validRows(rows(payload(raw.fermob)?.colours), fermobRowSchema, (r): FermobColour => r);

  const kv = payload(raw.kvadrat);
  const kvadratPages: BrandData["kvadratPages"] = {};
  for (const [collection, pages] of Object.entries(objectOf(kv?.pages) ?? {})) {
    const list = (listOf(pages) ?? []).flatMap((p) => {
      const slug = filled(p);
      return slug !== null && /^\d+-[a-z0-9-]+$/.test(slug) ? [slug] : [];
    });
    if (list.length) kvadratPages[collection] = list;
  }
  const kvadratProducts = (listOf(kv?.products) ?? []).flatMap((p) => {
    const o = objectOf(p);
    const number = filled(o?.number);
    const name = filled(o?.name);
    return number !== null && /^\d+$/.test(number) && name !== null ? [{ number, name }] : [];
  });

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
