import { cents, type QuoteState } from "../domain/quote";
import { demoProducts } from "./catalog.server";
import { gql, shopInfo, type Admin } from "./shopify-api.server";

/**
 * Source tarifaire de confiance (audit, constat 66). Le prix d'une ligne du
 * catalogue n'est jamais repris tel que le navigateur l'envoie : au moment de
 * figer une version, le serveur relit chaque variante et réécrit son prix
 * source (prix public de Shopify, TVA comprise ou non). Une variante
 * introuvable, ou un prix illisible, bloque la publication avec un message ;
 * le brouillon reste enregistrable. Une ligne saisie à la main (sans
 * référence au catalogue) garde son prix : elle n'est pas facturée par
 * Mikado Deco.
 */
export class PriceUnverified extends Error {}

type Trusted = { sourcePrice: number; sourceIncludesTax: boolean; sourceVatRate: number | null };
type AnyLine = {
  name: string;
  sku?: string;
  variantId: string | null;
  sourcePrice: number | null;
  sourceIncludesTax: boolean;
  sourceVatRate: number | null;
  taxable?: boolean;
  parts?: AnyLine[];
};

/** Ligne qui se réclame du catalogue : une variante Shopify, ou en démo un SKU du catalogue fictif. */
const demoSkus = () => new Set(demoProducts.flatMap((p) => p.productVariants.map((v) => v.sku)));
function catalogueKey(l: AnyLine, demo: boolean) {
  if (l.variantId) return l.variantId;
  if (demo && l.sku && demoSkus().has(l.sku)) return `sku:${l.sku}`;
  return null;
}

async function lookup(admin: Admin | null, keys: string[]): Promise<Map<string, Trusted>> {
  const out = new Map<string, Trusted>();
  if (!keys.length) return out;
  if (!admin) {
    for (const p of demoProducts)
      for (const v of p.productVariants) {
        const t = { sourcePrice: v.price, sourceIncludesTax: false, sourceVatRate: null };
        out.set(v.id, t);
        out.set(`sku:${v.sku}`, t);
      }
    return out;
  }
  const { taxesIncluded } = await shopInfo(admin);
  const ids = keys.filter((k) => k.startsWith("gid://shopify/ProductVariant/"));
  for (let i = 0; i < ids.length; i += 100) {
    const r = await gql<{ nodes: ({ id: string; price: string; taxable: boolean } | null)[] }>(
      admin,
      `query TrustedPrices($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id price taxable } } }`,
      { ids: ids.slice(i, i + 100) },
    );
    for (const n of r.nodes) {
      if (!n?.id || !/^\d+(\.\d{1,2})?$/.test(n.price ?? "")) continue;
      out.set(n.id, {
        sourcePrice: cents(n.price),
        sourceIncludesTax: taxesIncluded,
        sourceVatRate: taxesIncluded && n.taxable ? 21 : null,
      });
    }
  }
  return out;
}

/**
 * Réécrit le prix source de chaque ligne du catalogue d'après la source de
 * confiance. Lève PriceUnverified si une variante ne se retrouve pas.
 */
export async function verifyCataloguePrices<S extends QuoteState>(admin: Admin | null, state: S): Promise<S> {
  const demo = !admin;
  const all = (l: AnyLine): AnyLine[] => [l, ...(l.parts ?? []).flatMap(all)];
  const lines = [...state.groups.flatMap((g) => g.items), ...state.extras].flatMap((l) => all(l as AnyLine));
  const keys = [...new Set(lines.map((l) => catalogueKey(l, demo)).filter((k): k is string => !!k))];
  let trusted: Map<string, Trusted>;
  try {
    trusted = await lookup(admin, keys);
  } catch {
    throw new PriceUnverified(
      "Le catalogue ne répond pas : les prix ne peuvent pas être vérifiés. Le brouillon est enregistré ; réessayez dans un instant.",
    );
  }
  const missing = lines.filter((l) => {
    const k = catalogueKey(l, demo);
    return k !== null && !trusted.has(k);
  });
  if (missing.length)
    throw new PriceUnverified(
      `Prix introuvable au catalogue pour ${missing
        .slice(0, 3)
        .map((l) => `« ${l.name} »`)
        .join(", ")}${missing.length > 3 ? "…" : ""}. Retirez la ligne ou demandez à Mikado Deco de vérifier la fiche avant d'envoyer ce devis.`,
    );
  const fix = <L extends AnyLine>(l: L): L => {
    const k = catalogueKey(l, demo);
    const t = k ? trusted.get(k) : undefined;
    return {
      ...l,
      ...(t ?? {}),
      ...(l.parts?.length ? { parts: l.parts.map(fix) } : {}),
    };
  };
  return {
    ...state,
    groups: state.groups.map((g) => ({ ...g, items: g.items.map(fix) })),
    extras: state.extras.map(fix),
  };
}

/** Empreinte des prix source d'un devis, pour comparer deux états. */
export function sourceFingerprint(state: QuoteState) {
  const all = (l: AnyLine): AnyLine[] => [l, ...(l.parts ?? []).flatMap(all)];
  return JSON.stringify(
    [...state.groups.flatMap((g) => g.items), ...state.extras]
      .flatMap((l) => all(l as AnyLine))
      .map((l) => [l.variantId, l.sku ?? "", l.sourcePrice, l.sourceIncludesTax, l.sourceVatRate]),
  );
}

/**
 * Révision figée avant la vérification des prix (pricesVerifiedAt nul) : avant
 * tout engagement, ses prix source doivent encore correspondre au catalogue.
 */
export async function assertFrozenPricesTrusted(admin: Admin | null, state: QuoteState) {
  const verified = await verifyCataloguePrices(admin, state);
  if (sourceFingerprint(verified) !== sourceFingerprint(state))
    throw new PriceUnverified(
      "Les prix de cette version ne correspondent plus au catalogue. Préparez une nouvelle version avant de vous engager.",
    );
}
