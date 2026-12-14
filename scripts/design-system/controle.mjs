// Contrôle du design system, lancé sur chaque PR (.github/workflows/design-system.yml).
//
//   npm run design:controle            refuse la moindre violation (code 1)
//   npm run design:controle -- --json  liste lisible par une machine
//
// Règles (toutes sans exception, voir regles.mjs) :
//   1. Aucune valeur de design en dur dans le CSS : couleur, longueur, durée,
//      courbe, graisse, interligne, opacité, plan, ombre, police, angle, échelle.
//      Elle s'écrit var(--jeton), le jeton vivant dans app/design/jetons.json.
//   2. Les points de rupture des @media et @container sont ceux de jetons.json.
//   3. Pas de police à chasse fixe, pas de surtitre (eyebrow, capitales, petites
//      capitales), pas de titre en deux couleurs.
//   4. Toute variable lue (var(--x)) est déclarée quelque part.
//   5. Dans le code TypeScript : aucune couleur, aucune longueur CSS en dur
//      dans une chaîne, aucun nombre en dur dans un style={{…}}, aucune taille
//      en dur sur un <svg> ; les couleurs passent par jeton() de app/design/jetons.ts.
//   6. Toute classe posée dans un composant existe dans une feuille de style :
//      un composant hors système (classe inventée, jamais habillée) est refusé.
//   7. jetons.css et jetons.ts sont à jour de jetons.json, et chaque jeton
//      sert quelque part (un jeton mort se retire).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { lireCss } from "./css.mjs";
import { formesInterdites, longueursPrelude, valeursEnDur } from "./regles.mjs";
import {
  CSS as CHEMIN_JETONS_CSS,
  GROUPES,
  RACINE,
  SOURCE,
  TS as CHEMIN_JETONS_TS,
  generer,
  lireJetons,
} from "./jetons.mjs";

export function fichiers(dossier, extensions) {
  const out = [];
  for (const nom of readdirSync(dossier)) {
    const p = join(dossier, nom);
    if (statSync(p).isDirectory()) out.push(...fichiers(p, extensions));
    else if (extensions.some((e) => nom.endsWith(e))) out.push(p);
  }
  return out.sort();
}

const rel = (p) => relative(RACINE, p);

// Composants shadcn (app/components/ui) : code livré tel quel par shadcn, avec
// ses classes Tailwind (Cyril, 14/12/2026 : « shadcn full natif »). Seule la
// règle des couleurs Tailwind s'y applique : ses couleurs viennent du thème.
const SHADCN = join(RACINE, "app/components/ui");

// Utilitaires Tailwind : reconnus comme classes du système (le thème shadcn les
// habille), sans feuille .nom à côté.
const TW_SEUL =
  /^(?:container|sr-only|not-sr-only|hidden|block|inline|inline-block|inline-flex|inline-grid|flex|grid|contents|table|flow-root|static|fixed|absolute|relative|sticky|visible|invisible|collapse|truncate|underline|overline|line-through|no-underline|italic|not-italic|uppercase|lowercase|capitalize|normal-case|antialiased|grow|shrink|transform|transition|isolate|group|peer|outline-none|outline-hidden|shadow|rounded|border|ring|resize|filter|blur|grayscale|invert|sepia)$/;
const TW_PREFIXE =
  "flex|grid|items|justify|content|self|place|order|col|row|basis|grow|shrink|gap|space|divide|p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|w|h|size|min-w|min-h|max-w|max-h|inset|top|right|bottom|left|start|end|z|text|font|leading|tracking|line-clamp|whitespace|break|align|list|decoration|underline-offset|indent|bg|border|rounded|outline|ring|ring-offset|shadow|opacity|blur|backdrop|transition|duration|ease|delay|animate|scale|rotate|translate|skew|origin|cursor|pointer-events|select|touch|scroll|snap|overflow|overscroll|aspect|object|fill|stroke|zoom|fade|slide|spin|field-sizing";
const TW_VALEUR =
  "-?\\d+(?:\\.\\d+)?|\\d+\\/\\d+|px|full|screen|svh|dvh|min|max|fit|auto|none|xs|sm|base|md|lg|xl|[2-9]xl|center|start|end|between|around|evenly|stretch|baseline|wrap|nowrap|reverse|row|col|x|y|t|b|l|r|s|e|tl|tr|bl|br|hidden|visible|scroll|clip|ellipsis|normal|medium|semibold|bold|light|thin|extrabold|tight|tighter|snug|relaxed|loose|wide|wider|widest|inherit|current|transparent|pointer|default|not-allowed|text|all|colors|opacity|transform|shadow|in|out|in-out|linear|square|video|cover|contain|inside|outside|disc|decimal|left|right|top|bottom|anywhere|words|keep|pre|pre-line|pre-wrap|balance|pretty|content|sizing|span|smooth|hover|focus|none";
const TW_ECHELLE = new RegExp(
  `^-?(?:${TW_PREFIXE})(?:-[a-z]+)*-(?:${TW_VALEUR})$`,
);
// Couleurs du thème shadcn (app/styles/shadcn.css), lues dans les jetons.
const TW_THEME =
  /^(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|placeholder|accent|caret|decoration|shadow)-(?:primary|secondary|muted|accent|destructive|foreground|background|card|popover|border|input|ring|sidebar(?:-[a-z]+)?|chart-\d)(?:-foreground)?(?:\/\d+)?$/;
export const estTailwind = (nom) =>
  /[:[\]/]/.test(nom) ||
  TW_SEUL.test(nom) ||
  TW_ECHELLE.test(nom) ||
  TW_THEME.test(nom);

// Couleur Tailwind hors thème : valeur arbitraire (bg-[#…], text-[rgb(…)]) ou
// palette brute (bg-blue-500, text-white). Le voile shadcn bg-black/50 est admis.
export const COULEUR_TAILWIND =
  /(?<![\w-])(?:[\w-]+:)*(?:bg|text|border|border-[xytrblse]|ring|ring-offset|outline|fill|stroke|from|via|to|shadow|decoration|accent|caret|divide|placeholder)-(?:\[(?:#|rgb|hsl|oklch|oklab|lab|lch|color)[^\]]*\]|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|black|white)(?:\/[\w.[\]]+)?(?![\w-])/g;

export function controler() {
  const violations = [];
  const ajouter = (fichier, ligne, regle, detail) =>
    violations.push({ fichier: rel(fichier), ligne, regle, detail });
  const data = lireJetons();
  // Les @media ne lisent pas var() : leurs largeurs sont celles du groupe « Points de rupture ».
  const ruptures = new Set(
    data.jetons
      .filter((j) => j.groupe === "Points de rupture")
      .map((j) => j.valeur),
  );
  const declarees = new Set(data.jetons.map((j) => j.variable));
  for (const c of data.conditions ?? [])
    for (const v of Object.keys(c.jetons)) declarees.add(v);

  // Jeton existant le plus proche d'une valeur en dur, pour l'alerte.
  const suggestion = (famille, valeur) => {
    const groupe = GROUPES[famille];
    const candidats = data.jetons.filter((j) => j.groupe === groupe);
    const exact = candidats.find(
      (j) =>
        j.valeur.toLowerCase().replace(/\s+/g, "") ===
        valeur.toLowerCase().replace(/\s+/g, ""),
    );
    if (exact) return ` : var(${exact.variable}) existe déjà`;
    const n = parseFloat(valeur);
    const unite = /[a-z%]*$/i.exec(valeur)?.[0] ?? "";
    const proches = candidats
      .filter(
        (j) =>
          (/[a-z%]*$/i.exec(j.valeur)?.[0] ?? "") === unite &&
          !Number.isNaN(parseFloat(j.valeur)),
      )
      .sort(
        (a, b) =>
          Math.abs(parseFloat(a.valeur) - n) -
          Math.abs(parseFloat(b.valeur) - n),
      );
    return proches.length
      ? ` : le plus proche, var(${proches[0].variable}) = ${proches[0].valeur}`
      : ` (var(--${famille}-…))`;
  };

  // Jetons générés à jour.
  const { css, ts } = generer(data);
  const lire = (p) => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return "";
    }
  };
  if (lire(CHEMIN_JETONS_CSS) !== css)
    ajouter(
      CHEMIN_JETONS_CSS,
      1,
      "jetons",
      "jetons.css ne suit plus jetons.json : lancer npm run design:jetons",
    );
  if (lire(CHEMIN_JETONS_TS) !== ts)
    ajouter(
      CHEMIN_JETONS_TS,
      1,
      "jetons",
      "jetons.ts ne suit plus jetons.json : lancer npm run design:jetons",
    );
  // Un jeton ne se déclare qu'avec une valeur, jamais avec une autre valeur en dur à côté.
  for (const j of data.jetons) {
    if (!/^--[a-z0-9-]+$/.test(j.variable))
      ajouter(
        CHEMIN_JETONS_CSS,
        1,
        "jetons",
        `nom de jeton invalide : ${j.variable}`,
      );
  }

  const feuilles = fichiers(join(RACINE, "app/styles"), [".css"]).filter(
    (f) => f !== CHEMIN_JETONS_CSS,
  );
  const classesDefinies = new Set();
  const variablesDefinies = new Set(declarees);
  const variablesLues = [];
  const rupturesLues = new Set();
  for (const f of feuilles) {
    const texte = readFileSync(f, "utf8");
    const { declarations, preludes } = lireCss(texte);
    for (const m of texte
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .matchAll(/\.(-?[_a-zA-Z][\w-]*)/g))
      classesDefinies.add(m[1]);
    for (const d of declarations) {
      if (d.prop.startsWith("--")) variablesDefinies.add(d.prop);
      for (const m of d.value.matchAll(/var\(\s*(--[\w-]+)/g))
        variablesLues.push({ f, ligne: d.line, nom: m[1] });
      const dansFontFace = d.atrules.some((a) => /^@font-face/i.test(a));
      if (!dansFontFace) {
        for (const v of valeursEnDur(d.prop, d.value)) {
          ajouter(
            f,
            d.line,
            "valeur-en-dur",
            `${d.prop}: ${v.valeur} → jeton ${v.famille} attendu${suggestion(v.famille, v.valeur)}`,
          );
        }
      }
      for (const message of formesInterdites(d))
        ajouter(
          f,
          d.line,
          "forme-interdite",
          `${d.selector} { ${d.prop}: ${d.value} } : ${message}`,
        );
    }
    for (const p of preludes) {
      for (const l of longueursPrelude(p.text)) {
        rupturesLues.add(l);
        if (!ruptures.has(l))
          ajouter(
            f,
            p.line,
            "rupture",
            `${p.text} : ${l} n'est pas un point de rupture de jetons.json (groupe « Points de rupture »)`,
          );
      }
    }
  }

  // Code TypeScript.
  const sources = fichiers(join(RACINE, "app"), [".ts", ".tsx"]).filter(
    (f) => f !== CHEMIN_JETONS_TS,
  );
  for (const f of sources) {
    const brut = readFileSync(f, "utf8");
    const texte = sansCommentaires(brut);
    for (const m of texte.matchAll(/"(--[a-zA-Z][\w-]*)"/g))
      variablesDefinies.add(m[1]);
    const ligneDe = (pos) => texte.slice(0, pos).split("\n").length;
    if (f.endsWith(".tsx")) {
      for (const m of chainesDe(texte)) {
        for (const c of m.texte.matchAll(COULEUR_TAILWIND)) {
          if (/^(?:[\w-]+:)*bg-black\/50$/.test(c[0])) continue;
          ajouter(
            f,
            ligneDe(m.index + c.index),
            "valeur-en-dur",
            `classe ${c[0]} : couleur hors thème → bg-primary, text-muted-foreground, border-input…`,
          );
        }
      }
    }
    if (f.startsWith(SHADCN + "/")) continue;
    for (const m of texte.matchAll(
      /(?<=["'`\s:(=,;])(?<!&)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g,
    )) {
      ajouter(
        f,
        ligneDe(m.index),
        "valeur-en-dur",
        `couleur ${m[0]} en dur → jeton("--couleur-…") de app/design/jetons.ts`,
      );
    }
    for (const m of texte.matchAll(/(?<![\w.])(rgba?|hsla?)\(\s*[\d.]+/g)) {
      ajouter(
        f,
        ligneDe(m.index),
        "valeur-en-dur",
        `couleur ${m[0]}…) en dur → jeton("--couleur-…")`,
      );
    }
    for (const m of chainesDe(texte)) {
      for (const u of m.texte.matchAll(
        /(?<![\w.#-])-?(\d*\.\d+|\d+)(px|rem|em|mm|pt|vh|vw|dvh|ms)(?![\w-])/g,
      )) {
        if (parseFloat(u[1]) === 0) continue;
        ajouter(
          f,
          ligneDe(m.index + u.index),
          "valeur-en-dur",
          `${u[0]} en dur dans une chaîne → var(--…) ou jeton()`,
        );
      }
    }
    // Formes interdites écrites dans le code (courriels, PDF, style={{…}}).
    for (const m of texte.matchAll(
      /text-?transform["']?\s*:\s*["'`]?uppercase|font-?variant(?:-caps)?["']?\s*:\s*["'`]?[\w-]*small-caps|monospace|ui-monospace|\bMenlo\b|\bConsolas\b|\bCourier\b/gi,
    )) {
      const mono = !/uppercase|small-caps/i.test(m[0]);
      ajouter(
        f,
        ligneDe(m.index),
        "forme-interdite",
        mono
          ? `${m[0]} : police à chasse fixe (mono) interdite`
          : `${m[0]} : texte en capitales (surtitre) interdit, écrire le texte tel qu'il se lit`,
      );
    }
    for (const m of texte.matchAll(/style=\{\{/g)) {
      const fin = accolade(texte, m.index + 6);
      const corps = texte.slice(m.index + 7, fin - 1);
      for (const p of corps.matchAll(
        /\b(fontSize|fontWeight|lineHeight|letterSpacing|padding\w*|margin\w*|gap|rowGap|columnGap|borderRadius|borderWidth|zIndex|opacity|width|height|minWidth|maxWidth|minHeight|maxHeight|top|left|right|bottom|inset)\s*:\s*(-?\d*\.?\d+)\b(?!\s*[*/]\s*\d)/g,
      )) {
        if (parseFloat(p[2]) === 0) continue;
        ajouter(
          f,
          ligneDe(m.index + 7 + p.index),
          "valeur-en-dur",
          `style ${p[1]}: ${p[2]} en dur → classe ou var(--…)`,
        );
      }
    }
    for (const m of texte.matchAll(/<svg\b[^>]*>/g)) {
      for (const a of m[0].matchAll(
        /\s(width|height)=(?:"(\d+)"|\{(\d+)\})/g,
      )) {
        ajouter(
          f,
          ligneDe(m.index),
          "valeur-en-dur",
          `<svg ${a[1]}=${a[2] ?? a[3]}> en dur → taille donnée par une classe`,
        );
      }
    }
    if (f.endsWith(".tsx")) {
      for (const c of classesDe(texte)) {
        if (/(eyebrow|kicker|overline|surtitre)/i.test(c.nom))
          ajouter(
            f,
            ligneDe(c.index),
            "forme-interdite",
            `classe ${c.nom} : surtitre (eyebrow) interdit`,
          );
      }
    }
  }

  // Classes : toute classe posée par un composant est habillée par une feuille.
  for (const f of sources.filter(
    (x) => x.endsWith(".tsx") && !x.startsWith(SHADCN + "/"),
  )) {
    const texte = sansCommentaires(readFileSync(f, "utf8"));
    for (const c of classesDe(texte)) {
      if (!classesDefinies.has(c.nom) && !estTailwind(c.nom)) {
        ajouter(
          f,
          texte.slice(0, c.index).split("\n").length,
          "hors-systeme",
          `classe .${c.nom} absente des feuilles de style : composant hors design system`,
        );
      }
    }
  }

  // Jetons : aucun ne porte une forme interdite, et chacun sert quelque part.
  const references = new Set(variablesLues.map((v) => v.nom));
  const textes = [
    ...sources.map((f) => readFileSync(f, "utf8")),
    ...fichiers(join(RACINE, "app/design"), [".json"])
      .filter((f) => !f.endsWith("jetons.json"))
      .map((f) => readFileSync(f, "utf8")),
    ...data.jetons.map((j) => j.valeur),
  ];
  for (const t of textes)
    for (const m of t.matchAll(/--[a-z0-9][\w-]*/g)) references.add(m[0]);
  for (const j of data.jetons) {
    if (/monospace|\bmono\b|menlo|consolas|courier/i.test(j.valeur))
      ajouter(
        SOURCE,
        1,
        "forme-interdite",
        `${j.variable}: ${j.valeur} : police à chasse fixe (mono) interdite`,
      );
    const utilise =
      j.groupe === "Points de rupture"
        ? rupturesLues.has(j.valeur) || references.has(j.variable)
        : references.has(j.variable);
    if (!utilise)
      ajouter(
        SOURCE,
        1,
        "jeton-inutilise",
        `${j.variable} (${j.valeur}) ne sert nulle part : le retirer de jetons.json`,
      );
  }

  for (const v of variablesLues) {
    if (!variablesDefinies.has(v.nom))
      ajouter(
        v.f,
        v.ligne,
        "variable-inconnue",
        `var(${v.nom}) n'est déclarée nulle part (ni jetons.json, ni feuille, ni composant)`,
      );
  }
  return violations;
}

/** Retire les commentaires en gardant les positions (les lignes restent justes). */
export function sansCommentaires(texte) {
  let out = "";
  let i = 0;
  while (i < texte.length) {
    const c = texte[i];
    if (c === '"' || c === "'" || c === "`") {
      let k = i + 1;
      while (k < texte.length && texte[k] !== c) {
        if (texte[k] === "\\") k++;
        k++;
      }
      out += texte.slice(i, k + 1);
      i = k + 1;
      continue;
    }
    if (c === "/" && texte[i + 1] === "*") {
      const f = texte.indexOf("*/", i + 2);
      const fin = f < 0 ? texte.length : f + 2;
      out += texte.slice(i, fin).replace(/[^\n]/g, " ");
      i = fin;
      continue;
    }
    if (c === "/" && texte[i + 1] === "/") {
      const f = texte.indexOf("\n", i);
      const fin = f < 0 ? texte.length : f;
      out += " ".repeat(fin - i);
      i = fin;
      continue;
    }
    // Expression régulière littérale : on la saute pour ne pas lire ses guillemets.
    if (c === "/" && /[(,=:[!&|?{};]\s*$/.test(out.slice(-20))) {
      let k = i + 1;
      let classe = false;
      while (k < texte.length && texte[k] !== "\n") {
        if (texte[k] === "\\") k++;
        else if (texte[k] === "[") classe = true;
        else if (texte[k] === "]") classe = false;
        else if (texte[k] === "/" && !classe) break;
        k++;
      }
      if (texte[k] === "/") {
        out += " ".repeat(k + 1 - i);
        i = k + 1;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Parties de texte des chaînes d'un code déjà sans commentaires : chaînes "…"
 * et '…', et morceaux littéraux des gabarits `…${…}…` (gabarits imbriqués
 * compris). Rend { index, fin, texte, sorte: "chaine" | "gabarit", debut, finLitteral }.
 */
export function segmentsDeChaines(texte) {
  const out = [];
  const pile = []; // profondeur d'accolades de chaque ${ ouvert
  let i = 0;
  const lireGabarit = (ouverture) => {
    // i pointe après la ` ou après la } qui ferme un ${…}
    let debut = i;
    while (i < texte.length) {
      const c = texte[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "`") {
        out.push({
          index: debut,
          fin: i,
          texte: texte.slice(debut, i),
          sorte: "gabarit",
          debut: ouverture,
        });
        i++;
        return;
      }
      if (c === "$" && texte[i + 1] === "{") {
        out.push({
          index: debut,
          fin: i,
          texte: texte.slice(debut, i),
          sorte: "gabarit",
          debut: ouverture,
        });
        i += 2;
        pile.push(0);
        return;
      }
      i++;
    }
  };
  while (i < texte.length) {
    const c = texte[i];
    if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < texte.length && texte[k] !== c && texte[k] !== "\n") {
        if (texte[k] === "\\") k++;
        k++;
      }
      out.push({
        index: i + 1,
        fin: k,
        texte: texte.slice(i + 1, k),
        sorte: "chaine",
        debut: i,
      });
      i = k + 1;
      continue;
    }
    if (c === "`") {
      i++;
      lireGabarit(i - 1);
      continue;
    }
    if (pile.length) {
      if (c === "{") pile[pile.length - 1]++;
      else if (c === "}") {
        if (pile[pile.length - 1] === 0) {
          pile.pop();
          i++;
          lireGabarit(-1);
          continue;
        }
        pile[pile.length - 1]--;
      }
    }
    i++;
  }
  return out;
}

function chainesDe(texte) {
  return segmentsDeChaines(texte);
}

function accolade(texte, ouvrante) {
  let p = 0;
  for (let k = ouvrante; k < texte.length; k++) {
    if (texte[k] === "{") p++;
    else if (texte[k] === "}") {
      p--;
      if (p === 0) return k + 1;
    }
  }
  return texte.length;
}

/** Remplace chaque ${…} d'un gabarit par « § », accolades imbriquées comprises. */
function sansExpressions(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "$" && s[i + 1] === "{") {
      let p = 0;
      let k = i + 1;
      for (; k < s.length; k++) {
        if (s[k] === "{") p++;
        else if (s[k] === "}" && --p === 0) break;
      }
      out += "§";
      i = k;
    } else out += s[i];
  }
  return out;
}

/** Classes statiques d'un composant : className="a b", className={`a ${x} b`}, cx("a", …). */
function* classesDe(texte) {
  for (const m of texte.matchAll(
    /className=(?:"([^"]*)"|\{\s*`([^`]*)`\s*\}|\{\s*"([^"]*)"\s*\})/g,
  )) {
    const brut = sansExpressions(m[1] ?? m[2] ?? m[3] ?? "");
    for (const nom of brut.split(/\s+/)) {
      // Un nom collé à une expression (mat-${x}) est dynamique : on ne le juge pas.
      if (!nom || nom.includes("§") || !/^[_a-zA-Z][\w-]*$/.test(nom)) continue;
      yield { nom, index: m.index };
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].split("/").pop())
) {
  const violations = controler();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(violations, null, 2));
  } else if (violations.length) {
    const parRegle = {};
    for (const v of violations)
      parRegle[v.regle] = (parRegle[v.regle] ?? 0) + 1;
    for (const v of violations)
      console.error(`${v.fichier}:${v.ligne}  [${v.regle}]  ${v.detail}`);
    // Sur GitHub, chaque violation s'affiche en rouge sur la ligne de la PR.
    if (process.env.GITHUB_ACTIONS) {
      for (const v of violations.slice(0, 200)) {
        console.log(
          `::error file=${v.fichier},line=${v.ligne},title=Design system (${v.regle})::${v.detail.replace(/\n/g, " ")}`,
        );
      }
    }
    console.error("");
    console.error(
      `ALERTE ROUGE : ${violations.length} violation(s) du design system.`,
    );
    for (const [r, n] of Object.entries(parRegle))
      console.error(`  ${r} : ${n}`);
    console.error(
      "Les valeurs viennent de app/design/jetons.json (page /mark). npm run design:corriger réécrit les valeurs CSS en jetons.",
    );
  } else {
    console.log("Design system : 0 violation.");
  }
  process.exit(violations.length ? 1 : 0);
}
