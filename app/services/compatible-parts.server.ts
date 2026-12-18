import { z } from "zod";
import { isSparePart, type CompatiblePart } from "../domain/spare-parts";
import { gql, type Admin } from "./shopify-api.server";

const id = z.string().regex(/^[1-9]\d{0,19}$/);
const compatibility = z.object({
  version: z.literal(1),
  links: z.array(z.object({
    id,
    skus: z.array(z.string().trim().min(1)).min(1).optional(),
    variant: id.optional(),
  }).strict()).max(100),
}).strict();

type Part = {
  id: string;
  title: string;
  vendor: string;
  productType: string;
  status: string;
  tags: string[];
};
type PartNode = Part | { id: string; title: string; product: Part };

// Seules les associations explicites du produit sont admises. On relit les
// cibles pour écarter les retraits, changements de marque et variantes supprimées.
export async function compatibleParts(
  admin: Admin,
  parent: { id: string; vendor: string; sparePart: boolean },
  value: string | undefined,
  visible: (p: Part) => boolean,
): Promise<CompatiblePart[]> {
  if (!value || parent.sparePart) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return [];
  }
  const parsed = compatibility.safeParse(raw);
  if (!parsed.success || !parsed.data.links.length) return [];
  const { links } = parsed.data;
  const ids = links.map(({ id, variant }) =>
    variant ? `gid://shopify/ProductVariant/${variant}` : `gid://shopify/Product/${id}`,
  );
  const { nodes } = await gql<{ nodes: (PartNode | null)[] }>(
    admin,
    `query CompatibleParts($ids: [ID!]!) {
       nodes(ids: $ids) {
         ... on Product { ...PartInfo }
         ... on ProductVariant { id title product { ...PartInfo } }
       }
     }
     fragment PartInfo on Product { id title vendor productType status tags }`,
    { ids },
  );
  const seen = new Set<string>();
  return links.flatMap(({ id, skus, variant }, i) => {
    const node = nodes[i];
    if (!node || node.id !== ids[i] || seen.has(node.id)) return [];
    const part = "product" in node ? node.product : node;
    if (part.id !== `gid://shopify/Product/${id}` || part.id === parent.id ||
        part.vendor !== parent.vendor || !visible(part) || !isSparePart(part)) return [];
    seen.add(node.id);
    const title = variant && node.title !== "Default Title"
      ? `${part.title} · ${node.title}` : part.title;
    return [{ numericId: id, title, skus, variant }];
  });
}
