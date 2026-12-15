// Présentations PDF d'un devis (Cyril, 10/12/2026) : inspiration, devis
// commercial personnalisé et fiche de commande fournisseur, rendues à la
// demande depuis une version enregistrée. Rien n'est conservé en base : la
// révision figée garde son PDF d'origine, intact.
import { withOrderAddress } from "../domain/order-address";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactElement } from "react";
import inter400 from "../../public/fonts/inter-400.woff2?inline";
import inter700 from "../../public/fonts/inter-700.woff2?inline";
import presentationsCss from "../styles/presentations.css?raw";
import jetonsCss from "../styles/jetons.css?raw";
import db from "../db.server";
import { getQuote } from "./quotes.server";
import { documentSeller } from "./seller.server";
import { launchBrowser } from "./browser.server";
import { documentChrome, documentCss } from "./pdf.server";
import { cssRegles } from "./regles.server";
import { getMood, moodImages } from "./moodboard.server";
import { quoteSchema, quoteSections, reference, type QuoteState } from "../domain/quote";
import type { Seller } from "../domain/seller";
import { projectPages, roomOf } from "../domain/moodboard";
import {
  DOCUMENT_MODELS,
  coverPhotos,
  type DocumentKind,
  type DocumentOptions,
} from "../domain/documents";
import { QuoteDocument } from "../components/QuoteDocument";
import { DocumentCover } from "../components/documents/DocumentCover";
import { InspirationDocument, type BoardImage } from "../components/documents/InspirationDocument";
import { SupplierDocument } from "../components/documents/SupplierDocument";
import { translate, type Lang } from "../i18n/core";
import { LIVE_DECISION_STATUS } from "../domain/quote-status";
import { jeton } from "../design/jetons";

const fonts = (css: string) =>
  css.replaceAll("/fonts/inter-400.woff2", inter400).replaceAll("/fonts/inter-700.woff2", inter700);
const PRESENTATIONS_CSS = fonts(jetonsCss + presentationsCss);

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Réponse d'image servie au navigateur de rendu à la place du CDN (essais hors réseau). */
/** Document à rendre : sa page HTML et les réglages du PDF. */
type RenderBody = { html: string; pdf: Parameters<import("playwright").Page["pdf"]>[0] };

export type Fulfill = (url: string) => Promise<{ body: Buffer; contentType: string } | null>;

export type DocumentSource = {
  state: QuoteState;
  seller: Seller | null;
  number: string;
  /** « R2 » ou « v7 », pour le nom de fichier. */
  fileVersion: string;
  /** « Version R2 » ou « Brouillon ». */
  versionLabel: string;
  /** Numéro de révision publiée, sinon null (brouillon). */
  revision: number | null;
  issuedAt: Date | null;
  published: boolean;
  quoteId: number;
};

/** Version enregistrée d'un devis, telle que le PDF la lit. */
export async function documentSource(shop: string, id: number, version: number): Promise<DocumentSource> {
  const q = await getQuote(shop, id);
  const r = await db.revision.findUnique({ where: { quoteId_version: { quoteId: id, version } } });
  if (!r) throw new Response("Version introuvable", { status: 404 });
  // Adresse donnée à la commande (13/12/2026) : documents de livraison et
  // bons fournisseurs la reprennent quand la révision n'en avait pas.
  const ordered = await db.quoteDecision.findFirst({
    where: { revisionId: r.id, status: LIVE_DECISION_STATUS, deliveryAddress: { not: null } },
    select: { deliveryAddress: true },
  });
  const state = withOrderAddress(quoteSchema.parse(JSON.parse(r.state)), ordered?.deliveryAddress);
  if (state.schemaVersion !== 2)
    throw new Response("Ancien devis : seul son PDF d’origine est disponible.", { status: 409 });
  const seller: Seller | null = r.documentMeta
    ? JSON.parse(r.documentMeta)
    : await documentSeller(q.ownerId).catch(() => null);
  return {
    state,
    seller,
    number: q.number || reference(id, q.createdAt),
    fileVersion: r.publishedNumber ? `R${r.publishedNumber}` : `v${version}`,
    versionLabel: r.publishedNumber ? `Version R${r.publishedNumber}` : "Brouillon",
    revision: r.publishedNumber || null,
    issuedAt: r.issuedAt,
    published: !!r.publishedNumber,
    quoteId: id,
  };
}

/** Planches non vides du mood board, dans l'ordre des pièces, en JPEG intégré. */
async function boardImages(quoteId: number, state: QuoteState): Promise<BoardImage[]> {
  const mood = await getMood(quoteId);
  const rooms = new Set(quoteSections(state).map((s) => s.id));
  const pages = projectPages(mood.boards, [...rooms]).filter((b) => b.items.length && rooms.has(roomOf(b)));
  if (!pages.length) return [];
  const shots = await moodImages(quoteId, pages, 1);
  const { default: sharp } = await import("sharp");
  return Promise.all(
    shots.map(async (png, i) => {
      const jpeg = await sharp(png).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
      return { room: roomOf(pages[i]), src: `data:image/jpeg;base64,${jpeg.toString("base64")}` };
    }),
  );
}

/** « Version R2 » ou « Brouillon », dans la langue du document. */
const versionIn = (src: DocumentSource, lang: Lang) =>
  src.revision ? translate(lang, "Version R{n}", { n: src.revision }) : translate(lang, "Brouillon");

const html = (css: string, body: ReactElement, page: string, lang: Lang = "fr") =>
  `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${css}@page{${page}}</style></head><body>${renderToStaticMarkup(body)}</body></html>`;

/** Pied de la présentation inspiration : projet et émetteur à gauche, page à droite. */
function deckChrome(src: DocumentSource) {
  const left = [src.state.project, src.seller?.name || "Mikado Deco"].flatMap((part) => (part ? [esc(part)] : [])).join(" · ");
  return {
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="font-family:${jeton("--police-9")};font-size:${jeton("--texte-7")};color:${jeton("--couleur-8d8a83")};width:100%;margin:0 ${jeton("--espace-16mm")};display:flex;justify-content:space-between;gap:${jeton("--espace-12")};letter-spacing:${jeton("--approche-0-04em")}"><span>${left}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
  };
}

async function render(
  pages: { html: string; pdf: Parameters<import("playwright").Page["pdf"]>[0] }[],
  fulfill?: Fulfill,
) {
  const browser = await launchBrowser();
  const deadline = setTimeout(() => void browser.close().catch(() => {}), 50000);
  try {
    const page = await browser.newPage();
    // Photos du CDN Shopify seulement ; tout le reste est intégré au document.
    await page.route("**/*", async (route) => {
      try {
        const u = new URL(route.request().url());
        if (u.protocol !== "https:" || u.hostname !== "cdn.shopify.com") return route.abort();
        if (!fulfill) return route.continue();
        const r = await fulfill(u.toString());
        return r ? route.fulfill({ body: r.body, contentType: r.contentType }) : route.abort();
      } catch {
        return route.abort();
      }
    });
    const parts: Uint8Array[] = [];
    for (const p of pages) {
      await page.setContent(p.html, { waitUntil: "networkidle", timeout: 25000 });
      await page.evaluate(() => document.fonts.ready);
      parts.push(await page.pdf({ printBackground: true, ...p.pdf }));
    }
    if (parts.length === 1) return Buffer.from(parts[0]);
    const { PDFDocument } = await import("pdf-lib");
    const out = await PDFDocument.create();
    for (const bytes of parts) {
      const doc = await PDFDocument.load(bytes);
      for (const pg of await out.copyPages(doc, doc.getPageIndices())) out.addPage(pg);
    }
    return Buffer.from(await out.save());
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

/** Le PDF d'une présentation, à partir d'une version déjà lue. */
export async function renderDocument(
  src: DocumentSource,
  kind: DocumentKind,
  o: DocumentOptions,
  opts: { fulfill?: Fulfill; boards?: BoardImage[]; supplierLang?: Lang } = {},
): Promise<Buffer> {
  // Inspiration et devis commercial : langue du client du devis. Fiche
  // fournisseur : langue du bureau qui la télécharge (13/12/2026).
  const lang: Lang = kind === "fournisseur" ? (opts.supplierLang ?? "fr") : (src.state.language ?? "fr");
  const versionLabel = versionIn(src, lang);
  // Les couleurs réglées sur /mark, comme pour le PDF du devis (pdf.server.ts).
  const regles = await cssRegles();
  const model = DOCUMENT_MODELS[kind];
  const landscape = model.landscape;
  const boards =
    kind === "inspiration" && o.moodboard ? (opts.boards ?? (await boardImages(src.quoteId, src.state))) : [];
  const cover = o.cover
    ? {
        html: html(
          PRESENTATIONS_CSS + regles,
          createElement(DocumentCover, {
            state: src.state,
            // « Devis » seul se traduit au pluriel (menu) : la couverture prend la clé au singulier.
            title:
              kind !== "commercial"
                ? translate(lang, "Présentation du projet")
                : lang === "fr"
                  ? "Devis"
                  : translate(lang, "Devis commercial"),
            number: src.number,
            versionLabel,
            issuedAt: src.issuedAt,
            seller: src.seller,
            photos: coverPhotos(src.state, 3),
            hero: boards[0]?.src,
            landscape,
            validity: kind === "commercial",
          }),
          `size:A4 ${landscape ? "landscape" : "portrait"};margin:0`,
          lang,
        ),
        pdf: { format: "A4", landscape, margin: { top: "0", right: "0", bottom: "0", left: "0" } },
      }
    : null;
  let body: RenderBody;
  if (kind === "commercial") {
    body = {
      html: html(
        documentCss + regles,
        createElement(QuoteDocument, {
          state: src.state,
          seller: src.seller ?? undefined,
          issuedAt: src.issuedAt,
          number: src.number,
          version: Number(src.fileVersion.slice(1)) || 1,
          layout: o,
        }),
        "size:A4",
        lang,
      ),
      pdf: {
        format: "A4",
        displayHeaderFooter: true,
        ...documentChrome(src.number, src.seller, lang),
        margin: { top: jeton("--espace-15mm"), bottom: jeton("--espace-18mm"), left: jeton("--espace-15mm"), right: jeton("--espace-15mm") },
      },
    };
  } else if (kind === "inspiration") {
    body = {
      html: html(
        PRESENTATIONS_CSS + regles,
        createElement(InspirationDocument, {
          state: src.state,
          options: o,
          boards,
          number: src.number,
          versionLabel,
        }),
        "size:A4 landscape",
        lang,
      ),
      pdf: {
        format: "A4",
        landscape: true,
        displayHeaderFooter: true,
        ...deckChrome(src),
        margin: { top: jeton("--espace-14mm"), bottom: jeton("--espace-15mm"), left: jeton("--espace-16mm"), right: jeton("--espace-16mm") },
      },
    };
  } else {
    body = {
      html: html(
        PRESENTATIONS_CSS + regles,
        createElement(SupplierDocument, {
          state: src.state,
          options: o,
          number: src.number,
          versionLabel,
          issuedAt: src.issuedAt,
          seller: src.seller,
          lang,
        }),
        "size:A4",
        lang,
      ),
      pdf: {
        format: "A4",
        displayHeaderFooter: true,
        ...documentChrome(`${translate(lang, "Fiche fournisseur")} · ${src.number}`, src.seller, lang),
        margin: { top: jeton("--espace-15mm"), bottom: jeton("--espace-18mm"), left: jeton("--espace-15mm"), right: jeton("--espace-15mm") },
      },
    };
  }
  return render(cover ? [cover, body] : [body], opts.fulfill);
}

// Un rendu à la fois par instance, quatre demandes en attente au plus.
let tail: Promise<unknown> = Promise.resolve();
let waiting = 0;
export async function presentationPdf(
  src: DocumentSource,
  kind: DocumentKind,
  o: DocumentOptions,
  supplierLang: Lang = "fr",
) {
  if (waiting >= 4)
    throw new Response("Plusieurs PDF sont en cours. Réessayez dans quelques instants.", {
      status: 503,
      headers: { "Retry-After": "5" },
    });
  waiting += 1;
  const job = tail.catch(() => {}).then(() => renderDocument(src, kind, o, { supplierLang }));
  tail = job;
  try {
    return await job;
  } finally {
    waiting -= 1;
  }
}
