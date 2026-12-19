import { z } from "zod";
import { fold, literalFold } from "./search-fold";

export type InspirationMedia = {
  id?: string;
  image?: { url: string; altText?: string | null; width?: number; height?: number; thumbhash?: string | null } | null;
};

type Photo = { image: string; alt: string; width?: number; height?: number; original?: string; thumbhash?: string };

// Contrat de mikado-importer, integrations/shopify/media_roles_field.py.
const text = z.string().regex(/\S/);

const https = z.string().refine((value) => {
  if (!value.startsWith("https://") || !URL.canParse(value)) return false;
  const url = new URL(value);

  return !url.username && !url.password && !url.port;
});

const source = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("review"), source_url: https, reviewed_on: z.iso.date(), review_reference: text,
  }),
  z.strictObject({
    kind: z.literal("run"), run_id: text, plan_sha256: z.string().regex(/^[0-9a-f]{64}$/), media_key: text,
  }),
  z.strictObject({
    kind: z.literal("official_filename"), vendor: text, token: z.string().regex(/^[a-z0-9]+$/),
  }),
  z.strictObject({
    kind: z.literal("variant_binding"),
    variant_ids: z.array(text).min(1).refine((ids) => new Set(ids).size === ids.length),
  }),
]);

const version = "mikado.media-roles@1";

const mediaRoles = z.preprocess((value) => value ?? { schema: version, media: [] }, z.strictObject({
  schema: z.literal(version),
  media: z.array(z.strictObject({
    media_id: text,
    image_url: https,
    role: z.enum(["ambiance", "packshot", "packshot_complementaire", "detail", "dessin"]),
    source,
  })),
}));

type ShopifyRoles = z.input<typeof mediaRoles>;

// Indices pour la revue visuelle uniquement. « Spray d’ambiance » reste un titre de produit.
function explicitCaption(alt: string, title: string) {
  if (!alt || fold(alt) === fold(title)) return false;
  const label = literalFold(alt).replace(/\s+/g, " ");

  if (/\b(packshots?|details?|studio|dessin|schema|detouree?|gros plan|fond blanc)\b/.test(label)) return false;

  return /(?:^|[—–,:;]| -) *(?:(?:photo|vue|image) d['’])?(?:ambiance|lifestyle|in[- ]situ|(?:mise )?en situation)(?: *\d+)? *(?:$|[.;])/.test(label);
}

function photos(media: InspirationMedia[], roles: ShopifyRoles, title: string, mode: "published" | "review") {
  const rows = mediaRoles.safeParse(roles).data?.media;

  if (!rows) return [];
  const byId = new Map(rows.map((row) => [row.media_id, row]));

  if (byId.size !== rows.length) return [];

  // Seul le dédoublonnage ignore les paramètres. Un rôle est lié à une version exacte du fichier.
  const excluded = new Set<string>();

  for (const row of rows) {
    if (mode === "review" || row.role !== "ambiance" || row.source.kind === "variant_binding")
      excluded.add(new URL(row.image_url).pathname);
  }

  const selected: Photo[] = [];

  for (const { id, image } of media) {
    if (!image?.url.startsWith("https://cdn.shopify.com/") || /[\s\\#]/.test(image.url)) continue;
    const url = new URL(image.url);

    if (url.pathname === "/" || excluded.has(url.pathname)) continue;
    const row = id ? byId.get(id) : undefined;
    const alt = image.altText?.trim() || "";

    if (mode === "published") {
      if (row?.role !== "ambiance" || row.image_url !== image.url) continue;
    } else if (row || !explicitCaption(alt, title)) continue;

    const photo: Photo = { image: image.url, alt: alt || title };
    if (image.thumbhash) photo.thumbhash = image.thumbhash;

    // Deux formats du même modèle peuvent réimporter une photo sous des noms distincts.
    // Ne jamais assimiler une page produit (partagée par toutes ses photos) à une image.
    if (row?.source.kind === "review") {
      const original = new URL(row.source.source_url);

      if (/\.(avif|jpe?g|png|webp)$/i.test(original.pathname))
        photo.original = original.origin + original.pathname;
    }

    if (image.width && Number.isInteger(image.width) && image.width > 0) photo.width = image.width;

    if (image.height && Number.isInteger(image.height) && image.height > 0) photo.height = image.height;
    selected.push(photo);
    excluded.add(url.pathname);
  }

  return selected;
}

export function selectAmbiances(media: InspirationMedia[], roles: ShopifyRoles, title: string) {
  return photos(media, roles, title, "published");
}

/** Photos non classées à vérifier, jamais un remplacement des ambiances publiées. */
export function candidateAmbiances(media: InspirationMedia[], roles: ShopifyRoles, title: string) {
  return photos(media, roles, title, "review");
}

// Indice de pagination uniquement. Le rôle et l'URL courante sont revérifiés avant affichage.
export function countAmbiances(roles: ShopifyRoles) {
  if (!roles) return 0;
  const rows = mediaRoles.safeParse(roles).data?.media;

  if (!rows || new Set(rows.map((item) => item.media_id)).size !== rows.length) return 0;

  return rows.filter((item) => item.role === "ambiance" && item.source.kind !== "variant_binding").length;
}
