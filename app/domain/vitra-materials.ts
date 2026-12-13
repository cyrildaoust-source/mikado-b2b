import { VITRA_MATERIALS } from "./vitra-materials.data";
import { norm } from "./sample-stock";

/**
 * Photo d'un échantillon Vitra dans la bibliothèque couleurs et matières
 * (13/12/2026, Cyril : « l'image du tissu, ce n'est pas des produits, c'est
 * le tissu en lui-même »). Shopify écrit « Gris vert », Vitra « 08 gris vert » ;
 * « Aluminium poli/noir foncé », Vitra « 03/12 aluminium poli/noir foncé
 * finition époxy (lisse) » ; « Chêne naturel », Vitra « chêne, naturel, laqué ».
 */

export const VITRA_IMAGE = /^https:\/\/static\.vitra\.com\/media\/asset\/\d+\/storage\/v_fullbleed_1440x\/\d+\.jpg$/;

const imageOf = (path: string) => {
  const [asset, file] = path.split("/");
  return `https://static.vitra.com/media/asset/${asset}/storage/v_fullbleed_1440x/${file}.jpg`;
};

/**
 * Noms que Vitra laisse en anglais et que Shopify traduit (ou l'inverse),
 * relevés sur les fiches Vitra du 13/12/2026, écrits sans accents.
 */
const SAME: [RegExp, string][] = [
  [/\bnero\b/g, "noir"],
  [/\bglacial\b/g, "glacier"],
  [/\blight lavender\b/g, "lavande claire"],
  [/\belectric blue\b/g, "bleu electrique"],
  [/\bstone grey\b/g, "gris pierre"],
  [/\bblush pink\b/g, "rose poudre"],
  [/\bsea green\b/g, "vert marin"],
  [/\bterracotta\b/g, "terre cuite"],
  [/\bclassic grey\b/g, "gris classique"],
  [/\bpine green\b/g, "vert pin"],
  [/\bginger\b/g, "gingembre"],
  [/\bstone melange\b/g, "pierre melange"],
  [/\bred stone\b/g, "rouge pierre"],
  [/\bpierre rouge\b/g, "rouge pierre"],
  [/\bgris d'ombre\b/g, "gris umbra"],
  [/\bdark sand\b/g, "sable fonce"],
  [/\bdimgrey\b/g, "gris sombre"],
  [/^finition epoxy basic dark$/, "basic dark"],
  [/^acier inoxydable$/, "acier inoxydable poli"],
];

/** Même écriture des deux côtés : « Nero » et « noir », « Light lavender » et « lavande claire ». */
const unify = (s: string) => {
  let out = s.replace(/\s*\/\s*/g, "/").replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
  for (const [re, to] of SAME) out = out.replace(re, to);
  return out;
};

/** Clés d'un coloris Vitra : complet, sans sa finition, réduit à « essence teinte » pour le bois. */
export function colourKeys(desc: string) {
  const s = norm(desc)
    .replace(/^[\d\s/]+(?=[a-z(])/, "")
    .replace(/\([^)]*\)/g, " ");
  const keys = new Set<string>();
  const add = (k: string) => {
    const u = unify(k.replace(/,/g, " "));
    if (u) keys.add(u);
  };
  add(s);
  const bare = s.replace(/\s*\bfin?ition\b.*$/, "").replace(/,?\s*\b(anodise|laque)\s*$/, "");
  add(bare);
  if (/\bfin?ition epoxy\b/.test(s)) add(`${bare} epoxy`);
  const parts = bare.split(",").map((t) => t.trim()).filter(Boolean);
  if (parts.length >= 2) add(`${parts[0]} ${parts[1]}`);
  return keys;
}

const FABRIC_FIRST = ["Cuir Premium F", "Cuir", "Cuir Natural F", "Cuir Forte (déco)", "Cuir Liso", "Cuir reconstitué"];
const WOOD = ["Placage bois", "Bois massif"];
const HARD = ["Métal", "Matière plastique", "Plastique recyclé", "Polyuréthane", "Keramik", "Marbre", "MDF", "Mélaminé", "Linoléum", "HPL", "HPL compact", "Fibre de verre", "EPP", "Liège", "OSB", "Carton ondulé"];

/** Matières où chercher une finition de toute la marque, selon le nom de l'option. */
function finishMaterials(group: string): string[] {
  const g = norm(group);
  if (/cuir/.test(g)) return FABRIC_FIRST;
  // Option « Tissu », « Revêtement », « Coussins » d'une fiche sans tissu dans son titre.
  if (/tissu|revetement|coussin|textile/.test(g)) return [...fabricMaterials(), ...FABRIC_FIRST];
  if (/placage|bois|essence|plateau/.test(g)) return [...WOOD, ...HARD];
  return [...HARD, ...WOOD];
}

const NOT_FABRIC = new Set([...FABRIC_FIRST, ...WOOD, ...HARD].map(norm));
let fabrics: string[] | null = null;
/** Tissus de la bibliothèque, dans l'ordre de Vitra. */
function fabricMaterials() {
  fabrics ??= [...new Set(VITRA_MATERIALS.map(([m]) => m))].filter((m) => !NOT_FABRIC.has(norm(m)));
  return fabrics;
}

let index: Map<string, Map<string, string>> | null = null;
/** matière normalisée → clé de coloris → photo ; la première écrite l'emporte. */
function byMaterial() {
  if (index) return index;
  index = new Map();
  for (const [material, colour, path] of VITRA_MATERIALS) {
    const m = norm(material);
    const keys = index.get(m) ?? new Map<string, string>();
    for (const k of colourKeys(colour)) if (!keys.has(k)) keys.set(k, imageOf(path));
    index.set(m, keys);
  }
  return index;
}

/**
 * Photo Vitra d'un échantillon : un tissu (modèle « Volo », couleur « Gris
 * vert ») ou une finition de toute la marque (groupe « Piètement », finition
 * « Noir foncé »). "" quand la bibliothèque ne la connaît pas.
 */
export function vitraSwatch(model: string, finish: string, group = "") {
  if (!norm(finish)) return "";
  const lib = byMaterial();
  const find = (materials: string[], text: string) => {
    const keys = [unify(norm(text)), ...colourKeys(text)];
    for (const m of materials) {
      const colours = lib.get(norm(m));
      if (!colours) continue;
      for (const k of keys) {
        const hit = colours.get(k);
        if (hit) return hit;
      }
    }
    return "";
  };
  if (model.trim()) return find([model], finish);
  const materials = finishMaterials(group);
  const whole = find(materials, finish);
  if (whole) return whole;
  // « HPL blanc », « Linoléum jade », « Basic dark, mélaminé blanc » : la
  // matière nommée en tête d'un morceau, puis chaque morceau seul.
  const parts = finish.split(/,\s*/).filter(Boolean);
  const names = [...lib.keys()].sort((a, b) => b.length - a.length);
  for (const part of parts) {
    const p = norm(part);
    const m = names.find((n) => p.startsWith(n + " ") || p.startsWith(n + ","));
    if (m) {
      const hit = find([m], part.slice(m.length));
      if (hit) return hit;
    }
  }
  if (parts.length > 1) {
    for (const part of [...parts].reverse()) {
      const hit = find(materials, part);
      if (hit) return hit;
    }
  }
  return "";
}
