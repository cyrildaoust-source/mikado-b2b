import { norm } from "./sample-stock";

/*
 * Vignettes Kvadrat (13/12/2026). Chaque collection a sa page sur kvadrat.dk ;
 * la page porte, pour chaque couleur, l'image « Colour setting image » de
 * l'échantillon, servie par le redimensionneur d'images de Kvadrat. Cyril,
 * 13/12/2026 : la vignette montre le tissu lui-même, pas un meuble.
 */

const SITE = "https://www.kvadrat.dk/en/products/upholstery/";

/**
 * Collection telle que nos fiches la nomment → pages kvadrat.dk, dernière
 * édition d'abord. Une couleur se cherche page après page.
 */
export const KVADRAT_PAGES: ReadonlyMap<string, string | string[]> = new Map(Object.entries({
  atlas: "1310-atlas",
  canvas: "1221-canvas-2",
  cifrado: "600765-cifrado",
  clay: "600662-clay",
  coda: "1005-coda-2",
  divina: ["1200-divina-3", "1078-divina", "1219-divina-md"],
  harald: "8555-harald-3",
  savanna: "8567-savanna",
  ecriture: "600751-ecriture",
  fiord: "1279-fiord-2",
  fuse: "1261-fuse",
  gentle: "13018-gentle-2",
  haku: "8086-haku",
  hallingdal: "1000-hallingdal-65",
  moss: "600664-moss",
  mylla: "13033-mylla",
  "re-wool": "7833-re-wool-2",
  remix: "2968-remix-3",
  sisu: "8088-sisu",
  steelcut: "2223-steelcut-3",
  "steelcut trio": "2965-steelcut-trio-3",
  tonus: "1110-tonus-4",
  vidar: "8484-vidar-4",
}));

export const KVADRAT_IMAGE =
  /^https:\/\/kvadrat-imageresizer\.azureedge\.net\/iri\/[A-F0-9-]{20,40}\?width=240&height=240&mode=crop&scale=both&format=webp$/;

/** Pages kvadrat.dk d'une collection ; vide si elle n'est pas relevée. */
export function kvadratPages(collection: string): string[] {
  const slugs = KVADRAT_PAGES.get(norm(collection)) ?? [];
  return (Array.isArray(slugs) ? slugs : [slugs]).map((s) => SITE + s);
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
