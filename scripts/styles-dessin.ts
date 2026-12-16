import type { Plugin } from "postcss";

// Familles de classes propres aux autres pages. Conserver intégralement les
// règles partagées, les pseudo-classes complexes et les sélecteurs inconnus.
const autreEcran = /^(?:\.pro-app(?:\[data-architecte\])?\s+)?(?:[a-z]+)?\.(?:quote|catalogue|product|ref|cp|brand|brands|stock|dash|activity|presentation|lot|orders|cabinet|library|samples|sample|invoice|pq|fiche|auth|signup|parrainage|delivery|requests|showroom|admin|doc|decision)-/;

export const stylesDessin: Plugin = {
  postcssPlugin: "mikado-styles-dessin",
  Once(root, { result }) {
    if (!/[/\\]racine-dessin\.css(?:\?|$)/.test(result.opts.from ?? "")) return;
    root.walkRules((rule) => {
      if (rule.selectors.every((selector) => autreEcran.test(selector))) rule.remove();
    });
  },
};
