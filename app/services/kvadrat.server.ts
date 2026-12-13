import { memo } from "./memo.server";
import { kvadratPage, parseKvadratPage } from "../domain/kvadrat-colours";

/**
 * Vignettes d'une collection Kvadrat, lues sur sa page kvadrat.dk et gardées
 * un jour : une requête par collection et par jour au plus. Rien n'est écrit.
 */
export function kvadratSwatches(collection: string): Promise<Map<string, string>> {
  const page = kvadratPage(collection);
  if (!page) return Promise.resolve(new Map());
  return memo(`kvadrat:${page}`, 86_400_000, async () => {
    const res = await fetch(page, {
      headers: { "User-Agent": "MikadoPro/1.0 (vignettes d'échantillons)", Accept: "text/html" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`kvadrat.dk ${res.status}`);
    return parseKvadratPage(await res.text());
  });
}
