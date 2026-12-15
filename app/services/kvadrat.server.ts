import { memo } from "./memo.server";
import { brandData } from "./brand-data.server";
import { kvadratPages, parseKvadratPage } from "../domain/kvadrat-colours";

/**
 * Vignettes d'une collection Kvadrat, lues sur sa page kvadrat.dk et gardées
 * un jour : une requête par collection et par jour au plus. Rien n'est écrit.
 */
export async function kvadratSwatches(collection: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const page of kvadratPages((await brandData()).kvadratPages, collection)) {
    const found = await pageSwatches(page).catch(() => new Map<string, string>());
    for (const [code, url] of found) if (!out.has(code)) out.set(code, url);
  }
  return out;
}

function pageSwatches(page: string): Promise<Map<string, string>> {
  return memo(`kvadrat:${page}`, 86_400_000, async () => {
    const res = await fetch(page, {
      headers: { "User-Agent": "MikadoPro/1.0 (vignettes d'échantillons)", Accept: "text/html" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`kvadrat.dk ${res.status}`);
    return parseKvadratPage(await res.text());
  });
}
