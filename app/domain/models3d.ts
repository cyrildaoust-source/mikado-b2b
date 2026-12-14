// Modèles 3D d'une fiche, pour les plans des architectes.
//
// Deux sources, dans cet ordre :
// 1. le métachamp produit `custom.models_3d` (JSON) posé par l'importateur, avec les
//    fichiers propres au produit : { "files": [{ "format": "DWG", "url": "https://…" }],
//    "page": "https://…" } ; `page` est la page de téléchargement de la marque pour ce
//    produit, quand les fichiers n'ont pas d'adresse directe ;
// 2. à défaut, la bibliothèque 3D de la marque (BRAND_LIBRARIES), où l'architecte
//    cherche le produit lui-même.
// Aucune adresse n'est devinée : une marque sans source vérifiée n'a pas d'entrée.

import { z } from "zod";
import { decodeJson, listOf, objectOf, textOf, type Json } from "./json-tree";
import type { RawMetafield } from "./specs";

export type ModelFile = { format: string; url: string };
export type ModelAccess = "public" | "free_account" | "dealer_login";
export type BrandLibrary = {
  url: string;
  access: ModelAccess;
  formats: string[];
};
export type Models3d = {
  files: ModelFile[];
  /** Page de téléchargement de la marque pour ce produit. */
  page?: string;
  /** Bibliothèque de la marque, quand la fiche n'a ni fichier ni page. */
  library?: BrandLibrary & { vendor: string };
  /** Fichiers sur demande : Mikado Deco les télécharge chez la marque et les envoie. */
  onRequest?: { vendor: string };
  /** Catalogue de la marque dans pCon.catalog, ouvert par le bouton « Ouvrir dans pCon ». */
  pcon?: { vendor: string };
};

export const MODELS_3D_KEY = { namespace: "custom", key: "models_3d" } as const;

/** Bibliothèques 3D par marque, relevées le 26/11/2026 (confiance moyenne ou haute).
 * Relevé complet : /mnt/project-files/modeles-3d/sources/ du projet. */
export const BRAND_LIBRARIES: ReadonlyMap<string, BrandLibrary> = new Map(
  Object.entries({
    Flos: {
      url: "https://professional.flos.com/en/global/product-downloads/planning-aids/",
      access: "public",
      formats: ["2D", "3D", "LDT"],
    },
    Artemide: {
      url: "https://artemide.com/en/download",
      access: "public",
      formats: ["DWG", "DXF", "3DS", "STP", "IES"],
    },
    "Martinelli Luce": {
      url: "https://martinelliluce.it/en/pCon",
      access: "public",
      formats: ["3D", "pCon"],
    },
    "Louis Poulsen": {
      url: "https://www.louispoulsen.com/en/download-center",
      access: "public",
      formats: ["Revit", "DXF", "FBX", "IFC", "LDT"],
    },
    Muuto: {
      url: "https://download.muuto.com/digitalshowroom/#/gallery/2D%252C-3D-%2526-revit-files",
      access: "public",
      formats: ["DWG", "3DS", "OBJ", "SKP", "RFA"],
    },
    Fatboy: {
      url: "https://business.fatboy.com/productinformation/productinformation_7.3dfiles",
      access: "public",
      formats: [],
    },
    Knoll: {
      url: "https://www.knoll.com/design-plan/resources/furniture-symbols/showcase-symbols",
      access: "public",
      formats: ["RFA", "DWG", "SKP"],
    },
    HAY: {
      url: "https://www.hay.com/professionals/planning",
      access: "public",
      formats: ["pCon"],
    },
    Softline: {
      url: "https://softline.presscloud.com/digitalshowroom/#/gallery/3D-files",
      access: "public",
      formats: [],
    },
    Ethnicraft: {
      url: "https://sheprd.app/ethnicraft",
      access: "dealer_login",
      formats: ["DWG", "SKP"],
    },
    // Relevée le 14/12/2026 : Serax renvoie ses architectes vers son portail média
    // (serax.com, page architectes). Fermob ne publie ses modèles que dans pCon.catalog :
    // le bouton « Ouvrir dans pCon » (PCON_CATALOGS) en tient lieu.
    Serax: {
      url: "https://media.serax.com/",
      access: "public",
      formats: ["2D", "3D"],
    },
    // Relevées le 30/11/2026 depuis le menu des pages produit de chaque marque.
    "Audo Copenhagen": {
      url: "https://audo.presscloud.com/digitalshowroom/#/gallery/2D-3D-Files",
      access: "public",
      formats: ["2D", "3D", "Revit"],
    },
    "Normann Copenhagen": {
      url: "https://normann-copenhagen.presscloud.com/digitalshowroom/#/gallery/Technical-Files-Collections",
      access: "public",
      formats: ["2D", "3D"],
    },
  } satisfies Record<string, BrandLibrary>),
);

/** Lien https normalisé, ou "" pour tout le reste. */
export function httpsUrl(v: Json | undefined): string {
  const text = textOf(v);
  if (text === null || !text.trim()) return "";
  try {
    const u = new URL(text.trim());
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

const FORMAT = /^[A-Za-z0-9 .+/-]{1,24}$/;

/** Lit `custom.models_3d`. Une valeur mal formée ne casse pas la fiche : elle est ignorée. */
export function parseModels3d(raw: string | null | undefined): Omit<Models3d, "library"> {
  if (!raw) return { files: [] };
  const data = decodeJson(raw);
  const list = listOf(data);
  const obj = objectOf(data);
  if (!list && !obj) return { files: [] };
  const seen = new Set<string>();
  const files: ModelFile[] = [];
  for (const entry of list ?? listOf(obj?.files) ?? []) {
    const f = objectOf(entry);
    const url = httpsUrl(f?.url);
    const format = String(f?.format ?? "").trim();
    if (!url || !FORMAT.test(format) || seen.has(url)) continue;
    seen.add(url);
    files.push({ format: format.toUpperCase(), url });
  }
  const page = httpsUrl(obj?.page);
  return page ? { files, page } : { files };
}

/**
 * Marques dont les fichiers 3D se demandent à Mikado Deco (Cyril, 14/12/2026) :
 * Vitra ne publie pas de lien permanent, Cyril télécharge les fichiers et les
 * envoie. Une marque qui réserve ses fichiers aux revendeurs se demande aussi.
 */
export const ON_REQUEST_VENDORS = new Set(["Vitra"]);

/** Formats proposés dans la demande, ceux qu'utilisent les architectes. */
export const MODEL_REQUEST_FORMATS = [
  { id: "dwg2d", label: "DWG 2D" },
  { id: "dwg3d", label: "DWG 3D" },
  { id: "revit", label: "Revit" },
  { id: "skp", label: "SketchUp" },
  { id: "ifc", label: "IFC" },
  { id: "fbx", label: "FBX" },
] as const;

/** Refus d'une demande : aucun format, trop de demandes du jour, e-mail non parti. */
export type Models3dRequestError = "formats" | "limit" | "mail";

const requestFormatSchema = z.string();

/** Formats cochés dans le formulaire, connus et sans doublon. */
export function parseModelRequestFormats(raw: Json | FormDataEntryValue[] | undefined): string[] {
  const values = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  const known = new Set<string>(MODEL_REQUEST_FORMATS.map((f) => f.id));
  return [
    ...new Set(
      values.flatMap((v) => {
        const id = requestFormatSchema.safeParse(v);
        return id.success && known.has(id.data) ? [id.data] : [];
      }),
    ),
  ];
}

/** Modèles 3D d'une fiche : ses fichiers, sinon sa page marque, sinon la bibliothèque.
 * Le bouton pCon s'ajoute à tout cela quand la marque a un catalogue pCon. */
export function productModels3d(
  fields: RawMetafield[],
  vendor: string,
  libraries: ReadonlyMap<string, BrandLibrary> = BRAND_LIBRARIES,
): Models3d | null {
  const models = ownOrLibrary(fields, vendor, libraries);
  if (!PCON_CATALOGS.get(vendor)) return models;
  return { ...(models ?? { files: [] }), pcon: { vendor } };
}

function ownOrLibrary(
  fields: RawMetafield[],
  vendor: string,
  libraries: ReadonlyMap<string, BrandLibrary>,
): Models3d | null {
  const field = fields.find(
    (m) => m.namespace === MODELS_3D_KEY.namespace && m.key === MODELS_3D_KEY.key,
  );
  const own = parseModels3d(field?.value);
  if (own.files.length || own.page) return own;
  if (ON_REQUEST_VENDORS.has(vendor)) return { files: [], onRequest: { vendor } };
  const library = libraries.get(vendor);
  if (!library) return null;
  return library.access === "dealer_login"
    ? { files: [], library: { ...library, vendor }, onRequest: { vendor } }
    : { files: [], library: { ...library, vendor } };
}

/**
 * Catalogues pCon.catalog des marques (Cyril, 14/12/2026 : bouton « Ouvrir dans pCon »,
 * clics comptés pour décider plus tard d'une licence). Pages relevées le 14/12/2026
 * depuis le plan du site catalogs.pcon-solutions.com, titre de page vérifié pour
 * chacune. Le catalogue demande un compte pCon gratuit pour télécharger.
 */
export const PCON_CATALOGS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    "&Tradition": "https://catalogs.pcon-solutions.com/welcome/o-3c84353540d54ee3bb6efeb9a2379faf",
    Artemide: "https://catalogs.pcon-solutions.com/welcome/o-d513a81ead6043f7b06821a19d6a2948",
    "Audo Copenhagen": "https://catalogs.pcon-solutions.com/welcome/o-4c0501ca34944253af766639ab57c41d",
    Blomus: "https://catalogs.pcon-solutions.com/welcome/o-48878a88be1f4a3a84d11c80a7ea17ec",
    Ethnicraft: "https://catalogs.pcon-solutions.com/welcome/o-35da22110b4c484b840444367be476ed",
    "Ferm Living": "https://catalogs.pcon-solutions.com/welcome/o-2dc798435d1d443387aa17dfc22206d3",
    Fermob: "https://catalogs.pcon-solutions.com/welcome/o-0fb1d3ee3154478693c79bdb6330ce05",
    "Fritz Hansen": "https://catalogs.pcon-solutions.com/welcome/o-0db97123784b47988b007061d8ab3767",
    HAY: "https://catalogs.pcon-solutions.com/welcome/o-bf8afd9d7e964496a53c67145c0c5c5e",
    Knoll: "https://catalogs.pcon-solutions.com/welcome/o-1478e27c7f444a40a1b7dc1a41ccfbd7",
    "Linie Design": "https://catalogs.pcon-solutions.com/welcome/o-1175260515a5401fb4f0e8097f5192c7",
    "Louis Poulsen": "https://catalogs.pcon-solutions.com/welcome/o-b1385c4b412c418fb187c98fa07f4b90",
    Magis: "https://catalogs.pcon-solutions.com/welcome/o-410a4964d1b64ee2aff0210f78821c1d",
    "Martinelli Luce": "https://catalogs.pcon-solutions.com/welcome/o-3a0a656316db44778f38ed791fe1bdfc",
    Muuto: "https://catalogs.pcon-solutions.com/welcome/o-fbe5785081e14adc8a168b277e7e9dfc",
    "Normann Copenhagen": "https://catalogs.pcon-solutions.com/welcome/o-dfcd558c53954f32a6b991bc6fd03389",
    Softline: "https://catalogs.pcon-solutions.com/welcome/o-5a7027f8ec2144d1be11252619031048",
    Tiptoe: "https://catalogs.pcon-solutions.com/welcome/o-ec11d537332e40f1b8105db2da202e12",
    Treku: "https://catalogs.pcon-solutions.com/welcome/o-34e1419eff144c2dbd1d63111a384e50",
    Verpan: "https://catalogs.pcon-solutions.com/welcome/o-c43868df8d3a48599adedd7f5790ed7d",
    Vitra: "https://catalogs.pcon-solutions.com/welcome/o-9f334a824c894c49b7af641aeb102614",
  }),
);

/** Adresse pCon d'une marque, ou "" si elle n'en a pas. */
export const pconCatalogUrl = (vendor: string) => PCON_CATALOGS.get(vendor) ?? "";

/** Lien interne qui compte le clic puis ouvre pCon (route app.pcon.$vendor). */
export const pconLink = (vendor: string, productId: string) =>
  `/app/pcon/${encodeURIComponent(vendor)}?p=${encodeURIComponent(productId)}`;

export const ACCESS_NOTE: Record<ModelAccess, string> = {
  public: "Téléchargement libre sur le site de la marque.",
  free_account: "La marque demande un compte gratuit.",
  dealer_login: "Espace réservé aux revendeurs.",
};
