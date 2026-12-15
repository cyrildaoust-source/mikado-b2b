import { BRAND_LIBRARIES, type BrandLibrary, type ModelAccess } from "./models3d";

export type Catalogue = { label: string; url: string };

export const DEFAULT_LEAD_TIMES: Record<string, string> = {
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
};

export const DEFAULT_MEDIABOXES: Record<string, string> = {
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
};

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

export function httpsUrl(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) return "";
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

export function parseCatalogues(raw: string | null | undefined): Catalogue[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: Catalogue[] = [];
  for (const c of data) {
    const url = httpsUrl((c as { url?: unknown })?.url);
    if (!url || out.some((x) => x.url === url)) continue;
    out.push({ url, label: clean((c as { label?: unknown })?.label, 80) || "Catalogue" });
  }
  return out.slice(0, 12);
}

const ACCESS = new Set<ModelAccess>(["public", "free_account", "dealer_login"]);

export function brandLibrary(row: BrandRow | undefined, vendor: string): BrandLibrary | null {
  const fallback = BRAND_LIBRARIES[vendor] || null;
  const own = brandOverride(row?.library3d);
  if (own.kind === "default") return fallback;
  if (own.kind === "removed") return null;
  const url = httpsUrl(own.value);
  if (!url) return null;
  const access = ACCESS.has(row?.library3dAccess as ModelAccess)
    ? (row?.library3dAccess as ModelAccess)
    : "public";
  const formats = overrideValue(row?.library3dFormats, fallback?.formats.join(", "))
    .split(/[,;]/)
    .map((f) => f.trim().toUpperCase())
    .filter((f) => /^[A-Z0-9 .+/-]{1,24}$/.test(f))
    .slice(0, 10);
  return { url, access, formats };
}

export function brandLibraries(rows: BrandRow[]): Record<string, BrandLibrary> {
  const out: Record<string, BrandLibrary> = { ...BRAND_LIBRARIES };
  for (const r of rows) {
    const lib = brandLibrary(r, r.vendor);
    if (lib) out[r.vendor] = lib;
    else delete out[r.vendor];
  }
  return out;
}

export function brandPage(vendor: string, row?: BrandRow): BrandPage {
  return {
    vendor,
    visible: row?.visible ?? true,
    catalogues: parseCatalogues(row?.catalogues),
    mediabox: httpsUrl(overrideValue(row?.mediabox, DEFAULT_MEDIABOXES[vendor])),
    leadTime: clean(overrideValue(row?.leadTime, DEFAULT_LEAD_TIMES[vendor]), 60),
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
  const link = (name: string, label: string): string | { error: string } => {
    const raw = get(name).trim();
    if (!raw) return "";
    return httpsUrl(raw) || { error: `${label} : le lien doit commencer par https://.` };
  };
  const mediabox = link("mediabox", "Mediabox");
  if (typeof mediabox !== "string") return mediabox;
  const library3d = link("library3d", "Bibliothèque 3D");
  if (typeof library3d !== "string") return library3d;
  const access = get("library3dAccess");
  const lib = BRAND_LIBRARIES[vendor];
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
      mediabox: overrideColumn(chosen(mediabox, httpsUrl(DEFAULT_MEDIABOXES[vendor] || ""))),
      leadTime: overrideColumn(chosen(clean(get("leadTime"), 60), DEFAULT_LEAD_TIMES[vendor])),
      library3d: libSame ? null : library3d,
      library3dAccess: libSame || !library3d ? null : ACCESS.has(access as ModelAccess) ? access : "public",
      library3dFormats: libSame || !library3d ? null : formats,
      note: clean(get("note"), 280) || null,
    },
  };
}

export function BRAND_LIBRARY_DEFAULTS(vendor: string) {
  const lib = BRAND_LIBRARIES[vendor];
  return {
    url: lib?.url || "",
    access: lib?.access || "public",
    formats: lib?.formats.join(", ") || "",
  };
}
