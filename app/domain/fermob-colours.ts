import type { FermobColour } from "./brand-data";
import { norm } from "./sample-stock";

/*
 * Nuancier Fermob (fermob.com/fr/color/chart) : couleurs du métal et tissus de
 * coussin, avec la pastille carrée que Fermob publie pour chacune. Tenu par
 * l'importateur (config/outil_pro/fermob_colours.yaml), lu dans le métachamp
 * mikado.pro_fermob_colours (domain/brand-data.ts). Cyril, 13/12/2026 : la
 * vignette montre la couleur ou le tissu lui-même, pas un meuble.
 */

const BASE = "https://www.fermob.com/mediatheque/1_pictos_techniques/COULEURS/";
export const FERMOB_IMAGE = /^https:\/\/www\.fermob\.com\/mediatheque\/1_pictos_techniques\/COULEURS\/[a-z]+\/[A-Za-z0-9-]+\.jpg$/;

const indexes = new WeakMap<readonly FermobColour[], Map<string, string>>();

/**
 * Pastille Fermob d'une couleur ou d'un tissu de coussin, ou "". « Stéréo Gris
 * argile » (finition texturée) prend la pastille de sa couleur.
 */
export function fermobSwatch(colours: readonly FermobColour[], finish: string) {
  let byName = indexes.get(colours);
  if (!byName) {
    byName = new Map(colours.map(([name, path]) => [norm(name), BASE + path]));
    indexes.set(colours, byName);
  }
  const n = norm(finish);
  return byName.get(n) ?? byName.get(n.replace(/^stereo\s+/, "")) ?? "";
}
