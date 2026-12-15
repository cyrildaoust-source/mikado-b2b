// Page « Marques » de Mikado Pro (Cyril, 03/12/2026) : pour chaque marque, ses
// catalogues, sa mediabox, son délai habituel et sa bibliothèque 3D.
//
// Valeurs par défaut reprises de l'importateur, jamais devinées :
// - délais : estimations de Cyril, publiées par l'importateur dans le
//   métachamp de boutique mikado.pro_lead_times (domain/brand-data.ts) et
//   passées en `usualLead` ;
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

export type BrandOverrideColumn = string | null;

export type BrandOverride =
  | { kind: "default" }
  | { kind: "removed" }
  | { kind: "set"; value: string };

export function brandOverride(column: BrandOverrideColumn | undefined): BrandOverride {
  if (column == null) return { kind: "default" };
  const value = column.trim();
  return value ? { kind: "set", value } : { kind: "removed" };
}

export function overrideColumn(o: BrandOverride): BrandOverrideColumn {
  return o.kind === "default" ? null : o.kind === "removed" ? "" : o.value;
}

export function overrideValue(
  column: BrandOverrideColumn | undefined,
  importerDefault: string | undefined,
): string {
  const o = brandOverride(column);
  return o.kind === "default" ? (importerDefault ?? "") : o.kind === "set" ? o.value : "";
}

export type BrandRow = {
  vendor: string;
  visible: boolean;
  catalogues?: string | null;
  mediabox?: BrandOverrideColumn;
  leadTime?: BrandOverrideColumn;
  library3d?: BrandOverrideColumn;
  library3dAccess?: BrandOverrideColumn;
  library3dFormats?: BrandOverrideColumn;
  note?: string | null;
};

export type BrandPage = {
  vendor: string;
  visible: boolean;
  catalogues: Catalogue[];
  mediabox: string;
  leadTime: string;
  library: BrandLibrary | null;
  productFiles: boolean;
  note: string;
};

const clean = (v: Json | undefined, max: number) => {
  const text = textOf(v);
  return text !== null ? text.replace(/\s+/g, " ").trim().slice(0, max) : "";
};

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

export function brandLibrary(row: BrandRow | undefined, vendor: string): BrandLibrary | null {
  const fallback = BRAND_LIBRARIES.get(vendor) || null;
  const own = brandOverride(row?.library3d);
  if (own.kind === "default") return fallback;
  if (own.kind === "removed") return null;
  const url = httpsUrl(own.value);
  if (!url) return null;
  const access = isOneOf(ACCESS, row?.library3dAccess) ? row.library3dAccess : "public";
  const formats = overrideValue(row?.library3dFormats, fallback?.formats.join(", "))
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

/** Fiche d'une marque telle que la page la montre. */
export function brandPage(vendor: string, row?: BrandRow, usualLead = ""): BrandPage {
  return {
    vendor,
    visible: row?.visible ?? true,
    catalogues: parseCatalogues(row?.catalogues),
    mediabox: httpsUrl(overrideValue(row?.mediabox, DEFAULT_MEDIABOXES.get(vendor))),
    leadTime: clean(overrideValue(row?.leadTime, usualLead), 60),
    library: brandLibrary(row, vendor),
    productFiles: PRODUCT_FILE_BRANDS.has(vendor),
    note: clean(row?.note, 280),
  };
}

export function hasResources(b: BrandPage) {
  return Boolean(
    b.catalogues.length || b.mediabox || b.leadTime || b.library || b.productFiles || b.note,
  );
}

export function readBrandForm(
  vendor: string,
  get: (name: string) => string,
  getAll: (name: string) => string[],
  usualLead = "",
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
  const lib = BRAND_LIBRARIES.get(vendor);
  const chosen = (v: string, importerDefault: string | undefined): BrandOverride =>
    v === (importerDefault || "")
      ? { kind: "default" }
      : v
        ? { kind: "set", value: v }
        : { kind: "removed" };
  const formats = clean(get("library3dFormats"), 120);
  const libSame =
    library3d === (lib?.url || "") &&
    (!lib || (access === lib.access && formats === lib.formats.join(", ")));
  return {
    data: {
      catalogues: catalogues.length ? JSON.stringify(catalogues) : null,
      mediabox: overrideColumn(chosen(mediabox, httpsUrl(DEFAULT_MEDIABOXES.get(vendor) || ""))),
      leadTime: overrideColumn(chosen(clean(get("leadTime"), 60), usualLead)),
      library3d: libSame ? null : library3d,
      library3dAccess: libSame || !library3d ? null : isOneOf(ACCESS, access) ? access : "public",
      library3dFormats: libSame || !library3d ? null : formats,
      note: clean(get("note"), 280) || null,
    },
  };
}

export function BRAND_LIBRARY_DEFAULTS(vendor: string) {
  const lib = BRAND_LIBRARIES.get(vendor);
  return {
    url: lib?.url || "",
    access: lib?.access || "public",
    formats: lib?.formats.join(", ") || "",
  };
}
