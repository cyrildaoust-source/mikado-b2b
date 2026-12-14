// Page « Marques » de Mikado Pro (Cyril, 03/12/2026) : pour chaque marque, ses
// catalogues, sa mediabox, son délai habituel et sa bibliothèque 3D.
//
// Valeurs par défaut reprises de l'importateur, jamais devinées :
// - délais : estimations de Cyril du 11/10/2026, mikado-importer
//   config/lead_times.yaml (« stock », commande à réception en boutique) ;
// - mediabox : banques d'images publiques relevées par l'importateur
//   (config/brands_registry.yaml et ses preuves), sans portail revendeur ;
// - bibliothèques 3D : BRAND_LIBRARIES (app/domain/models3d.ts).
// Cyril les remplace ou les retire depuis la page ; un champ resté à null en base
// garde la valeur par défaut, une chaîne vide la retire.

import { decodeJson, listOf, objectOf, textOf, type Json } from "./json-tree";
import { BRAND_LIBRARIES, httpsUrl, type BrandLibrary, type ModelAccess } from "./models3d";

export { httpsUrl };
import { isOneOf } from "./one-of";

export type Catalogue = { label: string; url: string };

/** Délai habituel par marque, article en stock chez la marque. */
export const DEFAULT_LEAD_TIMES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    "&Tradition": "5-7 jours ouvrés",
    Alessi: "7-10 jours ouvrés",
    Blomus: "2-3 jours ouvrés",
    Charolles: "4-5 semaines",
    "Compagnie de Provence": "2-3 jours ouvrés",
    Esteban: "4-5 jours ouvrés",
    "Ester & Erik": "3-4 semaines",
    "Fabula Living": "10-15 jours ouvrés",
    Fatboy: "2-3 jours ouvrés",
    "Ferm Living": "7 jours ouvrés",
    Fermob: "3-5 semaines",
    HAY: "7-10 jours ouvrés",
    HKliving: "7-10 jours ouvrés",
    HomeSpirit: "6-8 semaines",
    "Ichendorf Milano": "10-14 jours ouvrés",
    Iittala: "7-10 jours ouvrés",
    Kriptonite: "12-15 semaines",
    "LIND DNA": "2-3 jours ouvrés",
    "Linie Design": "3-4 semaines",
    Marimekko: "5-7 jours ouvrés",
    Muuto: "5-7 jours ouvrés",
    "Pols Potten": "4-5 jours ouvrés",
    Relaxound: "5-7 jours ouvrés",
    Remember: "10-15 jours ouvrés",
    Serax: "7-10 jours ouvrés",
    Softline: "7-10 jours ouvrés",
    "Stoff Nagel": "3-5 jours ouvrés",
    "String Furniture": "2-3 semaines",
    Vitra: "2-3 semaines",
    "Volta Mobiles": "5-7 jours ouvrés",
  }),
);

/** Banques d'images publiques des marques (photos, fiches, fichiers techniques). */
export const DEFAULT_MEDIABOXES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    "&Tradition": "https://www.assetslibrary.com/web/9239f3ce3cb9f3a9/assets-library----tradition/",
    "Audo Copenhagen": "https://audo.presscloud.com/digitalshowroom/",
    "Ester & Erik": "https://ester-erik.presscloud.com/digitalshowroom/",
    Fermob: "https://www.fermob.media/",
    Frandsen: "https://frandsen.presscloud.com/digitalshowroom/",
    "Fritz Hansen": "https://fritzhansen.presscloud.com/digitalshowroom/",
    "LIND DNA": "https://linddna.kontainer.com/folder/27634",
    Marimekko: "https://mediabank.marimekko.fi/search",
    Muuto: "https://download.muuto.com/digitalshowroom/",
    "Normann Copenhagen": "https://normann-copenhagen.presscloud.com/digitalshowroom/",
    Softline: "https://softline.presscloud.com/digitalshowroom/",
    Tiptoe: "https://tiptoe.presscloud.com/digitalshowroom",
    Treku: "https://treku.kontainer.com/files/folders/372819/10390226915cc7fe3d3cb0f/",
    Verpan: "https://verpan.presscloud.com/digitalshowroom/#/gallery",
    "Zone Denmark": "https://public.skyfish.com/p/fh/1266938",
  }),
);

/** Marques dont l'importateur pose les fichiers 3D fiche par fiche (custom.models_3d),
 * relevé hebdomadaire D-20261127-03 de mikado-importer. */
export const PRODUCT_FILE_BRANDS = new Set([
  "&Tradition",
  "Artek",
  "Artemide",
  "Carl Hansen & Søn",
  "Flos",
  "Martinelli Luce",
  "String Furniture",
]);

export const ACCESS_LABEL: Record<ModelAccess, string> = {
  public: "Accès libre",
  free_account: "Compte gratuit",
  dealer_login: "Réservé aux revendeurs",
};

/** Ce que la base garde d'une marque. null : valeur par défaut. */
export type BrandRow = {
  vendor: string;
  visible: boolean;
  catalogues?: string | null;
  mediabox?: string | null;
  leadTime?: string | null;
  library3d?: string | null;
  library3dAccess?: string | null;
  library3dFormats?: string | null;
  note?: string | null;
};

export type BrandPage = {
  vendor: string;
  visible: boolean;
  catalogues: Catalogue[];
  mediabox: string;
  leadTime: string;
  library: BrandLibrary | null;
  /** Des fiches de la marque portent leurs propres fichiers 3D. */
  productFiles: boolean;
  note: string;
};

const clean = (v: Json | undefined, max: number) => {
  const text = textOf(v);
  return text !== null ? text.replace(/\s+/g, " ").trim().slice(0, max) : "";
};

/** Lit la liste des catalogues ; une entrée sans lien https est ignorée. */
export function parseCatalogues(raw: string | null | undefined): Catalogue[] {
  if (!raw) return [];
  const out: Catalogue[] = [];
  for (const entry of listOf(decodeJson(raw)) ?? []) {
    const c = objectOf(entry);
    const url = httpsUrl(c?.url);
    if (!url || out.some((x) => x.url === url)) continue;
    out.push({ url, label: clean(c?.label, 80) || "Catalogue" });
  }
  return out.slice(0, 12);
}

const ACCESS: readonly ModelAccess[] = ["public", "free_account", "dealer_login"];

/** Bibliothèque 3D d'une marque : celle de Cyril, sinon celle relevée. */
export function brandLibrary(row: BrandRow | undefined, vendor: string): BrandLibrary | null {
  const fallback = BRAND_LIBRARIES.get(vendor) || null;
  if (!row || row.library3d == null) return fallback;
  const url = httpsUrl(row.library3d);
  if (!url) return null;
  const access = isOneOf(ACCESS, row.library3dAccess) ? row.library3dAccess : "public";
  const formats = (row.library3dFormats ?? fallback?.formats.join(", ") ?? "")
    .split(/[,;]/)
    .map((f) => f.trim().toUpperCase())
    .filter((f) => /^[A-Z0-9 .+/-]{1,24}$/.test(f))
    .slice(0, 10);
  return { url, access, formats };
}

/** Bibliothèques 3D de toutes les marques, réglages de Cyril compris. */
export function brandLibraries(rows: BrandRow[]): ReadonlyMap<string, BrandLibrary> {
  const out = new Map(BRAND_LIBRARIES);
  for (const r of rows) {
    const lib = brandLibrary(r, r.vendor);
    if (lib) out.set(r.vendor, lib);
    else out.delete(r.vendor);
  }
  return out;
}

const pick = (own: string | null | undefined, fallback: string | undefined) =>
  own == null ? fallback || "" : own;

/** Fiche d'une marque telle que la page la montre. */
export function brandPage(vendor: string, row?: BrandRow): BrandPage {
  return {
    vendor,
    visible: row?.visible ?? true,
    catalogues: parseCatalogues(row?.catalogues),
    mediabox: httpsUrl(pick(row?.mediabox, DEFAULT_MEDIABOXES.get(vendor))),
    leadTime: clean(pick(row?.leadTime, DEFAULT_LEAD_TIMES.get(vendor)), 60),
    library: brandLibrary(row, vendor),
    productFiles: PRODUCT_FILE_BRANDS.has(vendor),
    note: clean(row?.note, 280),
  };
}

/** Une marque a-t-elle quelque chose à montrer au-delà de son nom ? */
export function hasResources(b: BrandPage) {
  return Boolean(
    b.catalogues.length || b.mediabox || b.leadTime || b.library || b.productFiles || b.note,
  );
}

/** Champs envoyés par le formulaire de Cyril. Erreur lisible ou valeurs à enregistrer. */
export function readBrandForm(
  vendor: string,
  get: (name: string) => string,
  getAll: (name: string) => string[],
): { error: string } | { data: Omit<BrandRow, "vendor" | "visible"> } {
  const labels = getAll("catalogueLabel"),
    urls = getAll("catalogueUrl");
  const catalogues: Catalogue[] = [];
  for (let i = 0; i < urls.length; i++) {
    const raw = urls[i].trim();
    if (!raw) continue;
    const url = httpsUrl(raw);
    if (!url) return { error: `Catalogue : « ${raw.slice(0, 60)} » n'est pas un lien https.` };
    catalogues.push({ url, label: clean(labels[i], 80) || "Catalogue" });
  }
  const link = (name: string, label: string): { url: string } | { error: string } => {
    const raw = get(name).trim();
    if (!raw) return { url: "" };
    const url = httpsUrl(raw);
    return url ? { url } : { error: `${label} : le lien doit commencer par https://.` };
  };
  const mediaboxLink = link("mediabox", "Mediabox");
  if ("error" in mediaboxLink) return mediaboxLink;
  const mediabox = mediaboxLink.url;
  const library3dLink = link("library3d", "Bibliothèque 3D");
  if ("error" in library3dLink) return library3dLink;
  const library3d = library3dLink.url;
  const access = get("library3dAccess");
  // Valeur identique au défaut : null, pour suivre les relevés futurs de l'importateur.
  const lib = BRAND_LIBRARIES.get(vendor);
  const same = (v: string, d: string | undefined) => (v === (d || "") ? null : v);
  const formats = clean(get("library3dFormats"), 120);
  const libSame =
    library3d === (lib?.url || "") &&
    (!lib || (access === lib.access && formats === lib.formats.join(", ")));
  return {
    data: {
      catalogues: catalogues.length ? JSON.stringify(catalogues) : null,
      mediabox: same(mediabox, httpsUrl(DEFAULT_MEDIABOXES.get(vendor) || "")),
      leadTime: same(clean(get("leadTime"), 60), DEFAULT_LEAD_TIMES.get(vendor)),
      library3d: libSame ? null : library3d,
      library3dAccess: libSame || !library3d ? null : isOneOf(ACCESS, access) ? access : "public",
      library3dFormats: libSame || !library3d ? null : formats,
      note: clean(get("note"), 280) || null,
    },
  };
}

/** Bibliothèque relevée d'une marque, sous la forme du formulaire. */
export function BRAND_LIBRARY_DEFAULTS(vendor: string) {
  const lib = BRAND_LIBRARIES.get(vendor);
  return {
    url: lib?.url || "",
    access: lib?.access || "public",
    formats: lib?.formats.join(", ") || "",
  };
}
