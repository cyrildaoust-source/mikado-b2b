// Règles du design system : ce qui compte comme une valeur en dur, et le
// jeton qui la remplace. Partagé par le contrôle (controle.mjs) et la
// correction automatique (corriger.mjs).
//
// Une valeur de design (couleur, longueur, durée, courbe, graisse, interligne,
// opacité, plan, ombre, police, angle, échelle) s'écrit var(--jeton), le jeton
// étant déclaré dans app/design/jetons.json. Ne sont pas des valeurs de
// design : 0, les pourcentages, les fractions de grille (fr), les mots-clés
// CSS (auto, none, inherit, currentColor, transparent…), les nombres sans
// unité d'un calcul (calc, min, max, clamp, repeat) et les compteurs de mise
// en page (flex, order, grid-row, line-clamp, aspect-ratio…).

import { finChaine } from "./css.mjs";

export const UNITES_LONGUEUR = new Set([
  "px",
  "rem",
  "em",
  "ex",
  "ch",
  "lh",
  "rlh",
  "vh",
  "vw",
  "vmin",
  "vmax",
  "dvh",
  "dvw",
  "svh",
  "svw",
  "lvh",
  "lvw",
  "cqw",
  "cqh",
  "cqi",
  "cqb",
  "cqmin",
  "cqmax",
  "pt",
  "pc",
  "cm",
  "mm",
  "q",
  "in",
]);
const UNITES_DUREE = new Set(["ms", "s"]);
const UNITES_ANGLE = new Set(["deg", "rad", "grad", "turn"]);
// Unités sans rapport avec le design (résolution d'écran, fréquence).
const UNITES_NEUTRES = new Set([
  "%",
  "fr",
  "dppx",
  "dpi",
  "dpcm",
  "x",
  "hz",
  "khz",
]);

// Propriétés dont les nombres sans unité comptent des éléments de mise en page.
const STRUCTURE = new Set([
  "flex",
  "flex-grow",
  "flex-shrink",
  "order",
  "grid-row",
  "grid-column",
  "grid-row-start",
  "grid-row-end",
  "grid-column-start",
  "grid-column-end",
  "grid-area",
  "columns",
  "column-count",
  "line-clamp",
  "-webkit-line-clamp",
  "aspect-ratio",
  "counter-reset",
  "counter-increment",
  "counter-set",
  "tab-size",
  "animation-iteration-count",
  "font-feature-settings",
  "font-variation-settings",
  "orphans",
  "widows",
  "zoom",
  "grid-template-columns",
  "grid-template-rows",
  "grid-template",
  "grid-auto-columns",
  "grid-auto-rows",
  "initial-letter",
  "hyphenate-limit-chars",
  "math-depth",
]);
// Fonctions où un nombre sans unité est un opérande de calcul.
const FONCTIONS_CALCUL = new Set([
  "calc",
  "min",
  "max",
  "clamp",
  "repeat",
  "minmax",
  "round",
  "mod",
  "rem",
  "abs",
  "sign",
  "attr",
  "nth-child",
]);
const FONCTIONS_ECHELLE = new Set([
  "scale",
  "scalex",
  "scaley",
  "scalez",
  "scale3d",
]);
const FONCTIONS_COULEUR = new Set([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
]);
const FONCTIONS_COURBE = new Set(["cubic-bezier", "linear", "steps"]);
// Propriétés remplacées d'un bloc par un seul jeton quand elles n'utilisent
// aucune variable (une ombre se lit d'un tenant).
const VALEUR_ENTIERE = {
  "box-shadow": "ombre",
  "text-shadow": "ombre",
  "font-family": "police",
};

// Couleurs nommées du CSS (hors transparent, currentcolor) : en dur aussi.
export const COULEURS_NOMMEES = new Map(
  Object.entries({
    black: "#000000",
    white: "#ffffff",
    red: "#ff0000",
    green: "#008000",
    blue: "#0000ff",
    gray: "#808080",
    grey: "#808080",
    silver: "#c0c0c0",
    yellow: "#ffff00",
    orange: "#ffa500",
    purple: "#800080",
    navy: "#000080",
    teal: "#008080",
    maroon: "#800000",
    olive: "#808000",
    lime: "#00ff00",
    aqua: "#00ffff",
    fuchsia: "#ff00ff",
    whitesmoke: "#f5f5f5",
    gainsboro: "#dcdcdc",
    lightgray: "#d3d3d3",
    lightgrey: "#d3d3d3",
    darkgray: "#a9a9a9",
    darkgrey: "#a9a9a9",
    dimgray: "#696969",
    dimgrey: "#696969",
    ivory: "#fffff0",
    beige: "#f5f5dc",
    linen: "#faf0e6",
    snow: "#fffafa",
    crimson: "#dc143c",
    tomato: "#ff6347",
    gold: "#ffd700",
    pink: "#ffc0cb",
  }),
);
// Familles génériques admises seules (pas un choix de police).
const FAMILLES_GENERIQUES = new Set([
  "inherit",
  "initial",
  "unset",
  "revert",
  "sans-serif",
  "serif",
  "system-ui",
  "cursive",
  "fantasy",
  "math",
  "emoji",
  "fangsong",
  "ui-sans-serif",
  "ui-serif",
  "ui-rounded",
]);

/**
 * Propriété CSS dont une variable maison tient lieu, d'après son nom
 * (--t-title est une taille de texte, --radius-card un rayon…).
 */
export function proprieteDeVariable(nom) {
  const n = nom.toLowerCase();
  if (/shadow|ombre|focus|ring$/.test(n)) return "box-shadow";
  if (/^--t-|font-size|text-size|.-font$|^--texte/.test(n)) return "font-size";
  if (/^--font$|police|mono$|family/.test(n)) return "font-family";
  if (/radius|rayon|pill/.test(n)) return "border-radius";
  if (/gap|space|pad|gutter|marge|margin|inset|offset/.test(n))
    return "padding";
  if (/weight|graisse/.test(n)) return "font-weight";
  if (/leading|line-height|interligne/.test(n)) return "line-height";
  if (/duree|duration|entree|sortie|delay|delai/.test(n))
    return "transition-duration";
  if (/z-index|^--z-|plan/.test(n)) return "z-index";
  if (/opacity|opacite/.test(n)) return "opacity";
  return null;
}

/** Famille de jeton pour une longueur, selon la propriété. */
function familleLongueur(prop, fonction) {
  const p = prop.replace(/^-webkit-|^-moz-/, "");
  if (/shadow|filter/.test(p)) return "espace";
  if (fonction && fonction.startsWith("translate")) return "espace";
  if (p === "font-size" || p === "font") return "texte";
  if (p.includes("radius")) return "rayon";
  if (p === "letter-spacing" || p === "word-spacing") return "approche";
  if (p === "line-height") return "interligne";
  if (
    /^(border|outline|column-rule|stroke|text-decoration)/.test(p) &&
    !p.includes("offset") &&
    !p.includes("spacing")
  )
    return "trait";
  if (p === "outline-offset" || p === "text-underline-offset") return "espace";
  if (
    /^(padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left|scroll-margin|scroll-padding|text-indent|translate|background-position|mask-position|object-position|transform|border-spacing)/.test(
      p,
    )
  )
    return "espace";
  return "taille";
}

/** Famille d'un nombre sans unité, ou null s'il n'est pas une valeur de design. */
function familleNombre(prop, fonctions, precedent) {
  const f = fonctions.at(-1);
  if (f && FONCTIONS_ECHELLE.has(f)) return "echelle";
  if (prop === "scale") return "echelle";
  if (fonctions.some((x) => FONCTIONS_CALCUL.has(x))) return null;
  if (STRUCTURE.has(prop)) return null;
  if (prop === "font-weight") return "graisse";
  if (prop === "line-height") return "interligne";
  if (prop === "z-index") return "plan";
  if (prop.endsWith("opacity")) return "opacite";
  if (prop === "font") return precedent === "/" ? "interligne" : "graisse";
  return "nombre";
}

const nomSur = (s) =>
  s
    .toLowerCase()
    .replace(/^-/, "moins-")
    .replace(/\./g, "-")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

/** Nom proposé pour un jeton à partir de sa famille et de sa valeur. */
export function nomJeton(famille, valeur, index) {
  if (famille === "couleur") return `--couleur-${nomCouleur(valeur)}`;
  if (famille === "ombre" || famille === "police" || famille === "courbe")
    return `--${famille}-${index}`;
  // Les pixels se nomment par leur nombre seul : --espace-12, --texte-14.
  const v = valeur.replace(/px$/, "");
  return `--${famille}-${nomSur(v)}`;
}

function hex2(n) {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0");
}

/** Nom lisible et stable d'une couleur : rrggbb, suivi de -aNN si elle est transparente. */
export function nomCouleur(valeur) {
  const v = valeur.trim().toLowerCase();
  if (COULEURS_NOMMEES.has(v)) return COULEURS_NOMMEES.get(v).slice(1);
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length === 8)
      return `${h.slice(0, 6)}-a${Math.round((parseInt(h.slice(6), 16) / 255) * 100)}`;
    return h;
  }
  m =
    /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(
      v,
    );
  if (m) {
    const base = hex2(+m[1]) + hex2(+m[2]) + hex2(+m[3]);
    if (m[4] === undefined) return base;
    const a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    if (a >= 1) return base;
    return `${base}-a${String(Math.round(a * 1000) / 10).replace(".", "-")}`;
  }
  return nomSur(v);
}

/**
 * Cherche les valeurs en dur d'une déclaration.
 * Rend [{ start, end, valeur, famille }] (positions relatives à la valeur).
 */
export function valeursEnDur(propBrute, valeur) {
  let prop = propBrute.startsWith("--") ? propBrute : propBrute.toLowerCase();
  if (prop.startsWith("--")) prop = proprieteDeVariable(prop) ?? prop;
  const trouvees = [];
  const entier = VALEUR_ENTIERE[prop];
  if (entier && !/var\(/.test(valeur)) {
    const v = valeur.replace(/\s*!important\s*$/, "");
    // Une variable d'anneau ou d'ombre qui ne tient qu'une couleur est une couleur.
    if (/^(#[0-9a-f]{3,8}|(rgba?|hsla?)\([^)]*\))$/i.test(v.trim()))
      return [{ start: 0, end: v.length, valeur: v, famille: "couleur" }];
    if (entier === "police") {
      const mots = v.split(",").map((x) => x.trim().toLowerCase());
      if (mots.every((x) => FAMILLES_GENERIQUES.has(x))) return [];
    }
    if (entier === "ombre" && /^(none|inherit|initial|unset)$/i.test(v.trim()))
      return [];
    return [{ start: 0, end: v.length, valeur: v, famille: entier }];
  }
  const fonctions = [];
  let precedent = "";
  let i = 0;
  const n = valeur.length;
  while (i < n) {
    const c = valeur[i];
    if (c === '"' || c === "'") {
      i = finChaine(valeur, i);
      precedent = "chaine";
      continue;
    }
    if (c === "(") {
      fonctions.push("");
      i++;
      continue;
    }
    if (c === ")") {
      fonctions.pop();
      i++;
      precedent = ")";
      continue;
    }
    if (c === "#") {
      const m = /^#[0-9a-fA-F]{3,8}\b/.exec(valeur.slice(i));
      if (m && [3, 4, 6, 8].includes(m[0].length - 1)) {
        trouvees.push({
          start: i,
          end: i + m[0].length,
          valeur: m[0],
          famille: "couleur",
        });
        i += m[0].length;
        continue;
      }
    }
    const ident = /^-?-?[a-zA-Z_][\w-]*/.exec(valeur.slice(i));
    if (ident && !/\d/.test(c)) {
      const mot = ident[0];
      const motMin = mot.toLowerCase();
      const fin = i + mot.length;
      if (valeur[fin] === "(") {
        // Fonction : var(), url(), couleur, courbe…
        const ferme = parenthese(valeur, fin);
        if (motMin === "url") {
          i = ferme;
          continue;
        }
        if (motMin === "var") {
          // On saute le nom du jeton ; le repli éventuel est lu comme le reste.
          const nom = /^var\(\s*--[\w-]+\s*,?/.exec(valeur.slice(i));
          fonctions.push("var");
          i += nom ? nom[0].length : 4;
          continue;
        }
        if (
          (FONCTIONS_COULEUR.has(motMin) || FONCTIONS_COURBE.has(motMin)) &&
          !/var\(/.test(valeur.slice(i, ferme))
        ) {
          trouvees.push({
            start: i,
            end: ferme,
            valeur: valeur.slice(i, ferme),
            famille: FONCTIONS_COULEUR.has(motMin) ? "couleur" : "courbe",
          });
          i = ferme;
          continue;
        }
        fonctions.push(motMin);
        i = fin + 1;
        continue;
      }
      if (
        COULEURS_NOMMEES.has(motMin) &&
        !prop.startsWith("--") &&
        !/^(content|grid-area|grid-template-areas|animation|animation-name|transition-property|will-change|font-family|counter-|list-style)/.test(
          prop,
        )
      ) {
        trouvees.push({ start: i, end: fin, valeur: mot, famille: "couleur" });
      }
      i = fin;
      precedent = "mot";
      continue;
    }
    const nb = /^[+-]?(\d*\.\d+|\d+)(e[+-]?\d+)?(%|[a-zA-Z]+)?/.exec(
      valeur.slice(i),
    );
    if (
      nb &&
      (/\d/.test(c) ||
        ((c === "-" || c === "+" || c === ".") &&
          /[\d.]/.test(valeur[i + 1] ?? "")))
    ) {
      // Un « - » collé à un mot (ex. « a-1 ») a déjà été lu comme identifiant.
      const texte = nb[0];
      const unite = (nb[3] ?? "").toLowerCase();
      const nombre = parseFloat(texte);
      const debut = i;
      i += texte.length;
      const fonction = fonctions.at(-1) ?? "";
      if (nombre === 0) {
        precedent = "nombre";
        continue;
      }
      let famille = null;
      if (UNITES_NEUTRES.has(unite)) famille = null;
      else if (UNITES_DUREE.has(unite)) famille = "duree";
      else if (UNITES_ANGLE.has(unite)) famille = "angle";
      else if (UNITES_LONGUEUR.has(unite))
        famille = familleLongueur(prop, fonction);
      else if (unite === "")
        famille = familleNombre(prop, fonctions.filter(Boolean), precedent);
      else famille = "nombre";
      if (famille)
        trouvees.push({ start: debut, end: i, valeur: texte, famille });
      precedent = "nombre";
      continue;
    }
    if (c === "/") precedent = "/";
    else if (!/\s/.test(c)) precedent = c;
    i++;
  }
  return trouvees;
}

function parenthese(s, ouvrante) {
  let p = 0;
  for (let k = ouvrante; k < s.length; k++) {
    const c = s[k];
    if (c === '"' || c === "'") {
      k = finChaine(s, k) - 1;
      continue;
    }
    if (c === "(") p++;
    else if (c === ")") {
      p--;
      if (p === 0) return k + 1;
    }
  }
  return s.length;
}

/** Longueurs d'un prélude @media / @container (points de rupture). */
export function longueursPrelude(prelude) {
  const out = [];
  const re = /(?<![\w-])(\d*\.?\d+)(px|em|rem)\b/g;
  let m;
  while ((m = re.exec(prelude))) out.push(m[0]);
  return out;
}

/** Règles de forme : polices à chasse fixe, surtitres, titres bicolores. */
export function formesInterdites(decl) {
  const out = [];
  const v = decl.value.toLowerCase();
  const sel = decl.selector.toLowerCase();
  if (
    (decl.prop === "font-family" ||
      decl.prop === "font" ||
      decl.prop.startsWith("--")) &&
    /monospace|\bmono\b|menlo|consolas|courier|sf mono|ui-monospace/.test(v)
  ) {
    out.push(
      "police à chasse fixe (mono) : interdite, le texte reste en Inter",
    );
  }
  if (decl.prop === "font-family" && /var\(--mono\)/.test(v))
    out.push(
      "police à chasse fixe (mono) : interdite, le texte reste en Inter",
    );
  if (
    decl.prop === "text-transform" &&
    /uppercase/.test(v) &&
    !/::?first-letter/.test(sel)
  ) {
    out.push(
      "texte en capitales (surtitre) : interdit, écrire le libellé tel qu'il se lit",
    );
  }
  if (decl.prop === "font-variant" && /small-caps/.test(v))
    out.push("petites capitales (surtitre) : interdites");
  if (decl.prop === "font-variant-caps" && /caps/.test(v))
    out.push("petites capitales (surtitre) : interdites");
  if (/(eyebrow|kicker|overline|surtitre)/.test(sel))
    out.push("surtitre (eyebrow) : interdit, le titre se suffit");
  if (
    /(^|[\s,>+~])h[1-6][^,{]*\s+(em|span|strong|b|i|mark)\b/.test(sel) &&
    /^(color|-webkit-text-fill-color|background-clip|-webkit-background-clip)$/.test(
      decl.prop,
    )
  ) {
    out.push("titre en deux couleurs : interdit, un titre a une seule couleur");
  }
  if (/^(-webkit-)?background-clip$/.test(decl.prop) && /text/.test(v))
    out.push("titre en dégradé ou deux couleurs : interdit");
  return out;
}
