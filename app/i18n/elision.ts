/**
 * Élision devant un nom (audit du 15/12/2026) : « d’Atelier Vandenbroucke »,
 * « d’Anne-Sophie », mais « de Wouters ». Français seulement. Le h n’est pas
 * élidé : HAY, Herman Miller ou Hugo s’écrivent avec « de ».
 */
import type { ReactNode } from "react";
import { z } from "zod";

const textSchema = z.string();
const VOWEL = /^[AEIOUÀÂÄÉÈÊËÎÏÔÖÙÛÜŒÆaeiouàâäéèêëîïôöùûüœæ]|^[Yy][^aeiouyAEIOUY]/;

/** Vrai si « de » s’élide devant ce mot. */
export const elides = (word: string) => VOWEL.test(word.trim());

/** « de Atelier » → « d’Atelier », « de Wouters » reste. */
export const deName = (name: string) => (elides(name) ? `d’${name.trim()}` : `de ${name.trim()}`);

/**
 * Modèle français : « de {from} » devient « d’{from} » quand la valeur
 * commence par une voyelle. Les variables non textuelles restent telles quelles.
 */
export function elide(text: string, vars?: Readonly<Record<string, ReactNode>>) {
  if (!vars) return text;
  return text.replace(/\b([Dd])e \{(\w+)\}/g, (all, d: string, k: string) => {
    const v = textSchema.safeParse(vars[k]);
    return v.success && elides(v.data) ? `${d}’{${k}}` : all;
  });
}
