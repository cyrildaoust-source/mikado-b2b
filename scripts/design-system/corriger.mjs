// Correction automatique : réécrit chaque valeur en dur des feuilles de style
// en var(--jeton), en reprenant le jeton de même valeur s'il existe dans
// app/design/jetons.json, sinon en l'y ajoutant. Les points de rupture des
// @media et @container rejoignent le groupe « Points de rupture ». Puis régénère
// jetons.css et jetons.ts.
//
//   npm run design:corriger
//
// Le rendu ne change pas : chaque jeton garde la valeur qu'il remplace. On
// resserre ensuite les échelles dans jetons.json (ou depuis /mark).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { lireCss } from "./css.mjs";
import {
  COULEURS_NOMMEES,
  longueursPrelude,
  nomCouleur,
  nomJeton,
  valeursEnDur,
} from "./regles.mjs";
import {
  CSS as CHEMIN_JETONS_CSS,
  GROUPES,
  RACINE,
  ecrireJetons,
  generer,
  lireJetons,
  TS,
} from "./jetons.mjs";
import {
  controler,
  fichiers,
  sansCommentaires,
  segmentsDeChaines,
} from "./controle.mjs";

/** Forme canonique d'une valeur, pour reconnaître deux écritures du même jeton. */
export function canonique(famille, valeur) {
  let v = valeur.trim().replace(/\s+/g, " ");
  if (famille === "couleur") {
    const min = v.toLowerCase();
    if (COULEURS_NOMMEES.has(min)) return COULEURS_NOMMEES.get(min);
    const m = /^#([0-9a-f]{3,8})$/.exec(min);
    if (m && (m[1].length === 3 || m[1].length === 4))
      return `#${[...m[1]].map((c) => c + c).join("")}`;
    if (m) return min;
    return min
      .replace(/\s*,\s*/g, ", ")
      .replace(/\(\s+/g, "(")
      .replace(/\s+\)/g, ")")
      .replace(/(^|[\s(,])\.(\d)/g, "$10.$2");
  }
  if (famille === "ombre" || famille === "courbe" || famille === "police")
    return v.replace(/\s*,\s*/g, ", ").replace(/(^|[\s(,])\.(\d)/g, "$10.$2");
  v = v
    .toLowerCase()
    .replace(/^(-?)\.(\d)/, "$10.$2")
    .replace(/^\+/, "");
  // 1.50 → 1.5, 12.0px → 12px
  v = v
    .replace(/^(-?\d+\.\d*?)0+([a-z%]*)$/, "$1$2")
    .replace(/\.([a-z%]*)$/, "$1");
  return v;
}

export function corriger({ code = [], ajouts = [] } = {}) {
  const data = lireJetons();
  data.jetons ??= [];
  const parValeur = new Map(); // famille|valeur → variable
  const noms = new Set(data.jetons.map((j) => j.variable));
  const groupeVersFamille = Object.fromEntries(
    Object.entries(GROUPES).map(([f, g]) => [g, f]),
  );
  for (const j of data.jetons) {
    const famille = groupeVersFamille[j.groupe];
    if (famille)
      parValeur.set(`${famille}|${canonique(famille, j.valeur)}`, j.variable);
  }
  const compteur = {};
  for (const j of data.jetons) {
    const m = /^--(ombre|police|courbe)-(\d+)$/.exec(j.variable);
    if (m) compteur[m[1]] = Math.max(compteur[m[1]] ?? 0, +m[2]);
  }
  let ajoutes = 0;
  const jetonPour = (famille, brut) => {
    const valeur = canonique(famille, brut);
    const cle = `${famille}|${valeur}`;
    if (parValeur.has(cle)) return parValeur.get(cle);
    let index = 0;
    if (famille === "ombre" || famille === "police" || famille === "courbe")
      index = compteur[famille] = (compteur[famille] ?? 0) + 1;
    let nom = nomJeton(famille, valeur, index);
    for (let k = 2; noms.has(nom); k++)
      nom = `${nomJeton(famille, valeur, index)}-${k}`;
    noms.add(nom);
    parValeur.set(cle, nom);
    data.jetons.push({
      variable: nom,
      valeur,
      groupe: GROUPES[famille],
      role: "",
    });
    ajoutes++;
    return nom;
  };

  for (const [famille, valeur] of ajouts)
    console.log(`${jetonPour(famille, valeur)}: ${valeur}`);
  let remplacees = 0;
  const feuilles = fichiers(join(RACINE, "app/styles"), [".css"]).filter(
    (f) => f !== CHEMIN_JETONS_CSS,
  );
  for (const f of feuilles) {
    let texte = readFileSync(f, "utf8");
    const { declarations, preludes } = lireCss(texte);
    for (const p of preludes)
      for (const l of longueursPrelude(p.text)) jetonPour("rupture", l);
    // De la fin vers le début : les positions restent justes.
    for (const d of [...declarations].reverse()) {
      if (d.atrules.some((a) => /^@font-face/i.test(a))) continue;
      const trouvees = valeursEnDur(d.prop, d.value);
      if (!trouvees.length) continue;
      let v = d.value;
      for (const t of [...trouvees].reverse()) {
        v = `${v.slice(0, t.start)}var(${jetonPour(t.famille, t.valeur)})${v.slice(t.end)}`;
        remplacees++;
      }
      texte = texte.slice(0, d.start) + v + texte.slice(d.end);
    }
    writeFileSync(f, texte);
  }
  for (const f of code) remplacees += corrigerCode(f, jetonPour);
  enregistrer(data);
  // Jetons morts (plus lus nulle part) : retirés, jusqu'à ce qu'il n'en reste
  // plus (un rôle retiré peut laisser sa couleur sans lecteur).
  const demandes = new Set(
    ajouts.map(([f, v]) => parValeur.get(`${f}|${canonique(f, v)}`)),
  );
  let retires = 0;
  for (;;) {
    const morts = new Set(
      controler()
        .filter((v) => v.regle === "jeton-inutilise")
        .map((v) => v.detail.split(" ")[0])
        .filter((nom) => !demandes.has(nom)),
    );
    if (!morts.size) break;
    data.jetons = data.jetons.filter((j) => !morts.has(j.variable));
    retires += morts.size;
    enregistrer(data);
  }
  return { remplacees, ajoutes, retires };
}

function enregistrer(data) {
  // Ordre stable : par groupe, puis par valeur numérique.
  const ordreGroupe = Object.values(GROUPES);
  const rang = (j) => {
    const i = ordreGroupe.indexOf(j.groupe);
    return i < 0 ? -1 : i;
  };
  const primitives = data.jetons.filter((j) => rang(j) >= 0);
  const roles = data.jetons.filter((j) => rang(j) < 0);
  primitives.sort(
    (a, b) =>
      rang(a) - rang(b) ||
      cleTri(a).localeCompare(cleTri(b), "fr", { numeric: true }),
  );
  data.jetons = [...primitives, ...roles];
  ecrireJetons(data);
  const { css, ts } = generer(data);
  writeFileSync(CHEMIN_JETONS_CSS, css);
  writeFileSync(TS, ts);
}

// Propriétés CSS reconnues dans une chaîne de code (style="…" d'un courriel,
// d'un PDF, d'un SVG généré).
const PROPRIETES_CSS =
  /^(color|background|background-color|border(-(top|right|bottom|left))?(-(width|color|radius))?|border-radius|outline|padding(-(top|right|bottom|left))?|margin(-(top|right|bottom|left))?|gap|font|font-size|font-weight|font-family|line-height|letter-spacing|width|height|min-width|max-width|min-height|max-height|top|right|bottom|left|inset|box-shadow|text-shadow|opacity|z-index|fill|stroke|stroke-width)$/;

/**
 * Réécrit les valeurs en dur des chaînes du code TypeScript : chaque valeur
 * d'une déclaration « propriété:valeur » devient ${jeton("--…")} (la chaîne
 * passe en gabarit si besoin), une chaîne qui n'est qu'une couleur devient
 * jeton("--couleur-…"). L'import de jeton est ajouté.
 */
export function corrigerCode(fichier, jetonPour) {
  const brut = readFileSync(fichier, "utf8");
  const propre = sansCommentaires(brut);
  const remplacements = []; // { start, end, texte }
  let n = 0;
  for (const seg of segmentsDeChaines(propre)) {
    const corps = seg.texte;
    const debut = seg.index;
    const gabarit = seg.sorte === "gabarit";
    // Chaîne qui n'est qu'une couleur.
    if (
      !gabarit &&
      /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(corps)
    ) {
      const appel = `jeton("${jetonPour("couleur", corps)}")`;
      // Clé d'objet : { "#16181a": … } devient { [jeton(…)]: … }.
      const cle =
        /^\s*:/.test(propre.slice(seg.fin + 1)) &&
        /[{,]\s*$/.test(propre.slice(0, seg.debut));
      remplacements.push({
        start: seg.debut,
        end: seg.fin + 1,
        texte: cle ? `[${appel}]` : appel,
      });
      n++;
      continue;
    }
    const internes = [];
    // Déclarations prop:valeur ; une valeur s'arrête à ; " ' ` , ou ).
    for (const d of corps.matchAll(
      /(?<![\w-])([a-z-]+)\s*:\s*((?:[^;"'`$,){}!]|\$(?!\{))+)/g,
    )) {
      const prop = d[1];
      if (!PROPRIETES_CSS.test(prop)) continue;
      const enMedia = /\(\s*$/.test(corps.slice(0, d.index));
      for (const t of valeursEnDur(prop, d[2])) {
        const famille =
          enMedia && /width|height/.test(prop) ? "rupture" : t.famille;
        const a = d.index + d[0].length - d[2].length + t.start;
        internes.push({
          start: debut + a,
          end: debut + a + (t.end - t.start),
          texte: `\${jeton("${jetonPour(famille, t.valeur)}")}`,
        });
      }
    }
    // Couleurs isolées dans la chaîne (fill="#fff", stop-color…).
    for (const c of corps.matchAll(
      /(?<!&)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g,
    )) {
      const a = debut + c.index;
      if (internes.some((x) => x.start <= a && a < x.end)) continue;
      internes.push({
        start: a,
        end: a + c[0].length,
        texte: `\${jeton("${jetonPour("couleur", c[0])}")}`,
      });
    }
    if (!internes.length) continue;
    n += internes.length;
    if (!gabarit) {
      // Attribut JSX (sizes="…") : le gabarit passe entre accolades.
      const jsx = /\s[\w-]+=$/.test(
        propre.slice(Math.max(0, seg.debut - 40), seg.debut),
      );
      remplacements.push({
        start: seg.debut,
        end: seg.debut + 1,
        texte: jsx ? "{`" : "`",
      });
      remplacements.push({
        start: seg.fin,
        end: seg.fin + 1,
        texte: jsx ? "`}" : "`",
      });
    }
    remplacements.push(...internes);
  }
  if (!n) return 0;
  let texte = brut;
  for (const r of remplacements.sort((a, b) => b.start - a.start))
    texte = texte.slice(0, r.start) + r.texte + texte.slice(r.end);
  if (!/\bjeton\b[^\n]*from "[^"]*design\/jetons"/.test(texte)) {
    let chemin = relative(
      dirname(fichier),
      join(RACINE, "app/design/jetons"),
    ).replace(/\\/g, "/");
    if (!chemin.startsWith(".")) chemin = `./${chemin}`;
    const ligne = `import { jeton } from "${chemin}";\n`;
    const imports = [...texte.matchAll(/^import[^;]*;\n/gm)];
    const apres = imports.length
      ? imports.at(-1).index + imports.at(-1)[0].length
      : 0;
    texte = texte.slice(0, apres) + ligne + texte.slice(apres);
  }
  writeFileSync(fichier, texte);
  return n;
}

function cleTri(j) {
  if (j.groupe === GROUPES.couleur) return nomCouleur(j.valeur);
  const n = parseFloat(j.valeur);
  return Number.isNaN(n)
    ? j.variable
    : `${n < 0 ? "-" : "+"}${String(Math.abs(n).toFixed(3)).padStart(12, "0")} ${j.valeur}`;
}

if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].split("/").pop())
) {
  // Fichiers TypeScript à corriger aussi : npm run design:corriger -- app/services/mail-layout.server.ts
  const code = process.argv
    .slice(2)
    .filter((a) => /\.tsx?$/.test(a))
    .map((a) => join(process.cwd(), a));
  // Jeton à créer d'avance pour le code : --jeton taille 600px
  const ajouts = [];
  process.argv.forEach(
    (a, i) =>
      a === "--jeton" &&
      ajouts.push([process.argv[i + 1], process.argv[i + 2]]),
  );
  const { remplacees, ajoutes, retires } = corriger({ code, ajouts });
  console.log(
    `${remplacees} valeur(s) remplacée(s) par un jeton, ${ajoutes} jeton(s) ajouté(s), ${retires} jeton(s) mort(s) retiré(s) de app/design/jetons.json.`,
  );
}
