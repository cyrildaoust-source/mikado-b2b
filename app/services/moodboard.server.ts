import type { Received } from "../domain/form-value";
import { sniffImage } from "./firm.server";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import inter400 from "../../public/fonts/inter-400.woff2?inline";
import db from "../db.server";
import { quoteSchema, quoteSections, type QuoteState } from "../domain/quote";
import {
  BOARD_RATIO,
  frameRatio,
  isDark,
  materialCaption,
  MAX_UPLOADS,
  moodSchema,
  sized,
  sourceRatio,
  sourceRef,
  TEXT_STYLES,
  type Board,
  type BoardSection,
  type MaterialItem,
  type MoodState,
  type PaletteItem,
  type PhotoItem,
  uploadId,
  visibleCrop,
  WHOLE_PROJECT,
} from "../domain/moodboard";
import { BoardView } from "../components/moodboard/BoardView";
import { TEXTURE_SOURCE } from "../domain/materials";
import { LIBRARY_SOURCE } from "../domain/library";
import { getLibraryImageSized } from "./library.server";
import { demoProducts } from "./catalog.server";
import { gql, type Admin } from "./shopify-api.server";
import { launchBrowser } from "./pdf.server";
import { imageSize } from "./image-size";
import { KeyedError } from "../lib/keyed-error";
import { jeton } from "../design/jetons";
export { imageSize };

/** Ligne du devis et le rôle de sa photo sur la planche. */
type TaggedLine<L> = { line: L; tag: PaletteItem["tag"] };

/** Taille maximale d'une photo ajoutée, après redimensionnement dans le navigateur. */
export const MAX_UPLOAD = 3_000_000;
export { MAX_UPLOADS };
const MIMES = ["image/jpeg", "image/png", "image/webp"];

export async function getMood(quoteId: number): Promise<MoodState> {
  const row = await db.moodBoard.findUnique({ where: { quoteId } });
  if (!row) return { boards: [] };
  const parsed = moodSchema.safeParse(JSON.parse(row.state));
  return parsed.success ? parsed.data : { boards: [] };
}

export async function saveMood(quoteId: number, raw: Received) {
  const state = moodSchema.parse(raw);
  // Une photo ajoutée doit appartenir à ce devis.
  const uploads = new Set(
    (
      await db.moodImage.findMany({ where: { quoteId }, select: { id: true } })
    ).map((i) => i.id),
  );
  for (const b of state.boards)
    for (const i of b.items) {
      const upload = i.kind === "photo" || i.kind === "material" ? uploadId(i.src) : null;
      if (upload !== null && !uploads.has(upload)) throw Error("Une photo ajoutée n'est plus disponible.");
    }
  const json = JSON.stringify(state);
  await db.moodBoard.upsert({
    where: { quoteId },
    create: { quoteId, state: json },
    update: { state: json },
  });
}

export async function listUploads(quoteId: number) {
  return db.moodImage.findMany({
    where: { quoteId },
    select: { id: true, name: true, width: true, height: true },
    orderBy: { createdAt: "asc" },
  });
}

export async function addUpload(quoteId: number, file: File) {
  if (!MIMES.includes(file.type)) throw Error("Format accepté : JPEG, PNG ou WebP.");
  if (file.size > MAX_UPLOAD) throw Error("Photo trop lourde (3 Mo au plus).");
  if ((await db.moodImage.count({ where: { quoteId } })) >= MAX_UPLOADS)
    throw new KeyedError("{n} photos ajoutées au plus par devis.", { n: MAX_UPLOADS });
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Le type vient des octets, pas de ce que le navigateur annonce.
  const mime = sniffImage(bytes);
  const size = mime && MIMES.includes(mime) ? imageSize(bytes, mime) : null;
  if (!mime || !size) throw Error("Photo illisible.");
  return db.moodImage.create({
    data: {
      quoteId,
      mime,
      data: bytes,
      width: size.width,
      height: size.height,
      name: file.name.slice(0, 200),
    },
    select: { id: true, name: true, width: true, height: true },
  });
}

export async function deleteUpload(quoteId: number, id: string) {
  await db.moodImage.deleteMany({ where: { quoteId, id } });
  // Les planches ne gardent pas une photo supprimée.
  const mood = await getMood(quoteId);
  const src = `upload:${id}`;
  const uses = (i: (typeof mood.boards)[number]["items"][number]) =>
    (i.kind === "photo" || i.kind === "material") && i.src === src;
  if (mood.boards.some((b) => b.items.some(uses)))
    await saveMood(quoteId, {
      boards: mood.boards.map((b) => ({
        ...b,
        items: b.items.filter((i) => !uses(i)),
      })),
    });
}

export async function getUpload(quoteId: number, id: string) {
  return db.moodImage.findFirst({ where: { quoteId, id } });
}

/** Dimensions lues dans l'en-tête du fichier (JPEG, PNG, WebP). */

type Swatch = { name: string; image: string; color: string; maker: string };

/** Photos d'ambiance et pastilles de finition (tissus, bois…) des produits du devis, par variante. */
async function productPhotos(admin: Admin | null, variantIds: string[]) {
  const out = new Map<string, { photos: { url: string; alt: string }[]; swatches: Swatch[] }>();
  if (!variantIds.length) return out;
  if (!admin) {
    // Démonstration : les finitions deviennent des pastilles de couleur.
    const tones = [jeton("--couleur-b9a68a"), jeton("--couleur-6f7d72"), jeton("--couleur-3e4247"), jeton("--couleur-c8b9a6")];
    for (const p of demoProducts)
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
    return out;
  }
  for (let start = 0; start < variantIds.length; start += 100) {
    const data = await gql<{
      nodes: ({
        id: string;
        product: {
          title: string;
          vendor: string;
          media: { nodes: { image?: { url: string; altText: string | null } | null }[] };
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
      `query MoodPhotos($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id product { title vendor media(first: 10) { nodes { ... on MediaImage { image { url altText } } } } options { name optionValues { name swatch { color image { image { url } } } } } } } } }`,
      { ids: variantIds.slice(start, start + 100) },
    ).catch(() => ({ nodes: [] }));
    for (const n of data.nodes)
      if (n?.product)
        out.set(n.id, {
          photos: n.product.media.nodes
            .filter((m) => m.image?.url)
            .map((m) => ({ url: m.image!.url, alt: m.image!.altText || n.product.title })),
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
  return out;
}

const sameImage = (a: string, b: string) => a.split("?")[0] === b.split("?")[0];

/** Pièces du devis et photos proposées pour chacune. */
export async function boardSections(
  state: QuoteState,
  admin: Admin | null,
): Promise<BoardSection[]> {
  const sections = quoteSections(state);
  const variantIds = [
    ...new Set(
      state.groups
        .flatMap((g) => g.items.flatMap((i) => (i.parts?.length ? i.parts : [i])))
        .concat(state.extras)
        .map((l) => l.variantId)
        .filter((id): id is string => !!id),
    ),
  ];
  const ambiance = await productPhotos(admin, variantIds);
  const result = sections.map((section) => {
    const photos: PaletteItem[] = [];
    const add = (p: PaletteItem) => {
      if (p.src && !photos.some((x) => sameImage(x.src, p.src))) photos.push(p);
    };
    const groupIds = new Set(section.groups.map((g) => g.id));
    const lines = section.groups.flatMap((g) =>
      // Un lot montre les photos de ses produits.
      g.items.flatMap((i) =>
        (i.parts?.length ? i.parts : [i]).map((line): TaggedLine<typeof line> => ({
          line,
          tag: i.id === g.selected ? "produit" : "alternative",
        })),
      ),
    );
    for (const e of state.extras)
      if (e.parent && groupIds.has(e.parent)) lines.push({ line: e, tag: "option" });
    for (const { line, tag } of lines) add({ src: line.image, alt: line.name, tag });
    for (const { line } of lines)
      for (const a of (line.variantId && ambiance.get(line.variantId)?.photos) || [])
        add({ src: a.url, alt: a.alt, tag: "ambiance" });
    const finishes: PaletteItem[] = [];
    for (const { line } of lines)
      for (const f of (line.variantId && ambiance.get(line.variantId)?.swatches) || [])
        if (!finishes.some((x) => x.alt === f.name && x.maker === f.maker))
          finishes.push({ src: f.image, alt: f.name, tag: "finition", maker: f.maker, color: f.color || undefined });
    return { key: section.id, title: section.title, photos, finishes: finishes.slice(0, 40) };
  });
  if (result.length > 1)
    result.unshift({
      key: WHOLE_PROJECT,
      title: "Tout le projet",
      photos: result.flatMap((s) => s.photos).filter(
        (p, i, all) => all.findIndex((x) => sameImage(x.src, p.src)) === i,
      ),
      finishes: result
        .flatMap((s) => s.finishes)
        .filter((f, i, all) => all.findIndex((x) => x.alt === f.alt && x.maker === f.maker) === i)
        .slice(0, 40),
    });
  return result;
}

export async function quoteState(quoteState: string) {
  return quoteSchema.parse(JSON.parse(quoteState));
}

// ——— Exports ———

/** Photo en données intégrées : Shopify, texture CC0, démo, photo ajoutée ou bibliothèque Mikado. */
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
  // Hôtes admis : le CDN Shopify et les textures CC0 de Poly Haven.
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
    ...new Set(boards.flatMap((b) => b.items.flatMap((i) => (i.kind === "photo" || i.kind === "material" ? [i.src] : [])))),
  ];
  const out = new Map<string, { mime: string; data: Buffer }>();
  // Six téléchargements à la fois.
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

/** Planches en HTML autonome, une par page de 1920 × 1080. */
async function boardsHtml(quoteId: number, boards: Board[]) {
  const images = await embedAll(quoteId, boards, 2400);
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
              return e ? dataUrl(e) : "";
            },
            font: "Inter, Arial, sans-serif",
          }),
        ),
      ),
    )
    .join("");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${FONT_CSS}
@page{size:${jeton("--taille-1920")} ${jeton("--taille-1080")};margin:0}
*{box-sizing:border-box}html,body{margin:0;padding:0}
.page{width:${jeton("--taille-1920")};height:${jeton("--taille-1080")};overflow:hidden;break-after:page}
.page:last-child{break-after:auto}
</style></head><body>${markup}</body></html>`;
}

async function withPage<T>(html: string, fn: (page: import("playwright").Page) => Promise<T>, scale = 1) {
  const browser = await launchBrowser();
  const deadline = setTimeout(() => void browser.close().catch(() => {}), 50000);
  try {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: scale,
    });
    // Tout est intégré : aucune requête vers l'extérieur.
    await page.route("**/*", (route) => route.abort());
    await page.setContent(html, { waitUntil: "load", timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    return await fn(page);
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

export async function moodPdf(quoteId: number, boards: Board[]) {
  const html = await boardsHtml(quoteId, boards);
  return withPage(html, (page) =>
    page.pdf({ width: jeton("--taille-1920"), height: jeton("--taille-1080"), printBackground: true, pageRanges: "" }),
  );
}

/** Images des planches, une par page, dans un seul navigateur. */
export async function moodImages(quoteId: number, boards: Board[], scale = 1) {
  const out: Buffer[] = [];
  const browser = await launchBrowser();
  const deadline = setTimeout(() => void browser.close().catch(() => {}), 55000);
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
    await page.route("**/*", (route) => route.abort());
    for (const board of boards) {
      await page.setContent(await boardsHtml(quoteId, [board]), { waitUntil: "load", timeout: 20000 });
      await page.evaluate(() => document.fonts.ready);
      out.push(await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1920, height: 1080 } }));
    }
    return out;
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Word (Cyril, 09/12/2026) : un document A4 paysage, une page par planche,
 * avec le nom de la pièce au-dessus de l'image. S'ouvre dans Word, Pages et
 * Google Docs ; le texte autour se modifie librement.
 */
export async function moodDocx(
  quoteId: number,
  boards: { board: Board; title: string }[],
  project: string,
) {
  const { default: JSZip } = await import("jszip");
  const images = await moodImages(quoteId, boards.map((b) => b.board));
  // A4 paysage, marges de 1,27 cm ; l'image prend toute la largeur utile.
  const pageW = 16838,
    pageH = 11906,
    margin = 720;
  const cx = (pageW - 2 * margin) * 635,
    cy = Math.round(cx / BOARD_RATIO);
  const body = boards
    .map(({ title }, i) => {
      const n = i + 1;
      const heading = `<w:p><w:pPr>${i ? '<w:pageBreakBefore/>' : ""}<w:spacing w:after="160"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Inter" w:hAnsi="Inter" w:cs="Arial"/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">${xml(title || project)}</w:t></w:r></w:p>`;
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

/** Image HD d'une planche : 3840 × 2160 pixels. */
export async function moodPng(quoteId: number, board: Board) {
  const html = await boardsHtml(quoteId, [board]);
  return withPage(
    html,
    (page) => page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1920, height: 1080 } }),
    2,
  );
}

type Box = { x: number; y: number; w: number; h: number };

/**
 * Photo recadrée dans PowerPoint : l'image entière à l'échelle du cadre, la
 * diapositive n'en montre que la partie gardée (recadrage modifiable dans
 * PowerPoint, Keynote et Canva).
 */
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
      fontSize: pt(TEXT_STYLES.small.size),
      margin: 0,
      valign: "top",
    });
}

/** PowerPoint : une diapositive 16:9 par planche. Canva et Keynote l'ouvrent aussi. */
export async function moodPptx(
  quoteId: number,
  boards: { board: Board; title: string }[],
  project: string,
) {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13,333 × 7,5 pouces
  pptx.title = project;
  pptx.company = "Mikado Deco";
  const W = 13.333,
    H = W / BOARD_RATIO;
  const pt = (cqw: number) => Math.round(((cqw * W) / 100) * 72 * 10) / 10;
  const images = await embedAll(quoteId, boards.map((b) => b.board), 1600);
  for (const { board } of boards) {
    const slide = pptx.addSlide();
    slide.background = { color: board.background.slice(1) };
    for (const item of board.items) {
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
        // Recadré en carré comme à l'écran : l'image garde ses proportions, la
        // diapositive n'en montre que le cadre.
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
            fontSize: pt(TEXT_STYLES.small.size),
            color: "5F5D58",
            margin: 0,
            valign: "top",
          });
      } else {
        slide.addText(item.text, {
          ...box,
          fontFace: "Inter",
          fontSize: pt(TEXT_STYLES[item.style].size),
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
