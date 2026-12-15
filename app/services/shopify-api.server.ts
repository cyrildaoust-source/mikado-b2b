import type { JsonInputObject } from "../domain/json-tree";
import { z } from "zod";
import { memo } from "./memo.server";
import { operations } from "./operations";
import {
  addressSchema,
  lineSchema,
  amount,
  cents,
  selectedLines,
  mikadoTotals,
  assertPriced,
  grossUnit,
  accessLines,
  type QuoteState,
  type Line,
} from "../domain/quote";
import { KeyedError } from "../lib/keyed-error";
export type Admin = {
  graphql: (
    query: string,
    options?: { variables?: JsonInputObject },
  ) => Promise<Response>;
};
export class ShopifyRejected extends KeyedError {
  constructor(key: string) {
    super(key);
    this.name = "ShopifyRejected";
  }
}
/**
 * Constat 79 : Shopify n'a pas répondu à temps. Pour une lecture, la page
 * montre ce qu'elle a ; pour une écriture, le résultat est incertain et se
 * vérifie avant toute nouvelle tentative (jamais une rejection définitive).
 */
export class ShopifyTimeout extends KeyedError {
  constructor(public readonly write: boolean) {
    super(
      write
        ? "Shopify n'a pas confirmé à temps. Vérifiez le résultat avant de relancer."
        : "Shopify répond lentement. Réessayez dans un instant.",
    );
    this.name = "ShopifyTimeout";
  }
}
/** Délais maximaux, en millisecondes : lecture 8 s, écriture 20 s. */
export function shopifyTimeout(write: boolean) {
  const raw = Number(
    process.env[write ? "SHOPIFY_WRITE_TIMEOUT_MS" : "SHOPIFY_READ_TIMEOUT_MS"],
  );
  return Number.isFinite(raw) && raw > 0 ? raw : write ? 20_000 : 8_000;
}
const isWrite = (query: string) => /^\s*(#[^\n]*\n\s*)*mutation\b/.test(query);
async function bounded<T>(work: Promise<T>, write: boolean): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new ShopifyTimeout(write)),
          shopifyTimeout(write),
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
/** Erreur du client Shopify : seuls ces champs, tous facultatifs, sont lus. */
const clientError = z
  .object({
    response: z
      .object({ code: z.number().optional().catch(undefined), status: z.number().optional().catch(undefined) })
      .optional()
      .catch(undefined),
    body: z
      .object({
        data: z.unknown().optional(),
        errors: z
          .object({
            graphQLErrors: z
              .array(
                z.object({
                  extensions: z.object({ code: z.string().optional().catch(undefined) }).optional().catch(undefined),
                  path: z.unknown().optional(),
                }),
              )
              .optional()
              .catch(undefined),
          })
          .optional()
          .catch(undefined),
      })
      .optional()
      .catch(undefined),
  })
  .catch({});

export function definiteRejection(cause: unknown) {
  if (cause instanceof ShopifyRejected) return true;
  if (cause instanceof Response)
    return [400, 401, 403, 429].includes(cause.status);
  const e = clientError.parse(cause);
  if ([400, 401, 403, 429].includes(e.response?.code || e.response?.status || 0))
    return true;
  const errors = e.body?.errors?.graphQLErrors;
  return (
    !e.body?.data &&
    !!errors &&
    errors.length > 0 &&
    errors.every(
      (x) =>
        !x.path &&
        ["THROTTLED", "ACCESS_DENIED", "GRAPHQL_VALIDATION_FAILED"].includes(
          x.extensions?.code || "",
        ),
    )
  );
}
const throttled = (
  response: Response,
  body: { errors?: { extensions?: { code?: string } }[] },
) =>
  response.status === 429 ||
  !!body?.errors?.some?.((e) => e.extensions?.code === "THROTTLED");

/** Corps d'une réponse GraphQL : seuls les codes d'erreur sont lus ici. */
type GqlBody = { errors?: { extensions?: { code?: string } }[]; data?: unknown };
/** Remise d'une ligne de brouillon de commande Shopify. */
type LineDiscount = {
  appliedDiscount?: { value: number; valueType: "PERCENTAGE"; title: string };
};

export async function gql<T>(
  admin: Admin,
  query: string,
  variables: JsonInputObject = {},
): Promise<T> {
  // Seau de points Shopify vide : il se remplit en une ou deux secondes.
  let response: Response | null = null,
    body: GqlBody = {};
  const write = isWrite(query);
  for (let wait = 0; wait <= 2000; wait += 1000) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      // Constat 79 : chaque appel a un délai maximal, corps compris.
      const r = await bounded(
        admin
          .graphql(query, { variables })
          .then(async (res) => ({ res, json: await res.json() })),
        write,
      );
      response = r.res;
      body = r.json;
    } catch (e) {
      if (e instanceof ShopifyTimeout) throw e;
      if (wait < 2000 && /throttl/i.test(String(e))) continue;
      throw e;
    }
    if (!throttled(response, body)) break;
  }
  if (!response) throw Error("Shopify indisponible");
  if (!response.ok) {
    if ([400, 401, 403, 429].includes(response.status))
      throw new ShopifyRejected(
        "Shopify a refusé la requête. Vérifiez les accès ou réessayez après quelques instants.",
      );
    throw Error("Shopify indisponible");
  }
  if (body.errors?.length) {
    if (
      !body.data &&
      body.errors.every(
        (e: { path?: unknown; extensions?: { code?: string } }) =>
          !e.path &&
          ["THROTTLED", "ACCESS_DENIED", "GRAPHQL_VALIDATION_FAILED"].includes(
            e.extensions?.code || "",
          ),
      )
    )
      throw new ShopifyRejected("Requête refusée par Shopify avant exécution.");
    throw Error("Réponse Shopify incomplète.");
  }
  if (!body.data) throw Error("Réponse Shopify incomplète");
  // SAFETY: la requête GraphQL de l'appelant fixe la forme T des données.
  return body.data as T;
}
export async function shopInfo(admin: Admin | null) {
  if (!admin)
    return {
      name: "Mikado Deco — démonstration",
      currencyCode: "EUR",
      taxesIncluded: false,
    };
  // Nom, devise et TVA incluse : lus une fois toutes les 10 minutes, pas avant chaque recherche.
  return memo(
    "shop",
    600000,
    async () =>
      (
        await gql<{
          shop: { name: string; currencyCode: string; taxesIncluded: boolean };
        }>(admin, operations.shop)
      ).shop,
  );
}
export const demoLines: Line[] = [
  {
    id: "demo-chair",
    name: "Chaise Noma",
    sku: "NOMA-01",
    detail: "Chêne naturel",
    qty: 1,
    price: 10000,
    discount: 0,
    variantId: null,
    image: "",
    taxable: true,
    requiresShipping: true,
  },
  {
    id: "demo-alba",
    name: "Chaise Alba",
    sku: "ALBA-02",
    detail: "Assise tapissée",
    qty: 1,
    price: 12000,
    discount: 0,
    variantId: null,
    image: "",
    taxable: true,
    requiresShipping: true,
  },
  {
    id: "demo-table",
    name: "Table Épure",
    sku: "EPU-80",
    detail: "Ø 80 cm",
    qty: 1,
    price: 32000,
    discount: 0,
    variantId: null,
    image: "",
    taxable: true,
    requiresShipping: true,
  },
].map((l) => lineSchema.parse({ ...l, detail: "", vatRate: 21 }));
const literal = (s: string) => '"' + s.replace(/[\\"]/g, "\\$&") + '"';
export function searchPrefix(s: string) {
  return s
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[\\:()"'*<>!=]/g, "\\$&") + "*")
    .join(" ");
}
export function customerSearch(s: string) {
  const query = searchPrefix(s);
  return s.includes("@") ? `email:${query}` : query;
}
export async function products(
  admin: Admin | null,
  search: string,
  after?: string,
  scope?: string,
) {
  if (!admin)
    return {
      items: demoLines.filter((i) =>
        (i.name + " " + i.sku).toLowerCase().includes(search.toLowerCase()),
      ),
      next: null,
    };
  const info = await shopInfo(admin);
  const result = await gql<{
    productVariants: {
      nodes: {
        id: string;
        displayName: string;
        product: {
          description: string;
          featuredMedia?: {
            preview: { image: { url: string } | null } | null;
          } | null;
        };
        sku: string | null;
        taxable: boolean;
        price: string;
        image: { url: string } | null;
      }[];
      pageInfo: { hasNextPage: boolean; endCursor: string };
    };
  }>(admin, operations.products, {
    // scope : limite de l'outil pro (fiches actives ou brouillons, marques visibles).
    query:
      [scope, search ? `(${searchPrefix(search)})` : ""]
        .filter(Boolean)
        .join(" AND ") || undefined,
    after,
  });
  return {
    items: result.productVariants.nodes.map((v) =>
      catalogLine(v, info.taxesIncluded),
    ),
    next: result.productVariants.pageInfo.hasNextPage
      ? result.productVariants.pageInfo.endCursor
      : null,
  };
}
export async function customers(
  admin: Admin | null,
  search: string,
  after?: string,
) {
  if (!admin)
    return {
      items: [
        {
          id: null,
          name: "Maison Auguste",
          email: "",
          address: addressSchema.parse({
            address1: "Rue des Jardins 12",
            city: "Bruxelles",
            zip: "1000",
            company: "Maison Auguste",
          }),
        },
      ].filter((i) =>
        `${i.name} ${i.email}`.toLowerCase().includes(search.toLowerCase()),
      ),
      next: null,
    };
  const q = search ? customerSearch(search) : undefined;
  const r = await gql<{
    customers: {
      nodes: {
        id: string;
        displayName: string;
        defaultEmailAddress: { emailAddress: string } | null;
        defaultAddress: Record<string, string | null> | null;
      }[];
      pageInfo: { hasNextPage: boolean; endCursor: string };
    };
  }>(admin, operations.customers, { query: q, after });
  return {
    items: r.customers.nodes.map((c) => ({
      id: c.id,
      name: c.displayName,
      email: c.defaultEmailAddress?.emailAddress || "",
      address: addressSchema.parse({
        ...Object.fromEntries(
          Object.entries(c.defaultAddress || {}).filter(([, v]) => v !== null),
        ),
        countryCode: c.defaultAddress?.countryCodeV2 || "BE",
      }),
    })),
    next: r.customers.pageInfo.hasNextPage
      ? r.customers.pageInfo.endCursor
      : null,
  };
}
export function draftInput(
  s: QuoteState,
  ref: string,
  tag: string,
  shopTaxesIncluded = false,
  roundingAdjustment = 0,
) {
  assertPriced(s);
  const lines = selectedLines(s);
  if (!lines.length) throw Error("Ajoutez au moins une ligne retenue.");
  if (!s.shipping.address1 || !s.shipping.city || !s.shipping.zip)
    throw Error("Complétez l’adresse de livraison pour calculer les taxes.");
  const adjustmentLine = roundingAdjustment
    ? lines.find(
        (line) => line.deliveryFee && line.taxable && line.qty === 1,
      ) || lines.find((line) => line.taxable && line.qty === 1)
    : null;
  if (roundingAdjustment && !adjustmentLine)
    throw Error("Aucune ligne ne permet de corriger l’arrondi Shopify.");
  return {
    presentmentCurrencyCode: s.currency,
    purchasingEntity: s.customerId ? { customerId: s.customerId } : undefined,
    email: s.email || undefined,
    shippingAddress: s.phone ? { ...s.shipping, phone: s.phone } : s.shipping,
    billingAddress: s.billingSame ? s.shipping : s.billing,
    note: `${ref}\n${s.project}\nPaiement : ${s.terms}\nLivraison souhaitée : ${s.delivery}\n${accessLines(s.access).length ? `Accès : ${accessLines(s.access).join(" · ")}\n` : ""}TVA client : ${s.customerVat}\n${s.note}`,
    tags: ["mikado-devis", tag],
    acceptAutomaticDiscounts: false,
    allowDiscountCodesInCheckout: false,
    visibleToCustomer: false,
    lineItems: lines.map((l) => {
      // Prix TVAC de la boutique repris tel quel : Shopify retrouve le même
      // total que le devis, sans ajustement d'arrondi.
      const basePrice =
        shopTaxesIncluded && l.taxable
          ? (grossUnit(l) ?? Math.round(l.price * (1 + l.vatRate! / 100)))
          : l.price;
      const price =
        l.id === adjustmentLine?.id
          ? basePrice + roundingAdjustment
          : basePrice;
      if (price < 0)
        throw Error("L’ajustement d’arrondi rend un prix invalide.");
      const discount: LineDiscount = {};
      if (l.discount)
        discount.appliedDiscount = {
          value: l.discount,
          valueType: "PERCENTAGE",
          title: "Remise devis",
        };
      return {
        quantity: l.qty,
        uuid: l.id,
        ...(l.variantId
          ? {
              variantId: l.variantId,
              priceOverride: {
                amount: amount(price),
                currencyCode: s.currency,
              },
            }
          : {
              title: l.name,
              sku: l.sku,
              originalUnitPriceWithCurrency: {
                amount: amount(price),
                currencyCode: s.currency,
              },
              taxable: l.taxable,
              requiresShipping: l.requiresShipping,
            }),
        ...discount,
      };
    }),
  };
}
export type Calculation = {
  total: number;
  tax: number;
  subtotal: number;
  taxesIncluded: boolean;
  currency: string;
  localTotal: number;
  demo: boolean;
  taxLines: { rate: number; amount: number }[];
  difference: number;
  matches: boolean;
  roundingAdjustment?: number;
  checkedAt?: string;
};
const calculationSchema = z.object({
  total: z.number(),
  tax: z.number(),
  subtotal: z.number(),
  taxesIncluded: z.boolean(),
  currency: z.string(),
  localTotal: z.number(),
  demo: z.boolean(),
  taxLines: z.array(z.object({ rate: z.number(), amount: z.number() })),
  difference: z.number(),
  matches: z.boolean(),
  roundingAdjustment: z.number().optional(),
  checkedAt: z.string().optional(),
}) satisfies z.ZodType<Calculation>;

/** Calcul Shopify figé avec une version publiée (colonne `calculation`). */
export const readCalculation = (raw: string): Calculation => calculationSchema.parse(JSON.parse(raw));
export async function calculate(
  admin: Admin | null,
  s: QuoteState,
  input: ReturnType<typeof draftInput>,
): Promise<Calculation> {
  const f = mikadoTotals(s);
  if (!admin)
    return {
      total: f.gross,
      tax: f.tax,
      subtotal: f.net,
      taxesIncluded: false,
      currency: "EUR",
      localTotal: f.net,
      demo: true,
      taxLines: f.taxLines,
      difference: 0,
      matches: true,
    };
  type Bag = { presentmentMoney: { amount: string; currencyCode: string } };
  const { draftOrderCalculate: r } = await gql<{
    draftOrderCalculate: {
      calculatedDraftOrder: {
        totalPriceSet: Bag;
        totalTaxSet: Bag;
        subtotalPriceSet: Bag;
        taxesIncluded: boolean;
        taxLines: { rate: number | null; priceSet: Bag }[];
        lineItems: {
          uuid: string;
          quantity: number;
          discountedTotalSet: Bag;
        }[];
      } | null;
      userErrors: { message: string }[];
    };
  }>(admin, operations.calculate, { input });
  if (r.userErrors.length)
    throw new ShopifyRejected(r.userErrors.map((e) => e.message).join("; "));
  if (!r.calculatedDraftOrder) throw Error("Calcul Shopify incomplet");
  const d = r.calculatedDraftOrder,
    total = cents(d.totalPriceSet.presentmentMoney.amount),
    tax = cents(d.totalTaxSet.presentmentMoney.amount),
    net = total - tax;
  const bins = new Map<number, number>();
  let known = true;
  for (const line of d.taxLines) {
    if (line.rate === null) {
      known = false;
      continue;
    }
    const rate = Math.round(line.rate * 10000) / 100;
    bins.set(
      rate,
      (bins.get(rate) || 0) + cents(line.priceSet.presentmentMoney.amount),
    );
  }
  const taxLines = [...bins]
    .sort(([a], [b]) => a - b)
    .map(([rate, amount]) => ({ rate, amount }));
  const totalQuantity = input.lineItems.reduce(
      (sum, item) => sum + item.quantity,
      0,
    ),
    roundingTolerance = Math.max(1, totalQuantity),
    lineMatch =
      d.lineItems.length === input.lineItems.length &&
      d.lineItems.every((l) => {
        const i = input.lineItems.find((x) => x.uuid === l.uuid);
        if (!i || i.quantity !== l.quantity) return false;
        const price = cents(
          "priceOverride" in i
            ? i.priceOverride.amount
            : i.originalUnitPriceWithCurrency.amount,
        );
        const expected = Math.round(
          (price * i.quantity * (100 - (i.appliedDiscount?.value || 0))) / 100,
        );
        return (
          Math.abs(
            cents(l.discountedTotalSet.presentmentMoney.amount) - expected,
          ) <= i.quantity
        );
      });
  const taxLinesMatch =
    taxLines.length === f.taxLines.length &&
    taxLines.every((line) => {
      const local = f.taxLines.find((item) => item.rate === line.rate);
      return local && Math.abs(line.amount - local.amount) <= roundingTolerance;
    });
  return {
    total,
    tax,
    subtotal: net,
    taxesIncluded: d.taxesIncluded,
    currency: d.totalPriceSet.presentmentMoney.currencyCode,
    localTotal: f.net,
    demo: false,
    taxLines,
    difference: net - f.net,
    matches:
      known &&
      lineMatch &&
      d.totalPriceSet.presentmentMoney.currencyCode === "EUR" &&
      taxLinesMatch &&
      Math.abs(net - f.net) <= roundingTolerance &&
      Math.abs(tax - f.tax) <= roundingTolerance &&
      Math.abs(total - f.gross) <= roundingTolerance,
  };
}
export async function prepareCalculation(
  admin: Admin | null,
  s: QuoteState,
  ref: string,
  tag: string,
) {
  const shop = await shopInfo(admin);
  if (shop.currencyCode !== s.currency)
    throw Error("La devise Shopify a changé.");
  const input = draftInput(s, ref, tag, shop.taxesIncluded),
    calculation = await calculate(admin, s, input),
    fiscal = mikadoTotals(s),
    adjustment = fiscal.gross - calculation.total;
  if (shop.taxesIncluded && adjustment !== 0 && Math.abs(adjustment) <= 100) {
    try {
      const adjustedInput = draftInput(
          s,
          ref,
          tag,
          shop.taxesIncluded,
          adjustment,
        ),
        adjusted = await calculate(admin, s, adjustedInput),
        exact =
          adjusted.total === fiscal.gross &&
          adjusted.tax === fiscal.tax &&
          adjusted.subtotal === fiscal.net;
      if (exact)
        return {
          input: adjustedInput,
          calculation: {
            ...adjusted,
            matches: adjusted.matches && exact,
            roundingAdjustment: adjustment,
          },
        };
    } catch {
      // The unadjusted calculation below remains visible for diagnosis.
    }
  }
  const exact =
    calculation.total === fiscal.gross &&
    calculation.tax === fiscal.tax &&
    calculation.subtotal === fiscal.net;
  return {
    input,
    calculation: {
      ...calculation,
      matches: calculation.matches && exact,
      roundingAdjustment: 0,
    },
  };
}
export async function createDraft(
  admin: Admin,
  input: ReturnType<typeof draftInput>,
) {
  const { draftOrderCreate: r } = await gql<{
    draftOrderCreate: {
      draftOrder: {
        id: string;
        name: string;
        totalPriceSet: {
          presentmentMoney: { amount: string; currencyCode: string };
        };
      } | null;
      userErrors: { message: string }[];
    };
  }>(admin, operations.create, { input });
  if (r.userErrors.length)
    throw new ShopifyRejected(r.userErrors.map((e) => e.message).join("; "));
  if (!r.draftOrder)
    throw Error("Création sans résultat : vérification nécessaire.");
  return r.draftOrder;
}
export async function recoverDraft(admin: Admin, tag: string) {
  const r = await gql<{
    draftOrders: { nodes: { id: string; name: string }[] };
  }>(admin, operations.recover, { query: `tag:${literal(tag)}` });
  return r.draftOrders.nodes;
}

type CatalogVariant = {
  id: string;
  displayName: string;
  sku: string | null;
  taxable: boolean;
  price: string;
  product: {
    description: string;
    productType?: string;
    vendor?: string;
    featuredMedia?: {
      preview: { image: { url: string } | null } | null;
    } | null;
  };
  image: { url: string } | null;
};
function catalogLine(v: CatalogVariant, taxesIncluded: boolean) {
  return lineSchema.parse({
    id: v.id,
    name: v.displayName,
    sku: v.sku || "",
    detail: v.product.description,
    vatRate: 21,
    qty: 1,
    price:
      taxesIncluded && v.taxable
        ? Math.round(cents(v.price) / 1.21)
        : cents(v.price),
    sourcePrice: cents(v.price),
    sourceIncludesTax: taxesIncluded,
    priceConfirmed: true,
    sourceVatRate: taxesIncluded && v.taxable ? 21 : null,
    exactGross: true,
    discount: 0,
    variantId: v.id,
    image: v.image?.url || v.product.featuredMedia?.preview?.image?.url || "",
    taxable: v.taxable,
    requiresShipping: true,
    family: v.product.productType || undefined,
    vendor: v.product.vendor || undefined,
  });
}
export async function productsByIds(admin: Admin | null, ids: string[]) {
  if (!admin) throw Error("Sélecteur Shopify indisponible en démonstration.");
  if (
    !ids.length ||
    ids.length > 100 ||
    ids.some((id) => !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(id))
  )
    throw Error("Sélection invalide.");
  const info = await shopInfo(admin);
  const data = await gql<{ nodes: (CatalogVariant | null)[] }>(
    admin,
    operations.variants,
    { ids },
  );
  if (data.nodes.some((n) => !n))
    throw Error("Un produit sélectionné n’est plus disponible.");
  return {
    items: data.nodes.map((v) => catalogLine(v!, info.taxesIncluded)),
    next: null,
  };
}

export async function verifyCreatedDraft(
  admin: Admin,
  id: string,
  state: QuoteState,
  calculation: Calculation,
) {
  type Bag = { presentmentMoney: { amount: string; currencyCode: string } };
  type Item = {
    uuid: string;
    quantity: number;
    variant: { id: string } | null;
    discountedTotalSet: Bag;
  };
  type Snapshot = {
    id: string;
    name: string;
    totalPriceSet: Bag;
    totalTaxSet: Bag;
    lineItems: {
      nodes: Item[];
      pageInfo: { hasNextPage: boolean; endCursor: string };
    };
  };
  const lines: Item[] = [];
  let after: string | undefined,
    snapshot: Snapshot | null = null;
  for (let page = 0; page < 5; page++) {
    const data = await gql<{ draftOrder: Snapshot | null }>(
      admin,
      operations.inspectDraft,
      { id, after },
    );
    if (!data.draftOrder) throw Error("Commande introuvable après création.");
    snapshot = data.draftOrder;
    lines.push(...snapshot.lineItems.nodes);
    if (!snapshot.lineItems.pageInfo.hasNextPage) break;
    after = snapshot.lineItems.pageInfo.endCursor;
    if (page === 4)
      throw Error(
        "Commande trop volumineuse pour une vérification automatique.",
      );
  }
  const expected = draftInput(
    state,
    "Vérification",
    "verification",
    calculation.taxesIncluded,
    calculation.roundingAdjustment || 0,
  ).lineItems;
  const match =
    snapshot &&
    snapshot.totalPriceSet.presentmentMoney.currencyCode === "EUR" &&
    cents(snapshot.totalPriceSet.presentmentMoney.amount) ===
      calculation.total &&
    cents(snapshot.totalTaxSet.presentmentMoney.amount) === calculation.tax &&
    lines.length === expected.length &&
    new Set(lines.map((l) => l.uuid)).size === lines.length &&
    lines.every((l) => {
      const i = expected.find((i) => i.uuid === l.uuid);
      if (
        !i ||
        i.quantity !== l.quantity ||
        ("variantId" in i ? i.variantId : null) !== (l.variant?.id || null)
      )
        return false;
      const price = cents(
        "priceOverride" in i
          ? i.priceOverride.amount
          : i.originalUnitPriceWithCurrency.amount,
      );
      const expectedTotal = Math.round(
        (price * i.quantity * (100 - (i.appliedDiscount?.value || 0))) / 100,
      );
      return (
        l.discountedTotalSet.presentmentMoney.currencyCode === "EUR" &&
        Math.abs(
          cents(l.discountedTotalSet.presentmentMoney.amount) - expectedTotal,
        ) <= i.quantity
      );
    });
  if (!match)
    throw Error(
      "La commande Shopify existe mais ses montants ou lignes diffèrent. Vérifiez-la avant de poursuivre ; aucune nouvelle commande ne sera créée.",
    );
  return { id: snapshot!.id, name: snapshot!.name };
}
