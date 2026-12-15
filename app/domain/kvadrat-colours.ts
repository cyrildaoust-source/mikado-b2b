import { norm } from "./sample-stock";

/*
 * Vignettes Kvadrat (13/12/2026). Chaque collection a sa page sur kvadrat.dk,
 * relevée par l'importateur (config/outil_pro/kvadrat.yaml, métachamp
 * mikado.pro_kvadrat, domain/brand-data.ts) ;
 * la page porte, pour chaque couleur, l'image « Colour setting image » de
 * l'échantillon, servie par le redimensionneur d'images de Kvadrat. Cyril,
 * 13/12/2026 : la vignette montre le tissu lui-même, pas un meuble.
 */

const SITE = "https://www.kvadrat.dk/en/products/upholstery/";

export const KVADRAT_IMAGE =
  /^https:\/\/kvadrat-imageresizer\.azureedge\.net\/iri\/[A-F0-9-]{20,40}\?width=240&height=240&mode=crop&scale=both&format=webp$/;

/**
 * Pages kvadrat.dk d'une collection telle que nos fiches la nomment, dernière
 * édition d'abord ; vide si elle n'est pas relevée.
 */
export function kvadratPages(pages: Record<string, readonly string[]>, collection: string): string[] {
  return (pages[norm(collection)] ?? []).map((s) => SITE + s);
}

/**
 * Images des couleurs d'une page de collection : code à quatre chiffres →
 * vignette 240 × 240. La page porte ses données en JSON échappé
 * (« &quot; ») ; le nom de l'image finit par « 1000;;;0126; ».
 */
export function parseKvadratPage(html: string): Map<string, string> {
  const text = html.replace(/&quot;/g, '"');
  const re =
    /"name":"Colour setting image - [^"]*? - \d+[^\d"]+(\d{2,4})[^"]*","url":"(https:\/\/kvadrat-imageresizer\.azureedge\.net\/iri\/[A-F0-9-]{20,40})"/g;
  const out = new Map<string, string>();
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const code = m[1].padStart(4, "0");
    if (!out.has(code)) out.set(code, `${m[2]}?width=240&height=240&mode=crop&scale=both&format=webp`);
  }
  return out;
}
