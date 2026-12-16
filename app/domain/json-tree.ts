/*
 * Données JSON lues chez un tiers (fiches de marque, charges Nuxt, API) :
 * décodées une fois par le schéma JSON de zod, puis parcourues par type.
 */
import { z } from "zod";

const jsonSchema = /* @__PURE__ */ z.json();
const textSchema = z.string();
const numberSchema = z.number();

export type Json = z.infer<typeof jsonSchema>;
export type JsonObject = { [key: string]: Json };

/** Valeur JSON, ou null si elle n'en est pas une (fonction, undefined, cycle…). */
export function decodeJson(raw: string): Json | null {
  try {
    const parsed = jsonSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Valeur déjà en mémoire relue comme JSON, ou null si elle n'en est pas une. */
export function jsonOf(v: JsonInput | FormDataEntryValue): Json | null {
  const parsed = jsonSchema.safeParse(v);
  return parsed.success ? parsed.data : null;
}

export function textOf(v: Json | undefined): string | null {
  const parsed = textSchema.safeParse(v);
  return parsed.success ? parsed.data : null;
}

export function numberOf(v: Json | undefined): number | null {
  const parsed = numberSchema.safeParse(v);
  return parsed.success ? parsed.data : null;
}

export function listOf(v: Json | undefined): Json[] | null {
  return Array.isArray(v) ? v : null;
}

export function objectOf(v: Json | undefined): JsonObject | null {
  if (v === null || v === undefined || Array.isArray(v) || !(v instanceof Object)) return null;
  return v;
}

/** Enfants directs d'un nœud : éléments d'un tableau ou valeurs d'un objet. */
export function childrenOf(v: Json | undefined): Json[] {
  const list = listOf(v);
  if (list) return list;
  const object = objectOf(v);
  return object ? Object.values(object) : [];
}

/**
 * Valeur à envoyer en JSON (variables GraphQL, corps de requête) : un champ
 * undefined y est permis, JSON.stringify l'omet.
 */
export type JsonInput =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly JsonInput[]
  | { readonly [key: string]: JsonInput };
export type JsonInputObject = { readonly [key: string]: JsonInput };
