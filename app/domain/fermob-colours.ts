import { norm } from "./sample-stock";

/*
 * Nuancier Fermob (fermob.com/fr/color/chart, relevé le 13/12/2026) : les
 * couleurs du métal et les tissus de coussin Bellevie et 1900, avec la pastille
 * carrée que Fermob publie pour chacune. Cyril, 13/12/2026 : la vignette montre
 * la couleur ou le tissu lui-même, pas un meuble.
 */

const BASE = "https://www.fermob.com/mediatheque/1_pictos_techniques/COULEURS/";
export const FERMOB_IMAGE = /^https:\/\/www\.fermob\.com\/mediatheque\/1_pictos_techniques\/COULEURS\/[a-z]+\/[A-Za-z0-9-]+\.jpg$/;

/** Couleurs du métal : nom Fermob, pastille. */
const METAL: [string, string][] = [
  ["Beige latte", "metal/E8-beige-latte-carre-220x220px.jpg"],
  ["Blanc coton", "metal/01-blanc-coton-carre-220x220px.jpg"],
  ["Bleu abysse", "metal/92-bleu-abysse-carre-220x220px.jpg"],
  ["Bleu acapulco", "metal/21-bleu-acapulco-carre-220x220px.jpg"],
  ["Bleu maya", "metal/E1-bleu-maya-carre-220x220px.jpg"],
  ["Cactus", "metal/82-cactus-carre-220x220px.jpg"],
  ["Capucine", "metal/45-capucine-carre-220x220px.jpg"],
  ["Carbone", "metal/47-carbone-carre-220x220px.jpg"],
  ["Cerise noire", "metal/B9-cerise-noire-carre-220x220px.jpg"],
  ["Citron givré", "metal/A6-citron-givre-carre-220x220px.jpg"],
  ["Gris argile", "metal/A5-gris-argile-carre-220x220px.jpg"],
  ["Gris lapilli", "metal/C7-gris-lapilli-carre-220x220px.jpg"],
  ["Gris orage", "metal/26-gris-orage-carre-220x220px.jpg"],
  ["Guimauve", "metal/D1-guimauve-carre-220x220px.jpg"],
  ["Menthe glaciale", "metal/A7-menthe-glaciale-carre-220x220px.jpg"],
  ["Miel", "metal/C6-miel-carre-220x220px.jpg"],
  ["Muscade", "metal/14-muscade-carre-220x220px.jpg"],
  ["Ocre rouge", "metal/20-ocre-rouge-carre-220x220px.jpg"],
  ["Orange confite", "metal/E2-orange-confite-carre-220x220px.jpg"],
  ["Pain d'épices", "metal/D2-pain-epices-carre-220x220px.jpg"],
  ["Pesto", "metal/D3-pesto-carre-220x220px.jpg"],
  ["Piment", "metal/43-piment-carre-220x220px.jpg"],
  ["Romarin", "metal/48-romarin-carre-220x220px.jpg"],
  ["Rosalie", "metal/G6-rosalie-carre-220x220px.jpg"],
  ["Réglisse", "metal/42-reglisse-carre-220x220px.jpg"],
  ["Tonka", "metal/E3-tonka-carre-220x220px.jpg"],
  ["Vert cèdre", "metal/02-vert-cedre-carre-220x220px.jpg"],
  ["Vert opaline", "metal/83-vert-opaline-carre-220x220px.jpg"],
  ["Vert tilleul", "metal/65-vert-tilleul-carre-220x220px.jpg"],
];

/** Tissus de coussin (Bellevie, 1900). */
const FABRIC: [string, string][] = [
  ["Blanc grisé", "bellevie/Bellevie-Blanc-grise-220x220.jpg"],
  ["Gris flanelle", "bellevie/Bellevie-Gris-flanelle-220x220px.jpg"],
  ["Gris graphite", "bellevie/Bellevie-Gris-graphite-220x220px.jpg"],
  ["Taupe grisé", "bellevie/Bellevie-Taupe-grise-220x220px.jpg"],
  ["Perle", "bellevie/Bellevie-Perle-220x220.jpg"],
];

const byName = new Map<string, string>();
for (const [name, path] of [...METAL, ...FABRIC]) byName.set(norm(name), BASE + path);

/**
 * Pastille Fermob d'une couleur ou d'un tissu de coussin, ou "". « Stéréo Gris
 * argile » (finition texturée) prend la pastille de sa couleur.
 */
export function fermobSwatch(finish: string) {
  const n = norm(finish);
  return byName.get(n) ?? byName.get(n.replace(/^stereo\s+/, "")) ?? "";
}
