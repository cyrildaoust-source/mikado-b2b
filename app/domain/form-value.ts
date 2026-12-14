/*
 * Valeurs reçues d'un formulaire ou d'une charge JSON : relues par zod, jamais
 * supposées. Un fichier, un nombre ou un champ absent ne passe pas pour du texte.
 */
import { z } from "zod";
import type { Json, JsonInput } from "./json-tree";

export type FormValue = FormDataEntryValue | null | undefined;

const textSchema = z.string();

/** La chaîne reçue telle quelle, ou null pour tout ce qui n'est pas du texte. */
export function rawText(v: FormValue | JsonInput): string | null {
  const parsed = textSchema.safeParse(v);
  return parsed.success ? parsed.data : null;
}

/** Texte d'une ligne : espaces réduits, bornes retirées, coupé à max ; "" sinon. */
export function lineText(v: FormValue | JsonInput, max: number): string {
  return (rawText(v) ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Champs d'un formulaire reçu, ou relus de la charge JSON qui l'a gardé. */
export type FormFields = Readonly<Record<string, FormValue | Json>>;

/** Ce qu'une route reçoit avant son schéma : champ de formulaire, champs, ou JSON. */
export type Received = FormValue | JsonInput | FormFields;
