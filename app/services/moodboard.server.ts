import type { Received } from "../domain/form-value";
import { getUpload } from "./mood-image.server";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import inter400 from "../../public/fonts/inter-400.woff2?inline";
import inter700 from "../../public/fonts/inter-700.woff2?inline";
import journalCss from "../styles/journal-diaporama.css?raw";
import jetonsCss from "../styles/jetons.css?raw";
import db, { lockQuote } from "../db.server";
import { moodRevision as revisionOf } from "./project-journal.server";
import {
  addJournalSlides,
  journalDocx,
  journalHtml,
  type JournalExport,
} from "./project-journal-export.server";
import { quoteSchema, quoteSections, type QuoteState } from "../domain/quote";
import {
  BOARD_RATIO,
  frameRatio,
  isDark,
  materialCaption,
  sized,
  sourceRatio,
  sourceRef,
  TEXT_STYLES,
  type Board,
  type BoardSection,
  type MaterialItem,
  type PaletteItem,
  type PhotoItem,
  uploadId,
  visibleCrop,
  WHOLE_PROJECT,
} from "../domain/moodboard";
import { moodSchema } from "../domain/moodboard-schema";
import { BoardView } from "../components/moodboard/BoardView";
import { TEXTURE_SOURCE } from "../domain/materials";
import { LIBRARY_SOURCE } from "../domain/library";
import { getLibraryImageSized } from "./library.server";
import { demoProducts } from "./catalog.server";
import { ownerScope, ownerWhere, type Context } from "./context.server";
import { gql, type Admin } from "./shopify-api.server";
import { launchBrowser } from "./pdf.server";
import { imageSize } from "./image-size";
import { jeton } from "../design/jetons";

export { imageSize, getUpload };

export { MAX_UPLOADS } from "../domain/moodboard";

export { addUpload, MAX_UPLOAD } from "./mood-image.server";

/** Ligne du devis et le rôle de sa photo sur la planche. */
type TaggedLine<L> = { line: L; tag: PaletteItem["tag"] };

/** Le filtre d'accès s'applique à la lecture du devis, avant celle des planches et photos. */
export async function getMoodQuote(c: Context, id: number) {
  if (!Number.isSafeInteger(id) || id < 1)
    throw new Response("Devis introuvable", { status: 404 });

  const q = await db.quote.findFirst({
    where: { id, shop: c.shop, ...ownerWhere(ownerScope(c)) },
    select: { state: true, number: true, createdAt: true, status: true, ownerId: true },
  });

  if (!q) throw new Response("Devis introuvable", { status: 404 });

  return q;
}

function snapshot(row: { state: string } | null) {
  if (!row) return { boards: [], revision: revisionOf("") };
  const parsed = moodSchema.safeParse(JSON.parse(row.state));
  return { boards: parsed.success ? parsed.data.boards : [], revision: revisionOf(row.state) };
}

export async function getMood(quoteId: number) {
  return snapshot(await db.moodBoard.findUnique({ where: { quoteId }, select: { state: true } }));
}

export async function saveMood(quoteId: number, raw: Received, revision: string) {
  const state = moodSchema.parse(raw);
  const json = JSON.stringify(state);
  return db.$transaction(async (tx) => {
    // Le verrou du devis couvre aussi les deux premières ouvertures, quand
    // aucune ligne MoodBoard n'existe encore.
    await lockQuote(tx, quoteId);
    const row = await tx.moodBoard.findUnique({ where: { quoteId } });
    if (row?.state === json) return { ok: true, revision: revisionOf(json) };
    if (revision !== revisionOf(row?.state ?? "")) return { ok: false, ...snapshot(row) };
    const uploads = new Set(
      (await tx.moodImage.findMany({ where: { quoteId }, select: { id: true } })).map((i) => i.id),
    );
    for (const b of state.boards)
      for (const i of b.itemsBackToFront) {
        const upload = i.kind === "photo" || i.kind === "material" ? uploadId(i.src) : null;
        if (upload !== null && !uploads.has(upload)) throw Error("Une photo ajoutée n'est plus disponible.");
      }
    await tx.moodBoard.upsert({
      where: { quoteId },
      create: { quoteId, state: json },
      update: { state: json },
    });
    return { ok: true, revision: revisionOf(json) };
  });
}

export async function listUploads(quoteId: number) {
  return db.moodImage.findMany({
    where: { quoteId },
    select: { id: true, name: true, width: true, height: true },
    orderBy: { createdAt: "asc" },
  });
}

export async function deleteUpload(quoteId: number, id: string) {
  const src = `upload:${id}`;
  const uses = (i: Board["itemsBackToFront"][number]) =>
    (i.kind === "photo" || i.kind === "material") && i.src === src;
  await db.$transaction(async (tx) => {
    await lockQuote(tx, quoteId);
    await tx.moodImage.deleteMany({ where: { quoteId, id } });
    const { boards } = snapshot(await tx.moodBoard.findUnique({ where: { quoteId } }));
    if (!boards.some((b) => b.itemsBackToFront.some(uses))) return;
    const state = JSON.stringify({
      boards: boards.map((b) => ({
        ...b,
        itemsBackToFront: b.itemsBackToFront.filter((i) => !uses(i)),
      })),
    });
    await tx.moodBoard.update({ where: { quoteId }, data: { state } });
  });
}

type Swatch = { name: string; image: string; color: string; maker: string };
type PhotoSize = { url: string; width: number | null; height: number | null };

async function productPhotos(admin: Admin | null, variantIds: string[]) {
  const out = new Map<string, { photos: { url: string; alt: string }[]; swatches: Swatch[] }>();
  const ratios = new Map<string, number>();
  if (!admin) {
    // Démonstration : les finitions deviennent des pastilles de couleur.
    const tones = [jeton("--couleur-b9a68a"), jeton("--couleur-6f7d72"), jeton("--couleur-3e4247"), jeton("--couleur-c8b9a6")];
    for (const p of demoProducts) {
      // Les devis de démo n’ont pas d’identifiant de variante. Leur catalogue
      // fournit des vignettes carrées de 800 × 800, retrouvées par leur URL.
      for (const photo of p.images) ratios.set(photo.url, 1);
      for (const v of p.productVariants)
        if (variantIds.includes(v.id))
          out.set(v.id, {
            photos: p.images,
            swatches: p.productVariants.map((x, n) => ({
              name: `${p.title}, ${x.title}`,
              image: "",
              color: tones[n % tones.length],
              maker: p.vendor,
            })),
          });
    }
    return { ambiance: out, ratios };
  }
  for (let start = 0; start < variantIds.length; start += 100) {
    const data = await gql<{
      nodes: ({
        id: string;
        image: PhotoSize | null;
        product: {
          title: string;
          vendor: string;
          media: { nodes: { image?: (PhotoSize & { altText: string | null }) | null }[] };
          options: {
            name: string;
            optionValues: {
              name: string;
              swatch: { color: string | null; image: { image: { url: string } | null } | null } | null;
            }[];
          }[];
        };
      } | null)[];
    }>(
      admin,
      `query MoodPhotos($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on ProductVariant {
            id
            image { url width height }
            product {
              title vendor
              media(first: 10) { nodes { ... on MediaImage { image { url altText width height } } } }
              options { name optionValues { name swatch { color image { image { url } } } } }
            }
          }
        }
      }`,
      { ids: variantIds.slice(start, start + 100) },
    ).catch(() => ({ nodes: [] }));
    for (const n of data.nodes)
      if (n?.product) {
        // La variante choisie peut avoir sa propre photo, absente des dix premières.
        const photos = n.product.media.nodes.map((m) => m.image);
        for (const image of [n.image, ...photos])
          if (image?.width && image.height) ratios.set(image.url, image.width / image.height);
        out.set(n.id, {
          photos: photos.flatMap((image) =>
            image?.url ? [{ url: image.url, alt: image.altText || n.product.title }] : [],
          ),
          swatches: n.product.options.flatMap((o) =>
            o.optionValues
              .filter((v) => v.swatch?.image?.image?.url || v.swatch?.color)
              .map((v) => ({
                name: v.name,
                image: v.swatch?.image?.image?.url || "",
                color: /^#[0-9a-f]{6}$/i.test(v.swatch?.color || "") ? v.swatch!.color! : "",
                maker: n.product.vendor,
              }))
              .filter((v) => v.image || v.color),
          ),
        });
      }
  }
  return { ambiance: out, ratios };
}

/** Mêmes règles pour chaque pièce et pour la vue « Tout le projet ». */
function palette() {
  const photos: PaletteItem[] = [];
  const finishes: PaletteItem[] = [];
  const seen = new Set<string>();

  const addPhoto = (photo: PaletteItem) => {
    if (!photo.src) return;

    // Garder le rôle de la première occurrence, quelle que soit la taille demandée.
    const key = photo.src.split("?", 1)[0];

    if (seen.has(key)) return;

    seen.add(key);
    photos.push(photo);
  };

  const addFinish = (finish: PaletteItem) => {
    if (
      finishes.length < 40 &&
      !finishes.some((f) => f.alt === finish.alt && f.maker === finish.maker)
    )
      finishes.push(finish);
  };

  return { photos, finishes, addPhoto, addFinish };
}

export async function projectInspirationPhotos(c: Context, quoteId: number): Promise<PaletteItem[]> {
  if (!c.user?.id || c.user.role !== "architect") return [];

  const photos = await db.inspiration.findMany({
    where: {
      userId: c.user.id, shop: c.shop, quoteId,
      quote: { is: { shop: c.shop, ...ownerWhere(ownerScope(c)) } },
    },
    select: { image: true, alt: true },
    orderBy: { createdAt: "desc" },
  });

  return photos.map(({ image, alt }) => ({ src: image, alt, tag: "ambiance" }));
}

export async function boardSections(
  state: QuoteState,
  admin: Admin | null,
  inspirations: PaletteItem[] = [],
): Promise<BoardSection[]> {
  const sections = quoteSections(state, { empty: inspirations.length > 0 });
  if (!sections.length && inspirations.length)
    sections.push({ id: "inspirations", title: "Inspirations", groups: [] });
  const variantIds = [
    ...new Set(
      state.groups
        .flatMap((g) => g.items.flatMap((i) => (i.parts?.length ? i.parts : [i])))
        .concat(state.extras)
        .map((l) => l.variantId)
        .filter((id): id is string => !!id),
    ),
  ];
  const { ambiance, ratios } = await productPhotos(admin, variantIds);
  const result = sections.map((section) => {
    const { photos, finishes, addPhoto, addFinish } = palette();
    const groupIds = new Set(section.groups.map((g) => g.id));
    const lines = section.groups.flatMap((g) =>
      g.items.flatMap((i) =>
        (i.parts?.length ? i.parts : [i]).map((line): TaggedLine<typeof line> => ({
          line,
          tag: i.id === g.selected ? "produit" : "alternative",
        })),
      ),
    );
    for (const e of state.extras)
      if (e.parent && groupIds.has(e.parent)) lines.push({ line: e, tag: "option" });
    for (const { line, tag } of lines) {
      // Une autre version ou un recadrage de cette photo peut avoir changé de format.
      addPhoto({ src: line.image, alt: line.name, tag, ratio: ratios.get(line.image) });
    }

    // Une image enregistrée pour le projet est disponible dans chaque pièce.
    // Les produits conservent leur priorité dans la mise en page automatique.
    inspirations.forEach(addPhoto);

    for (const { line } of lines) {
      const product = line.variantId && ambiance.get(line.variantId);

      if (!product) continue;

      for (const a of product.photos)
        addPhoto({ src: a.url, alt: a.alt, tag: "ambiance" });

      for (const f of product.swatches)
        addFinish({ src: f.image, alt: f.name, tag: "finition", maker: f.maker, color: f.color || undefined });
    }

    return { key: section.id, title: section.title, photos, finishes };
  });

  if (result.length > 1) {
    const { photos, finishes, addPhoto, addFinish } = palette();

    for (const section of result) {
      section.photos.forEach(addPhoto);
      section.finishes.forEach(addFinish);
    }

    result.unshift({ key: WHOLE_PROJECT, title: "Tout le projet", photos, finishes });
  }

  return result;
}

export async function quoteState(quoteState: string) {
  return quoteSchema.parse(JSON.parse(quoteState));
}

async function embed(quoteId: number, src: string, width: number) {
  if (src.startsWith("data:image/svg+xml")) {
    const svg = src.includes(";base64,")
      ? Buffer.from(src.split(",")[1], "base64")
      : Buffer.from(decodeURIComponent(src.slice(src.indexOf(",") + 1)));
    return { mime: "image/svg+xml", data: svg };
  }
  const ref = sourceRef(src);
  if (ref?.kind === "upload") {
    const img = await getUpload(quoteId, ref.id);
    return img ? { mime: img.mime, data: Buffer.from(img.data) } : null;
  }
  if (LIBRARY_SOURCE.test(src)) {
    const img = await getLibraryImageSized(ref!.id, 1600);
    return img ? { mime: img.mime, data: Buffer.from(img.data) } : null;
  }
  const u = new URL(TEXTURE_SOURCE.test(src) ? src : sized(src, width));
  if (u.protocol !== "https:" || !(u.hostname === "cdn.shopify.com" || TEXTURE_SOURCE.test(src))) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const r = await fetch(u, { signal: controller.signal });
    const mime = r.headers.get("content-type")?.split(";")[0] || "";
    if (!r.ok || !mime.startsWith("image/")) return null;
    const data = Buffer.from(await r.arrayBuffer());
    return data.length > 20_000_000 ? null : { mime, data };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function embedAll(quoteId: number, boards: Board[], width: number) {
  const srcs = [
    ...new Set(boards.flatMap((b) => b.itemsBackToFront.flatMap((i) => (i.kind === "photo" || i.kind === "material" ? [i.src] : [])))),
  ];
  const out = new Map<string, { mime: string; data: Buffer }>();
  for (let start = 0; start < srcs.length; start += 6)
    await Promise.all(
      srcs.slice(start, start + 6).map(async (src) => {
        const e = await embed(quoteId, src, width);
        if (e) out.set(src, e);
      }),
    );
  return out;
}

const dataUrl = (e: { mime: string; data: Buffer }) =>
  `data:${e.mime};base64,${e.data.toString("base64")}`;

const FONT_CSS = `@font-face{font-family:"Inter";font-weight:${jeton("--graisse-400")};src:url(${inter400}) format("woff2")}`;
const JOURNAL_CSS = `@font-face{font-family:"Inter";font-weight:${jeton("--graisse-700")};src:url(${inter700}) format("woff2")}
${jetonsCss}${journalCss}
.mbe-journal-table tbody tr{height:var(--taille-140)}
.mbe-journal-table tbody :is(td,th){vertical-align:middle}`;

async function boardsHtml(
  quoteId: number,
  boards: Board[],
  { journal, archive }: { journal?: JournalExport; archive?: boolean } = {},
) {
  const images = await embedAll(quoteId, boards, 2400);
  const intro = journalHtml(journal);
  const markup = boards
    .map((board) =>
      renderToStaticMarkup(
        createElement(
          "section",
          { className: "page" },
          createElement(BoardView, {
            board,
            resolve: (src) => {
              const e = images.get(src);
              if (!e && archive) throw Error("Photo introuvable.");
              return e ? dataUrl(e) : "";
            },
            font: "Inter, Arial, sans-serif",
          }),
        ),
      ),
    )
    .join("");
  return `<!doctype html><html lang="${journal?.lang ?? "fr"}"><head><meta charset="utf-8"><style>${FONT_CSS}
${intro ? JOURNAL_CSS : ""}
@page{size:${jeton("--taille-1920")} ${jeton("--taille-1080")};margin:0}
*{box-sizing:border-box}html,body{margin:0;padding:0}
.page{width:${jeton("--taille-1920")};height:${jeton("--taille-1080")};overflow:hidden;break-after:page}
.page:last-child{break-after:auto}
</style></head><body>${intro}${markup}</body></html>`;
}

async function withPage<T>(html: string, fn: (page: import("playwright").Page) => Promise<T>, scale = 1) {
  const browser = await launchBrowser();
  const deadline = setTimeout(() => void browser.close().catch(() => {}), 50000);
  try {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: scale,
    });
    await page.route("**/*", (route) => route.abort());
    await page.setContent(html, { waitUntil: "load", timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    return await fn(page);
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

export async function moodPdf(quoteId: number, boards: Board[], journal?: JournalExport) {
  const html = await boardsHtml(quoteId, boards, { journal });
  return withPage(html, async (page) => {
    if (journal?.entries.length)
      await page.evaluate(() => {
        // De longues références peuvent imposer davantage de retours à la ligne.
        for (const table of document.querySelectorAll<HTMLElement>(".mbe-journal-table table")) {
          const sheet = table.closest(".page");
          if (sheet && sheet.scrollHeight > sheet.clientHeight) table.style.fontSize = "var(--texte-16)";
        }
      });
    return page.pdf({ width: jeton("--taille-1920"), height: jeton("--taille-1080"), printBackground: true, pageRanges: "" });
  });
}

export function moodImages(quoteId: number, boards: Board[], scale = 1) {
  return captureBoards(quoteId, boards, scale, "png");
}

/** Une étape doit rester complète même si une photo change ou disparaît ensuite. */
export function journalImages(quoteId: number, boards: Board[]): Promise<Buffer[]> {
  return captureBoards(quoteId, boards, 1, "jpeg");
}

async function captureBoards(quoteId: number, boards: Board[], scale: number, format: "png" | "jpeg") {
  const archive = format === "jpeg";
  const out: Buffer[] = [];
  const browser = await launchBrowser();
  const deadline = setTimeout(() => void browser.close().catch(() => {}), 55000);
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
    await page.route("**/*", (route) => route.abort());
    for (const board of boards) {
      await page.setContent(await boardsHtml(quoteId, [board], { archive }), { waitUntil: "load", timeout: 20000 });
      await page.evaluate(() => document.fonts.ready);
      if (archive)
        await page.evaluate(async () => {
          for (const image of document.images) await image.decode();
        });
      out.push(await page.screenshot({
        type: format,
        quality: archive ? 92 : undefined,
        clip: { x: 0, y: 0, width: 1920, height: 1080 },
      }));
    }
    return out;
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function moodDocx(
  quoteId: number,
  boards: { board: Board; title: string }[],
  project: string,
  journal?: JournalExport,
) {
  const { default: JSZip } = await import("jszip");
  const images = await moodImages(quoteId, boards.map((b) => b.board));
  const pageW = 16838,
    pageH = 11906,
    margin = 720;
  const cx = (pageW - 2 * margin) * 635,
    cy = Math.round(cx / BOARD_RATIO);
  const intro = journalDocx(journal, pageW - 2 * margin);
  const body = intro + boards
    .map(({ title }, i) => {
      const n = i + 1;
      const heading = `<w:p><w:pPr>${i || intro ? '<w:pageBreakBefore/>' : ""}<w:spacing w:after="160"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Inter" w:hAnsi="Inter" w:cs="Arial"/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">${xml(title || project)}</w:t></w:r></w:p>`;
      const picture = `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Planche ${n}" descr="${xml(title)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="planche-${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
      return heading + picture;
    })
    .join("");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}<w:sectPr><w:pgSz w:w="${pageW}" w:h="${pageH}" w:orient="landscape"/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const zip = new JSZip();
  // Sans entrées de dossier : Word est strict sur le contenu du paquet.
  const put = (path: string, data: string | Buffer) => zip.file(path, data, { createFolders: false });
  put(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
  );
  put(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  put(
    "docProps/core.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(project)}</dc:title><dc:creator>Mikado Deco</dc:creator></cp:coreProperties>`,
  );
  put(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${images
      .map((_, i) => `<Relationship Id="img${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/planche-${i + 1}.png"/>`)
      .join("")}</Relationships>`,
  );
  put("word/document.xml", document);
  images.forEach((png, i) => put(`word/media/planche-${i + 1}.png`, png));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export async function moodPng(quoteId: number, board: Board) {
  const html = await boardsHtml(quoteId, [board]);
  return withPage(
    html,
    (page) => page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1920, height: 1080 } }),
    2,
  );
}

type Box = { x: number; y: number; w: number; h: number };

function croppedImage(item: PhotoItem | MaterialItem, box: Box) {
  const c = visibleCrop(item.crop, frameRatio(item), sourceRatio(item));
  const w = box.w / c.w,
    h = box.h / c.h;
  return {
    x: box.x,
    y: box.y,
    w,
    h,
    sizing: { type: "crop" as const, x: c.x * w, y: c.y * h, w: box.w, h: box.h },
  };
}

function addMaterialCaption(
  slide: import("pptxgenjs").default.Slide,
  item: MaterialItem,
  box: Box,
  background: string,
  pt: (cqw: number) => number,
) {
  const caption = materialCaption(item);
  const dark = isDark(background);
  const lines = [
    ...(item.name ? [{ text: item.name, options: { color: dark ? "FFFFFF" : "16181A", breakLine: !!caption } }] : []),
    ...(caption ? [{ text: caption, options: { color: dark ? "D6D3CC" : "5F5D58" } }] : []),
  ];
  if (lines.length)
    slide.addText(lines, {
      x: box.x,
      y: box.y + box.h + 0.03,
      w: Math.max(box.w, 1.9),
      h: 0.45,
      fontFace: "Inter",
      fontSize: pt(TEXT_STYLES.small.sizePctOfBoardWidth),
      margin: 0,
      valign: "top",
    });
}

export async function moodPptx(
  quoteId: number,
  boards: { board: Board; title: string }[],
  project: string,
  journal?: JournalExport,
) {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = project;
  pptx.company = "Mikado Deco";
  addJournalSlides(pptx, journal);
  const W = 13.333,
    H = W / BOARD_RATIO;
  const pt = (cqw: number) => Math.round(((cqw * W) / 100) * 72 * 10) / 10;
  const images = await embedAll(quoteId, boards.map((b) => b.board), 1600);
  for (const { board } of boards) {
    const slide = pptx.addSlide();
    slide.background = { color: board.background.slice(1) };
    for (const item of board.itemsBackToFront) {
      const box = { x: item.x * W, y: item.y * H, w: item.w * W, h: item.h * H };
      if (item.kind === "photo") {
        const e = images.get(item.src);
        if (e && item.crop) slide.addImage({ ...croppedImage(item, box), data: dataUrl(e), altText: item.alt });
        else if (e) slide.addImage({ ...box, data: dataUrl(e), altText: item.alt });
      } else if (item.kind === "material" && item.crop) {
        const e = images.get(item.src);
        if (e) slide.addImage({ ...croppedImage(item, box), data: dataUrl(e), altText: item.name });
        addMaterialCaption(slide, item, box, board.background, pt);
      } else if (item.kind === "material") {
        const e = images.get(item.src);
        if (e)
          slide.addImage({
            x: box.x,
            y: box.y,
            w: item.ratio,
            h: 1,
            data: dataUrl(e),
            altText: item.name,
            sizing: { type: "cover", w: box.w, h: box.h },
          });
        addMaterialCaption(slide, item, box, board.background, pt);
      } else if (item.kind === "color") {
        slide.addShape("rect", {
          ...box,
          fill: { color: item.color.slice(1) },
          line: { color: "E6E4DF", width: 0.5 },
        });
        if (item.label)
          slide.addText(item.label, {
            x: box.x,
            y: box.y + box.h + 0.03,
            w: Math.max(box.w, 1.2),
            h: 0.3,
            fontFace: "Inter",
            fontSize: pt(TEXT_STYLES.small.sizePctOfBoardWidth),
            color: isDark(board.background) ? "D6D3CC" : "5F5D58",
            margin: 0,
            valign: "top",
          });
      } else {
        slide.addText(item.text, {
          ...box,
          fontFace: "Inter",
          fontSize: pt(TEXT_STYLES[item.style].sizePctOfBoardWidth),
          color: item.color.slice(1),
          align: item.align,
          valign: "top",
          margin: 0,
          lineSpacingMultiple: 1.1,
          fit: "none",
        });
      }
    }
  }
  const out = await pptx.write({ outputType: "nodebuffer" });
  // SAFETY: sharp renvoie un Buffer pour une sortie en mémoire.
  return out as Buffer;
}
