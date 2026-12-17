import type { MutableRefObject } from "react";

export type CatalogueCard = {
  id: string;
  numericId: string;
  title: string;
  variants?: number;
  variantTitle?: string;
  group?: string;
  mode?: CatalogueTarget["mode"];
  section?: string;
};

export type CatalogueTarget = {
  group: string;
  name: string;
  mode: "alternative" | "option" | "room" | "lot";
  section?: string;
  family?: string;
  resolvingFamily?: boolean;
  taken: string[];
  product?: { numericId: string; title: string; variants: number };
  refine?: boolean;
  quiet?: boolean;
};

/** Carte en cours de glisser : lue par les zones de dépôt de l'éditeur.
 * Une simple référence suffit, le geste ne dure que le temps du glisser. */
export const catalogueDrag: MutableRefObject<CatalogueCard | null> = {
  current: null,
};

export const CATALOGUE_ADD = "mikado:catalogue-add";
