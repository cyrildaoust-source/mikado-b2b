import { decodeEntities as decode, supplierPage } from "./html-text";

/*
 * Tissus Rubelli (rubelli.com) : la liste « textiles » donne les fiches, et
 * chaque fiche montre ses coloris en vignettes cdn.rubelli.com dont le dossier
 * porte le numéro (A762_001) et le texte alternatif le nom (« Ombra - Celeste »).
 */

export const RUBELLI_SITE = "https://www.rubelli.com";
export const RUBELLI_SLUG = /^[a-z0-9][a-z0-9-]{0,80}-\d{4,6}$/;
export const RUBELLI_IMAGE = /^https:\/\/cdn\.rubelli\.com\/A\d{2,6}_\d{3}\/\d{2,6}_\d{1,3}\.840x840c\.jpg$/;

export type RubelliColour = { collection: string; colour: string; image: string };

export function rubelliListing(html: string): string[] {
  const out = new Set<string>();
  for (const el of supplierPage(html)("a[href]")) {
    const slug = el.attribs.href.match(/^https:\/\/www\.rubelli\.com\/en\/([^/]+)\/?$/)?.[1];
    if (slug && RUBELLI_SLUG.test(slug)) out.add(slug);
  }
  return [...out];
}

export function rubelliColours(html: string): RubelliColour[] {
  const out: RubelliColour[] = [];
  const seen = new Set<string>();
  const tags = supplierPage(html)("img[alt]").toArray().map(({ attribs }) => ({
    src: attribs.src, lazy: attribs["data-src"], label: decode(attribs.alt),
  }));
  const named = tags.filter((t) => t.label.includes(" - "));
  const image = /^https:\/\/cdn\.rubelli\.com\/A(\d{2,6})_(\d{3})\/\1_(\d{1,3})\.\d+x\d+c\.jpg$/i;
  for (const tag of named.length ? named : tags) {
    const src = image.exec(tag.lazy) ?? image.exec(tag.src);
    if (!src) continue;
    const [, code, padded, num] = src;
    if (seen.has(padded)) continue;
    const label = tag.label;
    const dash = label.lastIndexOf(" - ");
    const collection = dash > 0 ? label.slice(0, dash).trim() : label;
    const tint = dash > 0 ? label.slice(dash + 3).trim() : "";
    if (!collection) continue;
    seen.add(padded);
    out.push({
      collection,
      colour: tint ? `${Number(num)} ${tint}` : String(Number(num)),
      image: `https://cdn.rubelli.com/A${code}_${padded}/${code}_${num}.840x840c.jpg`,
    });
  }
  return out;
}

export const rubelliReplaced = (html: string) => /<title>[^<]*Replaced by/i.test(html);
