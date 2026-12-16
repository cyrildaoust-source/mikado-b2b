import { decodeEntities as decode, supplierPage } from "./html-text";

/*
 * Designers Guild (designersguild.com) : la page /fabric (et /wallpaper)
 * liste tout le catalogue en cartes « nom du coloris + référence FDG3301/03 ».
 */

export const DG_SITE = "https://www.designersguild.com";
export const DG_KINDS = ["fabric", "wallpaper"] as const;
export type DgKind = (typeof DG_KINDS)[number];
export const DG_IMAGE = /^https:\/\/www\.designersguild\.com\/assets\/img\/(?:fabric|wallpaper)\/\d{1,9}\.(?:webp|jpe?g|png)$/;

export type DgCard = { name: string; reference: string; image: string };
export type DgColour = { collection: string; colour: string; image: string };

export function dgCards(html: string): DgCard[] {
  const out: DgCard[] = [];
  const $ = supplierPage(html);
  for (const li of $("li.card")) {
    const card = $(li);
    const src = card.find("img[src]").first().attr("src") ?? "";
    const image = src.startsWith("https://") ? src : DG_SITE + "/" + src.replace(/^\//, "");
    const name = decode(card.find("h3").first().text());
    if (name && DG_IMAGE.test(image))
      out.push({ name, reference: decode(card.find("p.meta").first().text()), image });
  }
  return out;
}

/**
 * Collection et coloris : les cartes d'une même référence de dessin
 * (FDG3301/…) partagent le début de leur nom, le reste est la teinte.
 */
export function dgColours(cards: DgCard[]): DgColour[] {
  const groups = new Map<string, DgCard[]>();
  for (const c of cards) {
    const key = c.reference.split("/")[0] || c.name;
    groups.set(key, [...(groups.get(key) || []), c]);
  }
  const out: DgColour[] = [];
  for (const group of groups.values()) {
    const words = group.map((c) => c.name.split(" "));
    let n = Math.min(...words.map((w) => w.length));
    if (group.length === 1) n = Math.max(1, words[0].length - 1);
    else while (n > 0 && !words.every((w) => w.slice(0, n).join(" ") === words[0].slice(0, n).join(" "))) n--;
    for (const [i, c] of group.entries()) {
      const k = Math.min(Math.max(n, 1), words[i].length - 1) || words[i].length;
      const collection = words[i].slice(0, k).join(" ");
      const tint = words[i].slice(k).join(" ");
      const num = c.reference.split("/")[1] || "";
      out.push({ collection, colour: [num, tint].filter(Boolean).join(" "), image: c.image });
    }
  }
  return out;
}
