import { createHash } from "node:crypto";
import { z } from "zod";
import db from "../db.server";
import { documentImage } from "../domain/document-image";
import { getCatalogProduct, listCatalog } from "./catalog.server";
import { context, ownerScope, ownerWhere, requireCanCreateQuotes } from "./context.server";
import { readForm } from "./form.server";
import { memo } from "./memo.server";
import { gql } from "./shopify-api.server";

export async function inspirationAccess(request: Request) {
  const c = await context(request);
  requireCanCreateQuotes(c);
  if (!c.user?.id || c.user.role !== "architect") throw new Response(null, { status: 403 });

  const account = { shop: c.shop, userId: c.user.id };
  const permitted = { shop: c.shop, ...ownerWhere(ownerScope(c)), status: { notIn: ["archived", "deleted"] } };
  const own = { ...account, OR: [{ quoteId: null }, { quote: { is: permitted } }] };

  return { admin: c.admin, account, permitted, own };
}

type Access = Awaited<ReturnType<typeof inspirationAccess>>;
type Media = { image?: { url: string; altText?: string | null } | null };
type Photo = { image: string; alt: string; imageKey: string };

function photo(src: string, alt: string): Photo {
  const image = documentImage(src);
  return { image, alt, imageKey: createHash("sha256").update(image).digest("hex") };
}

// Les scènes viennent des médias des références visibles, sans données commerciales.
async function mediaFor({ admin, account }: Access, products: string[]) {
  const result = new Map<string, Media[]>();
  if (!admin) return result;

  for (let i = 0; i < products.length; i += 32) {
    const ids = products.slice(i, i + 32).map((id) => `gid://shopify/Product/${id}`);
    const data = await memo(`scenes:${account.shop}:${ids.join(",")}`, 60_000, () =>
      gql<{ nodes: ({ id: string; media: { nodes: Media[] } } | null)[] }>(
        admin,
        `query InspirationPhotos($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on Product {
              id
              media(first: 6) { nodes { ... on MediaImage { image { url altText } } } }
            }
          }
        }`,
        { ids },
      ),
    ).catch(() => null);

    for (const product of data?.nodes ?? [])
      if (product?.media) result.set(product.id.split("/").pop()!, product.media.nodes);
  }
  return result;
}

export async function discover(access: Access, q: string, after?: string) {
  const page = await listCatalog(access.admin, { q, after });
  const photos = await mediaFor(access, page.items.map((p) => p.numericId));
  const seen = new Set<string>();
  const scenes = page.items.flatMap((card) => {
    const variants = (photos.get(card.numericId) ?? []).flatMap(({ image }) =>
      image?.url && image.url !== card.image ? [photo(image.url, image.altText || card.title)] : [],
    );
    const cover = photo(card.image, card.imageAlt || card.title);
    const images = [cover, ...variants].filter((p) => p.image && !seen.has(p.image));
    if (!images.length) return [];

    // Les photos d'ambiance passent avant le détourage de la fiche produit.
    const lead = images.find((p) => /ambiance|lifestyle|interior|intérieur|in situ/i.test(p.alt))
      ?? images.find((p) => p.image !== cover.image) ?? images[0];

    images.forEach((p) => seen.add(p.image));
    return [{ productId: card.numericId, ...lead, others: images.filter((p) => p !== lead) }];
  });
  return { scenes, next: page.next, failed: false };
}

const key = z.coerce.number().int().positive().max(2147483647);
const saveInput = z.object({
  productId: z.string().regex(/^\d{1,20}$/),
  imageKey: z.string().regex(/^[0-9a-f]{64}$/),
  target: z.string().regex(/^(?:p:[1-9]\d*|l:.{0,80}|new)$/),
  name: z.string().trim().min(1).max(80).optional(),
  move: key.optional(),
});

export async function changeInspiration(request: Request) {
  const access = await inspirationAccess(request);
  const { account, own, permitted, admin } = access;
  const form = await readForm(request);

  if (form.get("intent") === "remove") {
    const id = key.safeParse(form.get("id"));
    if (!id.success) return { failure: "invalid" };
    await db.inspiration.deleteMany({ where: { ...own, id: id.data } });
    return { removed: true };
  }

  const parsed = saveInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { failure: "invalid" };
  const { productId, imageKey, target, move, name } = parsed.data;
  if (target === "new" && !name) return { failure: "invalid" };

  const project = target.startsWith("p:") ? key.safeParse(target.slice(2)) : null;
  if (project && !project.success) return { failure: "invalid" };
  const quoteId = project?.data ?? null;
  const collection = target === "new" ? `l:${name}` : target;
  const product = await getCatalogProduct(admin, productId, { specs: false });
  if (!product || product.sparePart) return { failure: "gone" };

  // Ne jamais enregistrer une URL, une légende ou un client proposés par le navigateur.
  const scene = [
    photo(product.image, product.imageAlt || product.title),
    ...product.images.map((item) => photo(item.url, item.alt || product.title)),
  ].find((item) => item.image && item.imageKey === imageKey);
  if (!scene) return { failure: "gone" };

  return db.$transaction(async (tx) => {
    if (quoteId && !(await tx.quote.findFirst({ where: { ...permitted, id: quoteId }, select: { id: true } })))
      return { failure: "invalid" };

    const source = move ? await tx.inspiration.findFirst({
      where: { ...own, id: move, productId, imageKey }, select: { id: true, collection: true },
    }) : null;
    if (move && !source) return { failure: "invalid" };

    const unique = { ...account, collection, productId, imageKey };
    await tx.inspiration.upsert({
      where: { shop_userId_collection_productId_imageKey: unique },
      create: { ...unique, quoteId, image: scene.image, alt: scene.alt },
      update: { alt: scene.alt },
    });
    if (source && source.collection !== collection)
      await tx.inspiration.deleteMany({ where: { ...own, id: source.id } });
    return { collection };
  });
}
