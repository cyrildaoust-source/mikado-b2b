import { ownerWhere, type OwnerScope } from "./context.server";
import db from "../db.server";
import {
  newQuote,
  lineSchema,
  quoteSchema,
  quoteSections,
  fillRoom,
  removeLine,
  repriceExtras,
  upgradeQuote,
  type Line,
  type QuoteState,
} from "../domain/quote";
import type { CatalogProduct } from "./catalog.server";
import { productsByIds, shopInfo, type Admin } from "./shopify-api.server";
import { createQuote, getQuote, saveQuote } from "./quotes.server";

/** Où placer une variante du catalogue dans un devis. */
export type Placement =
  | { kind: "end" }
  | { kind: "section"; id: string }
  | { kind: "newSection"; title: string }
  | { kind: "alternative"; group: string }
  | { kind: "option"; group?: string };

export function parsePlacement(raw: string): Placement {
  const [kind, ...rest] = raw.split(":"),
    value = rest.join(":").slice(0, 150);
  if (kind === "section" && value) return { kind, id: value };
  if (kind === "newSection" && value.trim()) return { kind, title: value.trim() };
  if (kind === "alternative" && value) return { kind, group: value };
  if (kind === "option") return value ? { kind, group: value } : { kind };
  return { kind: "end" };
}

/** Ajoute une variante du catalogue à un devis : dans une pièce, en alternative ou en option. */
export function addLineToState(
  state: QuoteState,
  line: Line,
  qty: number,
  placement: Placement = { kind: "end" },
  itemId: string = crypto.randomUUID(),
) {
  const s = state.schemaVersion === 1 ? upgradeQuote(state) : state;
  const item = { ...line, id: itemId, qty };
  if (placement.kind === "option") {
    // Option d'un produit : sous ce produit, hors total tant qu'elle n'est pas cochée.
    if (placement.group && !s.groups.some((g) => g.id === placement.group))
      throw Error("Ce produit n'est plus dans le devis. Rechargez la page.");
    return repriceExtras(
      quoteSchema.parse({
        ...s,
        extras: [
          ...s.extras,
          {
            ...item,
            selected: false,
            ...(placement.group ? { parent: placement.group } : {}),
          },
        ],
      }),
    );
  }
  if (placement.kind === "alternative") {
    const group = s.groups.find((g) => g.id === placement.group);
    if (!group) throw Error("Ce produit n'est plus dans le devis. Rechargez la page.");
    return repriceExtras(
      quoteSchema.parse({
        ...s,
        groups: s.groups.map((g) =>
          g.id === group.id
            ? {
                ...g,
                items: [
                  ...g.items,
                  { ...item, qty: g.syncQty ? g.items[0].qty : qty },
                ],
              }
            : g,
        ),
      }),
    );
  }
  const sections = quoteSections(s, { empty: true }),
    chosen =
      placement.kind === "section"
        ? sections.find((x) => x.id === placement.id)
        : placement.kind === "end"
          ? sections.at(-1)
          : undefined;
  if (placement.kind === "section" && !chosen)
    throw Error("Cette pièce n'est plus dans le devis. Rechargez la page.");
  const title =
    placement.kind === "newSection" ? placement.title : chosen?.title || "Produits";
  const sectionId =
    chosen && !chosen.id.startsWith("legacy:") ? chosen.id : chosen ? "" : crypto.randomUUID();
  // repriceExtras : la livraison au pourcentage suit les produits ajoutés.
  return repriceExtras(
    quoteSchema.parse({
      ...fillRoom(s, sectionId),
      groups: [
        ...s.groups,
        {
          id: crypto.randomUUID(),
          sectionId,
          section: title,
          selected: item.id,
          syncQty: true,
          items: [item],
        },
      ],
    }),
  );
}

export async function lineFor(
  admin: Admin | null,
  product: CatalogProduct,
  variantId: string,
): Promise<Line> {
  const variant = product.productVariants.find((v) => v.id === variantId);
  if (!variant) throw Error("Cette finition n'appartient pas au produit.");
  if (!admin)
    return lineSchema.parse({
      id: variant.id,
      name: `${product.title} - ${variant.title}`,
      sku: variant.sku,
      detail: "",
      qty: 1,
      price: variant.price,
      // Démo : prix public HTVA du catalogue fictif, comme une ligne Shopify.
      sourcePrice: variant.price,
      sourceIncludesTax: false,
      discount: 0,
      variantId: null,
      image: product.image,
      vatRate: 21,
      family: product.productType || undefined,
      vendor: product.vendor || undefined,
    });
  const [line] = (await productsByIds(admin, [variantId])).items;
  if (!line.taxable)
    throw Error(
      "Cet article est configuré sans taxe dans Shopify. Demandez à Mikado Deco de le corriger.",
    );
  return line;
}

export async function addToQuote(opts: {
  shop: string;
  admin: Admin | null;
  owner: OwnerScope;
  ownerId: number | null;
  product: CatalogProduct;
  variantId: string;
  qty: number;
  quoteId: number | "new";
  placement?: Placement;
}) {
  if (!Number.isInteger(opts.qty) || opts.qty < 1 || opts.qty > 10000)
    throw Error("Quantité invalide.");
  const line = await lineFor(opts.admin, opts.product, opts.variantId),
    lineId = crypto.randomUUID();
  if (opts.quoteId === "new") {
    const shop = await shopInfo(opts.admin);
    const state = addLineToState(
      { ...newQuote(shop.taxesIncluded), project: opts.product.title },
      line,
      opts.qty,
      { kind: "end" },
      lineId,
    );
    return { id: (await createQuote(opts.shop, state, opts.ownerId)).id, lineId };
  }
  const q = await ownQuote(opts.shop, opts.owner, opts.quoteId);
  const state = addLineToState(
    quoteSchema.parse(JSON.parse(q.state)),
    line,
    opts.qty,
    opts.placement,
    lineId,
  );
  await saveQuote(opts.shop, q.id, q.version, state);
  return { id: q.id, lineId };
}

async function ownQuote(shop: string, owner: OwnerScope, id: number) {
  const where =
    ({ id, shop, ...ownerWhere(owner) });
  if (!(await db.quote.findFirst({ where, select: { id: true } })))
    throw Error("Devis introuvable.");
  return getQuote(shop, id);
}

/** « Annuler » après un ajout : retire la ligne que l'ajout vient de créer. */
export async function undoAdd(opts: {
  shop: string;
  owner: OwnerScope;
  quoteId: number;
  lineId: string;
}) {
  const q = await ownQuote(opts.shop, opts.owner, opts.quoteId);
  const state = quoteSchema.parse(JSON.parse(q.state));
  if (!state.groups.some((g) => g.items.some((i) => i.id === opts.lineId)) &&
      !state.extras.some((e) => e.id === opts.lineId))
    return q.id;
  await saveQuote(opts.shop, q.id, q.version, repriceExtras(removeLine(state, opts.lineId)));
  return q.id;
}

/** Devis modifiables proposés dans le bouton « Ajouter au devis ». */
export async function openQuotes(shop: string, owner: OwnerScope) {
  return db.quote.findMany({
    where: {
      shop,
      status: "draft",
      ...ownerWhere(owner),
      OR: [
        { conversion: null },
        { conversion: { status: { in: ["preview", "rejected"] } } },
      ],
    },
    orderBy: { updatedAt: "desc" },
    take: 30,
    select: { id: true, title: true, customer: true, number: true },
  });
}
