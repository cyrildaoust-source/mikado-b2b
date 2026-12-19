import { createHash } from "node:crypto";
import { newScene } from "../domain/inspiration-identity";
import { inspirationOrder } from "../domain/inspiration-order";
import { selectAmbiances, type InspirationMedia } from "../domain/inspiration-photos";
import { isSparePart } from "../domain/spare-parts";
import { brandRules, CATALOG_PAGE, demoProducts, isVisible, type BrandRule } from "./catalog.server";
import { matchingIds } from "./catalog-index.server";
import { catalogIndex, type IndexItem } from "./catalog-snapshot.server";
import { memo } from "./memo.server";
import { inspirationColor } from "./inspiration-preview.server";
import { gql, type Admin } from "./shopify-api.server";

type MediaPage = { nodes: InspirationMedia[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };

type Product = {
  id: string; title: string; vendor: string; status: string; productType: string; tags: string[];
  roles: { jsonValue: unknown } | null; media: MediaPage;
  variantsCount: { count: number } | null;
};

const mediaFields = `
  nodes { ... on MediaImage { id image { url altText width height thumbhash } } }
  pageInfo { hasNextPage endCursor }
`;

async function productImages(admin: Admin, p: Product) {
  let page = p.media;
  const images = [...page.nodes];
  const seen = new Set<string>();

  while (page.pageInfo.hasNextPage) {
    const after = page.pageInfo.endCursor;

    if (!after || seen.has(after)) throw Error("Suite des photos indisponible.");
    seen.add(after);

    const data = await gql<{ product: { media: MediaPage } | null }>(admin,
      `query InspirationSuite($id: ID!, $after: String!) {
        product(id: $id) { media(first: 250, after: $after) { ${mediaFields} } }
      }`, { id: p.id, after });

    if (!data.product) return [];
    page = data.product.media;
    images.push(...page.nodes);
  }

  return images;
}

function photo(image: string, alt: string, width?: number, height?: number, original?: string) {
  const sourceKey = original ? createHash("sha256").update(original).digest("base64url").slice(0, 20) : undefined;

  return { image, alt, width, height, sourceKey, imageKey: createHash("sha256").update(image).digest("hex") };
}

type Photo = ReturnType<typeof photo>;

type Scene = Photo & { productId: string; views: Photo[]; color?: string };

// Calculer la teinte uniquement pour les vues présentes dans la mosaïque.
// Elle reste en cache le temps de vie de la photo, sans alourdir la visionneuse.
const previews = new WeakMap<Photo, { hash: string; color?: string | null }>();

function colorFor(view: Photo) {
  const preview = previews.get(view);
  if (!preview) return;
  if (preview.color === undefined) preview.color = inspirationColor(preview.hash) ?? null;
  return preview.color ?? undefined;
}

const limit = Math.min(CATALOG_PAGE, 24);

async function readProducts(admin: Admin, ids: string[], rules: BrandRule[]) {
  const { nodes } = await gql<{ nodes: (Product | null)[] }>(admin,
    `query InspirationPhotos($ids: [ID!]!) {
      nodes(ids: $ids) { ... on Product {
        id title vendor status productType tags variantsCount { count }
        roles: metafield(namespace: "mikado", key: "media_roles") { jsonValue }
        media(first: 100) { ${mediaFields} }
      } }
    }`, { ids });

  const result = new Map<string, Photo[]>();

  // Les très longues galeries se complètent par petits groupes pour ménager le quota Shopify.
  const visible = nodes.filter((p): p is Product => !!p?.roles && isVisible(p, rules) &&
    !isSparePart(p) && p.variantsCount?.count !== 0);

  for (let i = 0; i < visible.length; i += 4) {
    await Promise.all(visible.slice(i, i + 4).map(async (p) => {
      const selected = selectAmbiances(await productImages(admin, p), p.roles?.jsonValue, p.title);
      const seen = new Set<string>();
      const images: Photo[] = [];

      for (const img of selected) {
        const view = photo(img.image, img.alt, img.width, img.height, img.original);

        if (newScene(seen, view)) {
          if (img.thumbhash) previews.set(view, { hash: img.thumbhash });
          images.push(view);
        }
      }

      result.set(p.id, images);
    }));
  }

  return result;
}

function demoImages(ids: string[]) {
  const result = new Map<string, Photo[]>();

  for (const p of demoProducts) {
    if (!ids.includes(p.id)) continue;
    const height = [640, 800, 480][Number(p.numericId) % 3];
    const views = p.images.filter((image) => image.url !== p.image).map((image) => photo(image.url, image.alt));
    result.set(p.id, [photo(p.image, p.title, 640, height), ...views]);
  }

  return result;
}

type Slots = ReturnType<typeof inspirationOrder>;

// Les instances d’index et de recherche sont remplacées lors d’une actualisation.
// Ne retenir que le classement courant pour chacune, sans données personnelles.
type Orders = WeakMap<IndexItem[] | string[], { filter: string; slots: Slots }>;

const orders = new WeakMap<IndexItem[], Orders>();

function order(all: IndexItem[], hidden: string[], matches: string[] | null) {
  const key = matches ?? all;
  const filter = JSON.stringify(hidden);
  const cache: Orders = orders.get(all) ?? new WeakMap();
  const known = cache.get(key);

  if (known?.filter === filter) return known.slots;
  const hits = matches && new Set(matches);
  const omit = new Set(hidden);

  const slots = inspirationOrder(all.filter((p) =>
    !p.sparePart && !omit.has(p.vendor) && (!hits || hits.has(p.id))));

  cache.set(key, { filter, slots });
  orders.set(all, cache);

  return slots;
}

function cursor(slots: Slots, end: number) {
  const digest = createHash("sha256").update(JSON.stringify(slots.slice(0, end))).digest("base64url").slice(0, 16);

  return `${end}.${digest}`;
}

// En cas de retrait ou d’insertion dans les vues déjà lues, repartir du début.
// Le client conserve la grille en place et ajoute seulement les vues inédites.
function resume(slots: Slots, after?: string) {
  if (!after) return 0;
  const start = Number(after.split(".")[0]);

  return Number.isSafeInteger(start) && start > 0 && start <= slots.length &&
    cursor(slots, start) === after ? start : 0;
}

// Les requêtes d'images ne contiennent ni prix, ni client, ni destination d'enregistrement.
export async function discoveryPage(admin: Admin | null, shop: string, q: string, after?: string, prepare = false) {
  const [all, rules] = await Promise.all([catalogIndex(admin, shop), brandRules()]);
  const hits = q ? await matchingIds(admin, shop, rules, { q, vendors: [] }) : null;
  const hidden = rules.flatMap((r) => r.visible ? [] : [r.vendor]);
  const slots = order(all, hidden, hits);
  let offset = resume(slots, after);

  const scenes: Scene[] = [];
  const seen = new Set<string>();

  const photosFor = (slice: Slots) => {
    const ids = [...new Set(slice.map((slot) => slot.id))];
    return admin
      ? memo(JSON.stringify(["inspirations", shop, hidden, ids]), 120_000, () => readProducts(admin, ids, rules))
      : demoImages(ids);
  };

  // Avancer aussi si une photo a changé depuis le dernier relevé. Limiter le travail
  // par requête pendant le renouvellement d'un ancien index sans comptage des scènes.
  for (let batch = 0; batch < 3 && !scenes.length && offset < slots.length; batch++) {
    const slice = slots.slice(offset, offset + limit);
    offset += slice.length;
    const current = photosFor(slice);
    // Lancer les deux lectures ensemble à froid. Le curseur effectif reste
    // décidé après filtrage, y compris si la première tranche est périmée.
    if (admin && prepare && !batch && offset < slots.length)
      void Promise.resolve(photosFor(slots.slice(offset, offset + limit))).catch(() => undefined);
    const photos = await current;

    for (const { id, index } of slice) {
      const images = photos.get(id);
      const lead = images?.[index];

      if (!images || !lead || !newScene(seen, lead)) continue;
      scenes.push({ productId: id.split("/").pop()!, ...lead, views: images, color: colorFor(lead) });
    }
  }

  return { scenes, next: offset < slots.length ? cursor(slots, offset) : null, failed: false };
}

// Relire les médias de la référence au moment de l'enregistrement. Une ancienne sélection
// reste copiable même si son rôle a changé depuis, tant que l'image existe sur la fiche.
export async function inspirationToSave(admin: Admin | null, productId: string, imageKey: string, saved: boolean) {
  const id = `gid://shopify/Product/${productId}`;
  const rules = await brandRules();

  if (!admin) {
    const product = demoProducts.find((p) => p.id === id && !p.sparePart && isVisible(p, rules));

    if (!product) return;

    return product.images.map((item) => photo(item.url, item.alt)).find((p) => p.imageKey === imageKey);
  }

  if (!saved) {
    const photos = await readProducts(admin, [id], rules);

    return photos.get(id)?.find((p) => p.imageKey === imageKey);
  }

  const { product } = await gql<{ product: Product | null }>(admin,
    `query SavedInspiration($id: ID!) {
      product(id: $id) {
        id title vendor status productType tags variantsCount { count }
        media(first: 100) { ${mediaFields} }
      }
    }`, { id });

  if (!product || !isVisible(product, rules) || isSparePart(product) || product.variantsCount?.count === 0) return;

  for (const { image } of await productImages(admin, product)) {
    if (!image?.url.startsWith("https://cdn.shopify.com/")) continue;
    const item = photo(image.url, image.altText || product.title);

    if (item.imageKey === imageKey) return item;
  }
}
