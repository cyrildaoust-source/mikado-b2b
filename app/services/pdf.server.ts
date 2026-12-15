import { translate, type Lang } from "../i18n/core";
import { cssRegles } from "./regles.server";
import { sellerLines, type Seller } from "../domain/seller";
import inter400 from "../../public/fonts/inter-400.woff2?inline";
import inter700 from "../../public/fonts/inter-700.woff2?inline";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import db from "../db.server";
import { readFile, storeFile } from "./object-storage.server";
import { getQuote } from "./quotes.server";
import { readCalculation } from "./shopify-api.server";
import { quoteSchema, reference } from "../domain/quote";
import { QuoteDocument } from "../components/QuoteDocument";
import legacyCss from "../styles/legacy-document.css?raw";
import css from "../styles/document.css?raw";
// Jetons du design system : les feuilles lisent var(--…), le PDF les embarque.
import jetonsCss from "../styles/jetons.css?raw";
// Polices intégrées au build : aucun accès disque à l'exécution (Vercel).
const embeddedCss = (jetonsCss + css)
  .replaceAll("/fonts/inter-400.woff2", inter400)
  .replaceAll("/fonts/inter-700.woff2", inter700);

export { launchBrowser } from "./browser.server";
import { MAX_WAIT, NO_FROZEN_PDF, PdfPending, claimRender, pdfStatus, releaseRender } from "./pdf-lease.server";
export { PdfPending, pdfStatus } from "./pdf-lease.server";
import { launchBrowser } from "./browser.server";
import { jeton } from "../design/jetons";
const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
/**
 * Pied des PDF A4 portrait : numéro du devis, émetteur, page. Pas d'en-tête :
 * le numéro est déjà en haut de la page 1 (audit du 15/12/2026).
 */
export function documentChrome(head: string, seller?: Seller | null, lang: Lang = "fr") {
  return {
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="font-family:${jeton("--police-9")};font-size:${jeton("--texte-7")};width:100%;margin:0 ${jeton("--espace-55")};display:flex;justify-content:space-between;gap:${jeton("--espace-12")}"><span>${[
      head,
      seller?.name || "Mikado Deco",
      sellerLines(seller).address.replace(/\s*\n\s*/g, ", "),
      ...sellerLines(seller).contact,
    ]
      .flatMap((value) => (value ? [escapeHtml(String(value))] : []))
      .join(" · ")}</span><span><span class="pageNumber"></span> ${escapeHtml(translate(lang, "sur"))} <span class="totalPages"></span></span></div>`,
  };
}
export { embeddedCss as documentCss };
async function generatePdf(
  shop: string,
  id: number,
  version: number,
  opts: { queuedAt?: number } = {},
) {
  const q = await getQuote(shop, id);
  const r = await db.revision.findUnique({
    where: { quoteId_version: { quoteId: id, version } },
  });
  if (!r) throw new Response("Version introuvable", { status: 404 });
  const number = q.number || reference(id, q.createdAt);
  const fileVersion = r.publishedNumber
    ? `R${r.publishedNumber}`
    : `v${version}`;
  const existing = await readFile(r.pdf, r.pdfPath);
  if (existing) return { bytes: Buffer.from(existing), number, fileVersion };
  const state = quoteSchema.parse(JSON.parse(r.state));
  const seller: Seller | undefined = r.documentMeta
    ? JSON.parse(r.documentMeta)
    : undefined;
  if (state.schemaVersion === 2 && !r.publishedNumber)
    throw new Response("Figez le devis avant téléchargement.", { status: 409 });
  const markup = renderToStaticMarkup(
    createElement(QuoteDocument, {
      state,
      seller,
      issuedAt: r.issuedAt,
      calculation: r.calculation ? readCalculation(r.calculation) : null,
      number,
      version: r.publishedNumber || version,
      demo: shop === "demo.local",
    }),
  );
  if (!(await claimRender(r.id))) throw new PdfPending(await pdfStatus(r.id));
  if (opts.queuedAt && Date.now() - opts.queuedAt > MAX_WAIT) {
    await releaseRender(r.id, null);
    throw new PdfPending({ state: "queued", startedAt: null, error: null, attempts: r.pdfRenderAttempts });
  }
  let browser: Awaited<ReturnType<typeof launchBrowser>>;
  try {
    browser = await launchBrowser();
  } catch (e) {
    await releaseRender(r.id, e);
    throw e;
  }
  const deadline = setTimeout(() => {
    void browser.close().catch(() => {});
  }, 45000);
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) => {
      try {
        const u = new URL(route.request().url());
        return u.protocol === "https:" && u.hostname === "cdn.shopify.com"
          ? route.continue()
          : route.abort();
      } catch {
        return route.abort();
      }
    });
    // Règles du design réglées sur /mark : le PDF suit les mêmes couleurs que l'écran.
    const regles = await cssRegles();
    await page.setContent(
      `<!doctype html><html lang="${state.language ?? "fr"}"><head><meta charset="utf-8"><style>${state.schemaVersion === 1 ? jetonsCss + legacyCss : embeddedCss}${regles}</style></head><body>${markup}</body></html>`,
      { waitUntil: "networkidle", timeout: 20000 },
    );
    await page.evaluate(() => document.fonts.ready);
    const bytes = await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      ...documentChrome(number, seller, state.language ?? "fr"),
      margin: { top: jeton("--espace-15mm"), bottom: jeton("--espace-18mm"), left: jeton("--espace-15mm"), right: jeton("--espace-15mm") },
    });
    const stored = await storeFile("revision", bytes, "application/pdf");
    const frozen = await db.revision.updateMany({
      where: { id: r.id, ...NO_FROZEN_PDF },
      data: {
        pdf: stored.bytes,
        pdfPath: stored.path,
        pdfGeneratedAt: new Date(),
        pdfRenderStartedAt: null,
        pdfRenderError: null,
      },
    });
    if (frozen.count) return { bytes, number, fileVersion };
    const winner = await db.revision.findUniqueOrThrow({
      where: { id: r.id },
      select: { pdf: true, pdfPath: true },
    });
    const pdf = await readFile(winner.pdf, winner.pdfPath);
    if (!pdf) throw Error("Le PDF figé est indisponible.");
    return { bytes: Buffer.from(pdf), number, fileVersion };
  } catch (e) {
    await releaseRender(r.id, e);
    throw e;
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

let tail: Promise<unknown> = Promise.resolve();
const pending = new Map<
  string,
  Promise<Awaited<ReturnType<typeof generatePdf>>>
>();
export async function quotePdf(shop: string, id: number, version: number) {
  const key = `${shop}:${id}:${version}`;
  if (pending.has(key)) return pending.get(key)!;
  if (pending.size >= 6)
    throw new Response(
      "Plusieurs PDF sont en cours. Réessayez dans quelques instants.",
      { status: 503, headers: { "Retry-After": "5" } },
    );
  const queuedAt = Date.now();
  const job = tail
    .catch(() => {})
    .then(() => generatePdf(shop, id, version, { queuedAt }));
  tail = job;
  pending.set(key, job);
  try {
    return await job;
  } finally {
    pending.delete(key);
  }
}
