// Correction automatique : réécrit chaque valeur en dur des feuilles de style
// en var(--jeton), en reprenant le jeton de même valeur s'il existe dans
// app/design/jetons.json, sinon en l'y ajoutant. Les points de rupture des
// @media et @container rejoignent la liste « ruptures ». Puis régénère
// jetons.css et jetons.ts.
//
//   npm run design:corriger
//
// Le rendu ne change pas : chaque jeton garde la valeur qu'il remplace. On
// resserre ensuite les échelles dans jetons.json (ou depuis /mark).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lireCss } from "./css.mjs";
import { COULEURS_NOMMEES, longueursPrelude, nomCouleur, nomJeton, valeursEnDur } from "./regles.mjs";
import { CSS as CHEMIN_JETONS_CSS, GROUPES, RACINE, ecrireJetons, generer, lireJetons, TS } from "./jetons.mjs";
import { fichiers } from "./controle.mjs";

/** Forme canonique d'une valeur, pour reconnaître deux écritures du même jeton. */
export function canonique(famille, valeur) {
  let v = valeur.trim().replace(/\s+/g, " ");
  if (famille === "couleur") {
    const min = v.toLowerCase();
    if (COULEURS_NOMMEES.has(min)) return COULEURS_NOMMEES.get(min);
    const m = /^#([0-9a-f]{3,8})$/.exec(min);
    if (m && (m[1].length === 3 || m[1].length === 4)) return `#${[...m[1]].map((c) => c + c).join("")}`;
    if (m) return min;
    return min.replace(/\s*,\s*/g, ", ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/(^|[\s(,])\.(\d)/g, "$10.$2");
  }
  if (famille === "ombre" || famille === "courbe" || famille === "police") return v.replace(/\s*,\s*/g, ", ").replace(/(^|[\s(,])\.(\d)/g, "$10.$2");
  v = v.toLowerCase().replace(/^(-?)\.(\d)/, "$10.$2").replace(/^\+/, "");
  // 1.50 → 1.5, 12.0px → 12px
  v = v.replace(/^(-?\d+\.\d*?)0+([a-z%]*)$/, "$1$2").replace(/\.([a-z%]*)$/, "$1");
  return v;
}

export function corriger() {
  const data = lireJetons();
  data.jetons ??= [];
  data.ruptures ??= [];
  const parValeur = new Map(); // famille|valeur → variable
  const noms = new Set(data.jetons.map((j) => j.variable));
  const groupeVersFamille = Object.fromEntries(Object.entries(GROUPES).map(([f, g]) => [g, f]));
  for (const j of data.jetons) {
    const famille = groupeVersFamille[j.groupe];
    if (famille) parValeur.set(`${famille}|${canonique(famille, j.valeur)}`, j.variable);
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
    if (famille === "ombre" || famille === "police" || famille === "courbe") index = compteur[famille] = (compteur[famille] ?? 0) + 1;
    let nom = nomJeton(famille, valeur, index);
    for (let k = 2; noms.has(nom); k++) nom = `${nomJeton(famille, valeur, index)}-${k}`;
    noms.add(nom);
    parValeur.set(cle, nom);
    data.jetons.push({ variable: nom, valeur, groupe: GROUPES[famille], role: "" });
    ajoutes++;
    return nom;
  };

  let remplacees = 0;
  const feuilles = fichiers(join(RACINE, "app/styles"), [".css"]).filter((f) => f !== CHEMIN_JETONS_CSS);
  const ruptures = new Set(data.ruptures.map((r) => r.valeur));
  for (const f of feuilles) {
    let texte = readFileSync(f, "utf8");
    const { declarations, preludes } = lireCss(texte);
    for (const p of preludes) for (const l of longueursPrelude(p.text)) ruptures.add(l);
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
  const px = (s) => parseFloat(s) * (/r?em$/.test(s) ? 16 : 1);
  data.ruptures = [...ruptures]
    .sort((a, b) => px(a) - px(b))
    .map((valeur) => data.ruptures.find((r) => r.valeur === valeur) ?? { valeur, role: "" });
  // Ordre stable : par groupe, puis par valeur numérique.
  const ordreGroupe = Object.values(GROUPES);
  const rang = (j) => {
    const i = ordreGroupe.indexOf(j.groupe);
    return i < 0 ? -1 : i;
  };
  const primitives = data.jetons.filter((j) => rang(j) >= 0);
  const roles = data.jetons.filter((j) => rang(j) < 0);
  primitives.sort((a, b) => rang(a) - rang(b) || cleTri(a).localeCompare(cleTri(b), "fr", { numeric: true }));
  data.jetons = [...primitives, ...roles];
  ecrireJetons(data);
  const { css, ts } = generer(data);
  writeFileSync(CHEMIN_JETONS_CSS, css);
  writeFileSync(TS, ts);
  return { remplacees, ajoutes };
}

function cleTri(j) {
  if (j.groupe === GROUPES.couleur) return nomCouleur(j.valeur);
  const n = parseFloat(j.valeur);
  return Number.isNaN(n) ? j.variable : `${n < 0 ? "-" : "+"}${String(Math.abs(n).toFixed(3)).padStart(12, "0")} ${j.valeur}`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const { remplacees, ajoutes } = corriger();
  console.log(`${remplacees} valeur(s) remplacée(s) par un jeton, ${ajoutes} jeton(s) ajouté(s) à app/design/jetons.json.`);
}
