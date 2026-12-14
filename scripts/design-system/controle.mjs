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
//   7. jetons.css et jetons.ts sont à jour de jetons.json.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { lireCss } from "./css.mjs";
import { formesInterdites, longueursPrelude, valeursEnDur } from "./regles.mjs";
import { CSS as CHEMIN_JETONS_CSS, RACINE, TS as CHEMIN_JETONS_TS, generer, lireJetons } from "./jetons.mjs";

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

export function controler() {
  const violations = [];
  const ajouter = (fichier, ligne, regle, detail) => violations.push({ fichier: rel(fichier), ligne, regle, detail });
  const data = lireJetons();
  const ruptures = new Set((data.ruptures ?? []).map((r) => r.valeur));
  const declarees = new Set(data.jetons.map((j) => j.variable));
  for (const c of data.conditions ?? []) for (const v of Object.keys(c.jetons)) declarees.add(v);

  // Jetons générés à jour.
  const { css, ts } = generer(data);
  const lire = (p) => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return "";
    }
  };
  if (lire(CHEMIN_JETONS_CSS) !== css) ajouter(CHEMIN_JETONS_CSS, 1, "jetons", "jetons.css ne suit plus jetons.json : lancer npm run design:jetons");
  if (lire(CHEMIN_JETONS_TS) !== ts) ajouter(CHEMIN_JETONS_TS, 1, "jetons", "jetons.ts ne suit plus jetons.json : lancer npm run design:jetons");
  // Un jeton ne se déclare qu'avec une valeur, jamais avec une autre valeur en dur à côté.
  for (const j of data.jetons) {
    if (!/^--[a-z0-9-]+$/.test(j.variable)) ajouter(CHEMIN_JETONS_CSS, 1, "jetons", `nom de jeton invalide : ${j.variable}`);
  }

  const feuilles = fichiers(join(RACINE, "app/styles"), [".css"]).filter((f) => f !== CHEMIN_JETONS_CSS);
  const classesDefinies = new Set();
  const variablesDefinies = new Set(declarees);
  const variablesLues = [];
  for (const f of feuilles) {
    const texte = readFileSync(f, "utf8");
    const { declarations, preludes } = lireCss(texte);
    for (const m of texte.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) classesDefinies.add(m[1]);
    for (const d of declarations) {
      if (d.prop.startsWith("--")) variablesDefinies.add(d.prop);
      for (const m of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) variablesLues.push({ f, ligne: d.line, nom: m[1] });
      const dansFontFace = d.atrules.some((a) => /^@font-face/i.test(a));
      if (!dansFontFace) {
        for (const v of valeursEnDur(d.prop, d.value)) {
          ajouter(f, d.line, "valeur-en-dur", `${d.prop}: ${v.valeur} → jeton ${v.famille} attendu (var(--${v.famille}-…))`);
        }
      }
      for (const message of formesInterdites(d)) ajouter(f, d.line, "forme-interdite", `${d.selector} { ${d.prop}: ${d.value} } : ${message}`);
    }
    for (const p of preludes) {
      for (const l of longueursPrelude(p.text)) {
        if (!ruptures.has(l)) ajouter(f, p.line, "rupture", `${p.text} : ${l} n'est pas un point de rupture de jetons.json`);
      }
    }
  }

  // Code TypeScript.
  const sources = fichiers(join(RACINE, "app"), [".ts", ".tsx"]).filter((f) => f !== CHEMIN_JETONS_TS);
  for (const f of sources) {
    const brut = readFileSync(f, "utf8");
    const texte = sansCommentaires(brut);
    for (const m of texte.matchAll(/"(--[a-zA-Z][\w-]*)"/g)) variablesDefinies.add(m[1]);
    const ligneDe = (pos) => texte.slice(0, pos).split("\n").length;
    for (const m of texte.matchAll(/(?<=["'`\s:(=,;])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g)) {
      ajouter(f, ligneDe(m.index), "valeur-en-dur", `couleur ${m[0]} en dur → jeton("--couleur-…") de app/design/jetons.ts`);
    }
    for (const m of texte.matchAll(/(?<![\w.])(rgba?|hsla?)\(\s*[\d.]+/g)) {
      ajouter(f, ligneDe(m.index), "valeur-en-dur", `couleur ${m[0]}…) en dur → jeton("--couleur-…")`);
    }
    for (const m of chainesDe(texte)) {
      for (const u of m.texte.matchAll(/(?<![\w.#-])-?(\d*\.\d+|\d+)(px|rem|em|mm|pt|vh|vw|dvh|ms)(?![\w-])/g)) {
        if (parseFloat(u[1]) === 0) continue;
        ajouter(f, ligneDe(m.index + u.index), "valeur-en-dur", `${u[0]} en dur dans une chaîne → var(--…) ou jeton()`);
      }
    }
    for (const m of texte.matchAll(/style=\{\{/g)) {
      const fin = accolade(texte, m.index + 6);
      const corps = texte.slice(m.index + 7, fin - 1);
      for (const p of corps.matchAll(/\b(fontSize|fontWeight|lineHeight|letterSpacing|padding\w*|margin\w*|gap|rowGap|columnGap|borderRadius|borderWidth|zIndex|opacity|width|height|minWidth|maxWidth|minHeight|maxHeight|top|left|right|bottom|inset)\s*:\s*(-?\d*\.?\d+)\b(?!\s*[*/]\s*\d)/g)) {
        if (parseFloat(p[2]) === 0) continue;
        ajouter(f, ligneDe(m.index + 7 + p.index), "valeur-en-dur", `style ${p[1]}: ${p[2]} en dur → classe ou var(--…)`);
      }
    }
    for (const m of texte.matchAll(/<svg\b[^>]*>/g)) {
      for (const a of m[0].matchAll(/\s(width|height)=(?:"(\d+)"|\{(\d+)\})/g)) {
        ajouter(f, ligneDe(m.index), "valeur-en-dur", `<svg ${a[1]}=${a[2] ?? a[3]}> en dur → taille donnée par une classe`);
      }
    }
    if (f.endsWith(".tsx")) {
      for (const c of classesDe(texte)) {
        if (/(eyebrow|kicker|overline|surtitre)/i.test(c.nom)) ajouter(f, ligneDe(c.index), "forme-interdite", `classe ${c.nom} : surtitre (eyebrow) interdit`);
      }
    }
  }

  // Classes : toute classe posée par un composant est habillée par une feuille.
  for (const f of sources.filter((x) => x.endsWith(".tsx"))) {
    const texte = sansCommentaires(readFileSync(f, "utf8"));
    for (const c of classesDe(texte)) {
      if (!classesDefinies.has(c.nom)) {
        ajouter(f, texte.slice(0, c.index).split("\n").length, "hors-systeme", `classe .${c.nom} absente des feuilles de style : composant hors design system`);
      }
    }
  }

  for (const v of variablesLues) {
    if (!variablesDefinies.has(v.nom)) ajouter(v.f, v.ligne, "variable-inconnue", `var(${v.nom}) n'est déclarée nulle part (ni jetons.json, ni feuille, ni composant)`);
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
    if (c === "/" && texte[i + 1] === "/" ) {
      const f = texte.indexOf("\n", i);
      const fin = f < 0 ? texte.length : f;
      out += " ".repeat(fin - i);
      i = fin;
      continue;
    }
    // Expression régulière littérale : on la saute pour ne pas lire ses guillemets.
    if (c === "/" && /[(,=:[!&|?{};]\s*$/.test(out.slice(-20)) ) {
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

function* chainesDe(texte) {
  for (const m of texte.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
    yield { index: m.index + 1, texte: m[1] ?? m[2] ?? m[3] ?? "" };
  }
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

/** Classes statiques d'un composant : className="a b", className={`a ${x} b`}, cx("a", …). */
function* classesDe(texte) {
  for (const m of texte.matchAll(/className=(?:"([^"]*)"|\{\s*`([^`]*)`\s*\}|\{\s*"([^"]*)"\s*\})/g)) {
    const brut = (m[1] ?? m[2] ?? m[3] ?? "").replace(/\$\{[^}]*\}\S*/g, " ");
    for (const nom of brut.split(/\s+/)) {
      if (!nom || nom.endsWith("-") || !/^-?[_a-zA-Z][\w-]*$/.test(nom)) continue;
      yield { nom, index: m.index };
    }
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const violations = controler();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(violations, null, 2));
  } else if (violations.length) {
    const parRegle = {};
    for (const v of violations) parRegle[v.regle] = (parRegle[v.regle] ?? 0) + 1;
    for (const v of violations) console.error(`${v.fichier}:${v.ligne}  [${v.regle}]  ${v.detail}`);
    console.error("");
    console.error(`ALERTE ROUGE : ${violations.length} violation(s) du design system.`);
    for (const [r, n] of Object.entries(parRegle)) console.error(`  ${r} : ${n}`);
    console.error("Les valeurs viennent de app/design/jetons.json (page /mark). npm run design:corriger réécrit les valeurs CSS en jetons.");
  } else {
    console.log("Design system : 0 violation.");
  }
  process.exit(violations.length ? 1 : 0);
}
