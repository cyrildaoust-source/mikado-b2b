import type { Prisma } from "@prisma/client";
import type { FormValue } from "../domain/form-value";
import type { JsonInput } from "../domain/json-tree";
import { sniffImage } from "./firm.server";
import { readFile, storeFile } from "./object-storage.server";
import db from "../db.server";
import { LIBRARY_MAX_BYTES, libraryHead, type LibraryEntry } from "../domain/library";
import { memo } from "./memo.server";
import { imageSize } from "./image-size";
import { RUBELLI_IMAGE } from "../domain/rubelli";
import { DG_IMAGE, type DgKind } from "../domain/designersguild";
import { ELITIS_IMAGE } from "../domain/elitis";

const MIMES = ["image/jpeg", "image/png", "image/webp"];
const select = { id: true, maker: true, collection: true, colour: true, width: true, height: true };
const clean = (s: FormValue | JsonInput, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Produit importé, pour le journal : collection et remplacement s'il y en a. */
type ImportEntry = { product: string; collection?: string; imported: number; replaced?: true };

export async function listLibrary(): Promise<LibraryEntry[]> {
  return db.libraryMaterial.findMany({ select, orderBy: [{ maker: "asc" }, { collection: "asc" }, { colour: "asc" }] });
}

export function libraryShelf() {
  return memo("library-shelf", 60_000, async () => {
    const all = await listLibrary();
    return {
      all,
      byId: new Map(all.map((m) => [m.id, m])),
      ...libraryHead(all),
    };
  });
}

async function saveMaterial(id: string | undefined, data: Prisma.LibraryMaterialCreateInput) {
  if (!id) return db.libraryMaterial.create({ data, select });

  const updated = await db.libraryMaterial.update({ where: { id }, data, select });
  clearSizedImages(id);

  return updated;
}

export async function addLibrary(input: { maker: FormValue; collection: FormValue; colour: FormValue; file: File }) {
  const maker = clean(input.maker, 80),
    collection = clean(input.collection, 120),
    colour = clean(input.colour, 60);
  if (!maker) throw Error("Indiquez l'éditeur.");
  if (!collection) throw Error("Indiquez la collection.");
  const f = input.file;
  if (!MIMES.includes(f.type)) throw Error("Format accepté : JPEG, PNG ou WebP.");
  if (f.size > LIBRARY_MAX_BYTES) throw Error("Photo trop lourde.");
  const bytes = new Uint8Array(await f.arrayBuffer());
  const mime = sniffImage(bytes);
  const size = mime && MIMES.includes(mime) ? imageSize(bytes, mime) : null;
  if (!mime || !size) throw Error("Photo illisible.");
  const same = await db.libraryMaterial.findFirst({
    where: { maker: { equals: maker, mode: "insensitive" }, collection: { equals: collection, mode: "insensitive" }, colour: { equals: colour, mode: "insensitive" } },
    select: { id: true },
  });

  const stored = await storeFile("librarymaterial", bytes, mime);

  return saveMaterial(same?.id, { maker, collection, colour, mime, ...size, data: stored.bytes, dataPath: stored.path });
}

export async function updateLibrary(id: string, input: { maker: FormValue; collection: FormValue; colour: FormValue }) {
  const maker = clean(input.maker, 80),
    collection = clean(input.collection, 120);
  if (!maker || !collection) throw Error("L'éditeur et la collection sont obligatoires.");
  return db.libraryMaterial.update({
    where: { id },
    data: { maker, collection, colour: clean(input.colour, 60) },
    select,
  });
}

export async function deleteLibrary(ids: string[]) {
  await db.libraryMaterial.deleteMany({ where: { id: { in: ids } } });
  ids.forEach(clearSizedImages);
}

const DEDAR_REMOTE = /^https:\/\/cdn\.dedar\.com\/bc-(?:swatch|variant)-\d+-[a-f0-9]+\.(?:jpe?g|png|webp)$/i;
const REMOTE = { test: (u: string) => DEDAR_REMOTE.test(u) || RUBELLI_IMAGE.test(u) || DG_IMAGE.test(u) || ELITIS_IMAGE.test(u) };

export async function getLibraryImage(id: string): Promise<{ mime: string; data: Uint8Array } | null> {
  const row = await db.libraryMaterial.findUnique({ where: { id }, select: { mime: true, data: true, dataPath: true, remote: true } });

  if (!row) return null;

  const data = await readFile(row.data, row.dataPath);

  if (data) return { mime: row.mime, data };

  return row.remote ? remoteImage(row.remote) : null;
}

export const LIBRARY_WIDTHS = [240, 800, 1600] as const;
const sizedCache = new Map<string, { mime: string; data: Uint8Array }>();

function clearSizedImages(id: string) {
  for (const width of LIBRARY_WIDTHS) sizedCache.delete(`${id}:${width}`);
}

export async function getLibraryImageSized(id: string, width: number) {
  const key = `${id}:${width}`;
  const hit = sizedCache.get(key);
  if (hit) return hit;
  const img = await getLibraryImage(id);
  if (!img) return null;
  let out = img;
  try {
    const { default: sharp } = await import("sharp");
    const data = await sharp(img.data, { failOn: "none" })
      .rotate()
      .resize({ width, height: width, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();
    out = { mime: "image/jpeg", data: new Uint8Array(data) };
  } catch {
  }
  if (sizedCache.size > 400) /* SAFETY: la taille du cache dépasse 400, il a donc une première clé. */ sizedCache.delete(sizedCache.keys().next().value as string);
  sizedCache.set(key, out);
  return out;
}

async function remoteImage(url: string) {
  if (!REMOTE.test(url)) return null;
  try {
    // Dedar redimensionne à la demande ; Rubelli donne déjà la taille dans le nom du fichier.
    const r = await fetch(DEDAR_REMOTE.test(url) ? `${url}?format=jpg&width=800` : url, {
      headers: { "User-Agent": "MikadoDecoPro/1.0 (bibliotheque de matieres)", Accept: "image/jpeg,image/*;q=0.8" },
      signal: AbortSignal.timeout(15_000),
    });
    const mime = r.headers.get("content-type")?.split(";")[0] || "";
    if (!r.ok || !MIMES.includes(mime)) return null;
    const data = new Uint8Array(await r.arrayBuffer());
    return data.length > LIBRARY_MAX_BYTES * 4 ? null : { mime, data };
  } catch {
    return null;
  }
}

export async function addRemoteLibrary(input: { maker: string; collection: string; colour: string; remote: string; previous?: string }) {
  const maker = clean(input.maker, 80),
    collection = clean(input.collection, 120),
    colour = clean(input.colour, 60);
  if (!maker || !collection || !REMOTE.test(input.remote)) throw Error("Coloris invalide.");
  const same = await db.libraryMaterial.findFirst({
    where: { remote: { in: [input.remote, ...(input.previous ? [input.previous] : [])] } },
    select: { id: true },
  });

  return saveMaterial(same?.id, {
    maker, collection, colour, mime: "image/jpeg", data: null, dataPath: null, remote: input.remote, width: 0, height: 0,
  });
}

export async function addRemoteLibraryBatch(maker: string, rows: { collection: string; colour: string; remote: string }[]) {
  const m = clean(maker, 80);
  const wanted = new Map<string, { collection: string; colour: string }>();
  for (const r of rows) {
    const collection = clean(r.collection, 120),
      colour = clean(r.colour, 60);
    if (m && collection && REMOTE.test(r.remote) && !wanted.has(r.remote)) wanted.set(r.remote, { collection, colour });
  }
  if (!wanted.size) return 0;
  const known = await db.libraryMaterial.findMany({ where: { remote: { in: [...wanted.keys()] } }, select: { id: true, remote: true, maker: true, collection: true, colour: true } });
  // SAFETY: la requête ne lit que les matières avec une adresse distante.
  const byRemote = new Map(known.map((k) => [k.remote as string, k]));
  const fresh = [...wanted].filter(([remote]) => !byRemote.has(remote));
  if (fresh.length) {
    await db.libraryMaterial.createMany({
      data: fresh.map(([remote, v]) => ({ maker: m, ...v, mime: "image/jpeg", remote, width: 0, height: 0 })),
    });
  }
  const changed = known.filter((k) => {
    // SAFETY: la requête ne lit que les matières avec une adresse distante.
    const v = wanted.get(k.remote as string)!;
    return k.maker !== m || k.collection !== v.collection || k.colour !== v.colour;
  });
  if (changed.length) {
    // SAFETY: la requête ne lit que les matières avec une adresse distante.
    await db.$transaction(changed.map((k) => db.libraryMaterial.update({ where: { id: k.id }, data: { maker: m, ...wanted.get(k.remote as string)! } })));
  }
  return wanted.size;
}

export async function existingLibrary(ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await db.libraryMaterial.findMany({ where: { id: { in: ids } }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

const KVADRAT_PACK = "https://kvadrat-downloadcenter.azurewebsites.net/api/downloadcenter/downloadimages/";

/**
 * Pack d'images basse résolution d'un produit Kvadrat, tel que la fiche
 * publique le propose. Les photos dont le nom porte un coloris entrent dans
 * la bibliothèque ; les photos d'ambiance sont laissées de côté.
 */
/** Coloris Kvadrat déjà importés pour cette collection. */
export function kvadratAlready(collection: string) {
  return db.libraryMaterial.count({ where: { maker: "Kvadrat", collection } });
}

export async function importKvadratProduct(product: string, collection: string, dry = false) {
  const { isZipImage, mimeOf } = await import("../domain/zip");
  const { default: JSZip } = await import("jszip");
  const { kvadratColour } = await import("../domain/library");
  const r = await fetch(`${KVADRAT_PACK}${product}?culture=en&lowResolution=true`, {
    headers: { "User-Agent": "MikadoDecoPro/1.0 (bibliotheque de matieres)" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw Error(`Kvadrat répond ${r.status} pour le produit ${product}.`);
  const buf = await r.arrayBuffer();
  // Le serveur traite le catalogue complet, une photo à la fois. Une
  // simulation ne doit jamais décompresser les photos.
  const archive = await JSZip.loadAsync(buf);
  const images = archive.filter((name, entry) => !entry.dir && isZipImage(name));
  const report = { product, collection, bytes: buf.byteLength, images: images.length, imported: 0, skipped: new Array<string>(), names: images.slice(0, 12).map((e) => e.name) };
  if (dry) return report;
  for (const e of images) {
    const name = e.name.split("/").pop() || e.name;
    const colour = kvadratColour(e.name, product);
    if (!colour) {
      report.skipped.push(`${name} (sans coloris)`);
      continue;
    }
    const data = await e.async("uint8array");
    if (!data.length || data.length > LIBRARY_MAX_BYTES) {
      report.skipped.push(`${name} (trop lourde)`);
      continue;
    }
    try {
      await addLibrary({ maker: "Kvadrat", collection, colour, file: new File([Uint8Array.from(data)], name, { type: mimeOf(name) }) });
      report.imported++;
    } catch (err) {
      report.skipped.push(`${name} (${err instanceof Error ? err.message : "erreur"})`);
    }
  }
  return report;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function importDedarBatch(from: number, count: number) {
  const slugs = await dedarSlugs();
  const part = slugs.slice(from, from + count);
  const done: { product: string; collection?: string; imported?: number; error?: string }[] = [];
  for (const slug of part) {
    await pause(1000);
    try {
      const r = await importDedarProduct(slug);
      done.push({ product: slug, collection: r.collection, imported: r.imported });
    } catch (e) {
      done.push({ product: slug, error: e instanceof Error ? e.message : "erreur" });
    }
  }
  const imported = done.reduce((n, d) => n + (d.imported || 0), 0);
  return { total: slugs.length, from, next: from + part.length < slugs.length ? from + part.length : null, imported, done };
}
const UA = { "User-Agent": "MikadoDecoPro/1.0 (bibliotheque de matieres)" };

export async function dedarSlugs() {
  const { DEDAR_SITE, dedarProductSlugs } = await import("../domain/dedar");
  const r = await fetch(`${DEDAR_SITE}/__sitemap__/products.xml`, { headers: UA, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw Error(`Dedar répond ${r.status} pour le plan du site.`);
  return dedarProductSlugs(await r.text());
}

export async function importDedarProduct(slug: string, dry = false) {
  const { DEDAR_SITE, dedarAllSwatches, dedarCollection, dedarPayloadTrace } = await import("../domain/dedar");
  const r = await fetch(`${DEDAR_SITE}/products/${slug}/`, { headers: UA, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw Error(`Dedar répond ${r.status} pour ${slug}.`);
  const html = await r.text();
  const swatches = dedarAllSwatches(html, slug);
  let collection = dedarCollection(swatches, slug);
  // Papier peint et tissu portent parfois le même nom : on les distingue.
  if (/-wall(-|$)/.test(slug) && !/wall/i.test(collection)) collection += " Wall";
  const report = { product: slug, collection, swatches: swatches.length, imported: 0, skipped: new Array<string>(), sample: swatches.slice(0, 5) };
  if (dry) {
    const ids = [...new Set(html.match(/bc-swatch-\d+-[a-f0-9]+/g) || [])];
    const known = new Set(swatches.map((s) => s.src.match(/bc-swatch-\d+-[a-f0-9]+/)?.[0]));
    const other = ids.find((id) => !known.has(id));
    let trace: ReturnType<typeof dedarPayloadTrace> | string | null = null;
    try {
      trace = other ? dedarPayloadTrace(html, other) : null;
    } catch (e) {
      trace = String(e);
    }
    const probe = swatches[0] ? await remoteImage(swatches[0].image || swatches[0].src) : null;
    const size = probe ? imageSize(probe.data, probe.mime) : null;
    return { ...report, probe: probe ? { mime: probe.mime, bytes: probe.data.length, size } : null, colourNames: swatches.slice(0, 5).map((s) => s.tint || null), colours: swatches.map((s) => s.colour), allSwatchIds: ids.length, missing: other || null, trace };
  }
  for (const s of swatches) {
    try {
      const colour = s.tint ? `${s.colour} ${s.tint}` : s.colour;
      await addRemoteLibrary({ maker: "Dedar", collection, colour, remote: s.image || s.src, previous: s.src });
      report.imported++;
    } catch (err) {
      report.skipped.push(`${s.colour} (${err instanceof Error ? err.message : "erreur"})`);
    }
  }
  return report;
}

export async function importRubelliProduct(slug: string, dry = false) {
  const { RUBELLI_SITE, rubelliColours, rubelliReplaced } = await import("../domain/rubelli");
  const r = await fetch(`${RUBELLI_SITE}/en/${slug}`, { headers: UA, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw Error(`Rubelli répond ${r.status} pour ${slug}.`);
  const html = await r.text();
  if (rubelliReplaced(html)) return { product: slug, replaced: true, colours: 0, imported: 0, skipped: new Array<string>() };
  const colours = rubelliColours(html);
  const report = { product: slug, collection: colours[0]?.collection || "", colours: colours.length, imported: 0, skipped: new Array<string>() };
  if (dry) {
    const probe = colours[0] ? await remoteImage(colours[0].image) : null;
    return { ...report, sample: colours.slice(0, 5), probe: probe ? { mime: probe.mime, bytes: probe.data.length, size: imageSize(probe.data, probe.mime) } : null };
  }
  for (const c of colours) {
    try {
      await addRemoteLibrary({ maker: "Rubelli", collection: c.collection, colour: c.colour, remote: c.image });
      report.imported++;
    } catch (err) {
      report.skipped.push(`${c.colour} (${err instanceof Error ? err.message : "erreur"})`);
    }
  }
  return report;
}

export async function importRubelliPage(page: number, dry = false) {
  const { RUBELLI_SITE, rubelliListing } = await import("../domain/rubelli");
  const r = await fetch(`${RUBELLI_SITE}/en/textiles?p=${page}`, { headers: UA, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw Error(`Rubelli répond ${r.status} pour la page ${page}.`);
  const slugs = rubelliListing(await r.text());
  if (dry) return { page, products: slugs };
  const done: unknown[] = [];
  let imported = 0;
  for (const slug of slugs) {
    await pause(1000);
    try {
      const rep = await importRubelliProduct(slug);
      imported += rep.imported;
      const entry: ImportEntry = {
        product: slug,
        collection: "collection" in rep ? rep.collection : undefined,
        imported: rep.imported,
      };
      if ("replaced" in rep) entry.replaced = true;
      done.push(entry);
    } catch (e) {
      done.push({ product: slug, error: e instanceof Error ? e.message : "erreur" });
    }
  }
  return { page, products: slugs.length, imported, done };
}

export async function importDesignersGuild(kind: DgKind, from: number, count: number, dry = false) {
  const { DG_SITE, dgCards, dgColours } = await import("../domain/designersguild");
  const r = await fetch(`${DG_SITE}/${kind}`, { headers: UA, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw Error(`Designers Guild répond ${r.status}.`);
  const colours = dgColours(dgCards(await r.text()));
  const part = colours.slice(from, from + count);
  const report = { kind, total: colours.length, from, next: from + part.length < colours.length ? from + part.length : null, imported: 0, skipped: new Array<string>() };
  if (dry) {
    const probe = part[0] ? await remoteImage(part[0].image) : null;
    return { ...report, sample: part.slice(0, 8), probe: probe ? { mime: probe.mime, bytes: probe.data.length, size: imageSize(probe.data, probe.mime) } : null };
  }
  for (const c of part) {
    try {
      await addRemoteLibrary({ maker: "Designers Guild", collection: kind === "wallpaper" ? `${c.collection} Wall` : c.collection, colour: c.colour, remote: c.image });
      report.imported++;
    } catch (err) {
      report.skipped.push(`${c.collection} ${c.colour} (${err instanceof Error ? err.message : "erreur"})`);
    }
  }
  return report;
}

export async function importElitis(from: number, count: number, dry = false) {
  const { ELITIS_API, elitisCollections, elitisColours } = await import("../domain/elitis");
  const get = async (path: string) => {
    const r = await fetch(ELITIS_API + path, { headers: { ...UA, Accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw Error(`Élitis répond ${r.status}.`);
    return r.json();
  };
  const collections = elitisCollections(await get("/shop-api/taxons"));
  const part = collections.slice(from, from + count);
  const report = { total: collections.length, from, next: from + part.length < collections.length ? from + part.length : null, imported: 0, skipped: new Array<string>() };
  const read = async (c: (typeof part)[number]) => {
    const colours = [];
    for (let page = 1; page <= 30; page++) {
      const json = await get(`/shop-api/taxon-products/by-slug/${c.slug}?limit=100&page=${page}`);
      colours.push(...elitisColours(json));
      if (page >= Number(json?.pages || 1)) break;
    }
    return colours;
  };
  if (dry) {
    const c = part[0];
    const colours = c ? await read(c) : [];
    const probe = colours[0] ? await remoteImage(colours[0].image) : null;
    return { ...report, collections: part, first: c && { ...c, count: colours.length, sample: colours.slice(0, 6) }, probe: probe ? { mime: probe.mime, bytes: probe.data.length, size: imageSize(probe.data, probe.mime) } : null };
  }
  for (let i = 0; i < part.length; i += 4) {
    await Promise.all(
      part.slice(i, i + 4).map(async (c) => {
        try {
          const colours = await read(c);
          report.imported += await addRemoteLibraryBatch("Élitis", colours.map((k) => ({ collection: c.name, colour: k.colour, remote: k.image })));
        } catch (err) {
          report.skipped.push(`${c.name} (${err instanceof Error ? err.message : "erreur"})`);
        }
      }),
    );
  }
  return report;
}

export async function elitisMissing() {
  const { ELITIS_API, elitisCollections } = await import("../domain/elitis");
  const r = await fetch(`${ELITIS_API}/shop-api/taxons`, { headers: { ...UA, Accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw Error(`Élitis répond ${r.status}.`);
  const collections = elitisCollections(await r.json());
  const rows = await db.libraryMaterial.groupBy({ by: ["collection"], where: { maker: "Élitis" }, _count: true });
  const have = new Set(rows.map((x) => x.collection));
  const missing = collections.map((c, i) => ({ i, name: c.name })).filter((c) => !have.has(c.name));
  return { total: collections.length, colours: rows.reduce((n, x) => n + x._count, 0), collections: rows.length, missing };
}
