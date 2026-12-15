/**
 * Échantillons HAY (13/12/2026) : la feuille de commande d'échantillons de
 * HAY, tenue par l'importateur (config/outil_pro/hay_samples.yaml) et publiée
 * dans le métachamp mikado.pro_hay_samples (domain/brand-data.ts). Les
 * vignettes sont les pastilles de la Sample Box Overview de HAY, découpées
 * une à une dans public/echantillons/hay/<code>.jpg.
 */
import type { HaySample } from "./brand-data";
import type { Proposal, StockKind } from "./sample-stock";

export const HAY = "HAY";

const KIND: ReadonlyMap<string, StockKind> = new Map(Object.entries({
  "Cartes de tissu": "carte",
  "Tissus sur cintre": "carte",
  "Échantillons de tapis": "morceau",
}));

/** Liste à cocher HAY : la matière en modèle et en groupe, la couleur HAY en finition. */
export function hayProposals(samples: readonly HaySample[]): Proposal[] {
  return samples.map(([, group, finish]) => ({ model: group, finish, group, kind: KIND.get(group) ?? "finition" }));
}

const swatches = new WeakMap<readonly HaySample[], Map<string, string>>();

/** Pastille de couleur HAY d'un échantillon, ou "" sans pastille dans la Sample Box. */
export function haySwatch(samples: readonly HaySample[], model: string, finish: string) {
  let byName = swatches.get(samples);
  if (!byName) {
    byName = new Map(
      samples.flatMap(([code, group, f, swatch]) => (swatch ? [[`${group}|${f}`.toLowerCase(), code]] : [])),
    );
    swatches.set(samples, byName);
  }
  const code = byName.get(`${model}|${finish}`.toLowerCase());
  return code ? `/echantillons/hay/${code}.jpg` : "";
}
