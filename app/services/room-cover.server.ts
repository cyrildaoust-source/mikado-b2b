import { quoteSections, type QuoteState } from "../domain/quote";
import { bestScene, roomProducts } from "../domain/room-cover";
import { memo } from "./memo.server";
import { gql, type Admin } from "./shopify-api.server";

type Variant = {
  id: string;
  product: { media: { nodes: { image?: Parameters<typeof bestScene>[0][number] }[] } };
};

// Une requête groupée par projet, en donnant une chance à chaque pièce
// avant de chercher les autres références des grandes pièces.
export async function roomScenes(admin: Admin | null, shop: string, state: QuoteState): Promise<Record<string, string>> {
  if (!admin) return {};
  const rooms = quoteSections(state).map((room) => [...new Set(roomProducts(room).flatMap((item) =>
    item.variantId && /^gid:\/\/shopify\/ProductVariant\/\d+$/.test(item.variantId) ? [item.variantId] : []))]);
  const ids = [...new Set([0, 1, 2].flatMap((n) => rooms.flatMap((room) => room[n] || [])))].slice(0, 24);
  if (!ids.length) return {};
  const pictures = memo(`room-scenes:${shop}:${ids.join(",")}`, 900000, async () => {
    const { nodes } = await gql<{ nodes: (Variant | null)[] }>(admin, `query RoomScenes($ids: [ID!]!) {
      nodes(ids: $ids) {
        ... on ProductVariant {
          id
          product { media(first: 12) { nodes { ... on MediaImage { image { url width height altText } } } } }
        }
      }
    }`, { ids });
    const scenes: Record<string, string> = {};
    for (const node of nodes) {
      if (!node?.product) continue;
      const src = bestScene(node.product.media.nodes.map((media) => media.image));
      if (src) scenes[node.id] = src;
    }
    return scenes;
  });
  // Un Shopify lent ne doit pas bloquer l’édition. Le cache reste alimenté
  // pour la prochaine lecture du devis, même après ce délai.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pictures,
      new Promise<Record<string, string>>((resolve) => {
        timer = setTimeout(() => resolve({}), 900);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
