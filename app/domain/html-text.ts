import { load } from "cheerio/slim";
import { decodeHTML } from "entities";

// Un seul décodage, même pour les noms qui contiennent littéralement « &amp; ».
export const supplierPage = (html: string) => load(html, { xml: { xmlMode: false, decodeEntities: false } });
export const decodeEntities = (s: string) => decodeHTML(s).replace(/\s+/g, " ").trim();
