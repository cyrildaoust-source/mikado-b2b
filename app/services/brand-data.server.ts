import { memo } from "./memo.server";
import { gql } from "./shopify-api.server";
import { BRAND_DATA_KEYS, EMPTY_BRAND_DATA, parseBrandData, type BrandData } from "../domain/brand-data";

const NAMESPACE = "mikado";
const fields = Object.entries(BRAND_DATA_KEYS)
  .map(([alias, key]) => `${alias}: metafield(namespace: "${NAMESPACE}", key: "${key}") { value }`)
  .join(" ");
const query = `query BrandData { shop { ${fields} } }`;

type Shop = Record<keyof typeof BRAND_DATA_KEYS, { value: string } | null>;

/**
 * Données de marque publiées par l'importateur (domain/brand-data.ts), lues
 * une fois par heure. Démonstration, mode intégré ou Shopify indisponible :
 * vide, et l'erreur n'est pas gardée en cache.
 */
export async function brandData(): Promise<BrandData> {
  try {
    const { isDemo } = await import("./context.server");
    const { isStandalone } = await import("./mode.server");
    if (isDemo() || !isStandalone()) return EMPTY_BRAND_DATA;
    const { standaloneAdmin } = await import("./admin-client.server");
    return await memo("brand-data", 3_600_000, async () => {
      const { shop } = await gql<{ shop: Shop }>(standaloneAdmin(), query);
      return parseBrandData(
        Object.fromEntries(Object.keys(BRAND_DATA_KEYS).map((k) => [k, shop[k as keyof Shop]?.value])),
      );
    });
  } catch (e) {
    console.error("[marques] données de marque illisibles :", e);
    return EMPTY_BRAND_DATA;
  }
}
