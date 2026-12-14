// Jetons du design system : lecture de app/design/jetons.json (la source
// unique) et génération de app/styles/jetons.css et app/design/jetons.ts.
//
//   node scripts/design-system/jetons.mjs            régénère les deux fichiers
//   node scripts/design-system/jetons.mjs --verifier refuse s'ils ne sont pas à jour
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const SOURCE = join(RACINE, "app/design/jetons.json");
export const CSS = join(RACINE, "app/styles/jetons.css");
export const TS = join(RACINE, "app/design/jetons.ts");

export const GROUPES = {
  couleur: "Couleurs",
  espace: "Espacements",
  taille: "Dimensions",
  texte: "Tailles de texte",
  graisse: "Graisses",
  interligne: "Interlignes",
  approche: "Approche des lettres",
  rayon: "Rayons",
  trait: "Traits",
  ombre: "Ombres",
  police: "Polices",
  duree: "Durées",
  courbe: "Courbes",
  angle: "Angles",
  echelle: "Échelles",
  opacite: "Opacités",
  plan: "Plans (z-index)",
  nombre: "Nombres",
};

export function lireJetons() {
  if (!existsSync(SOURCE)) return { jetons: [], ruptures: [] };
  return JSON.parse(readFileSync(SOURCE, "utf8"));
}

export function ecrireJetons(data) {
  writeFileSync(SOURCE, `${JSON.stringify(data, null, 2)}\n`);
}

const ENTETE =
  "Fichier généré par scripts/design-system/jetons.mjs depuis app/design/jetons.json.\n" +
  "Ne pas le modifier à la main : changer jetons.json (ou la page /mark) puis lancer npm run design:jetons.";

export function genererCss(data) {
  const lignes = [`/*\n * ${ENTETE.replace(/\n/g, "\n * ")}\n */`, ":root {"];
  let groupe = "";
  for (const j of data.jetons) {
    if (j.groupe !== groupe) {
      groupe = j.groupe;
      lignes.push(`  /* ${groupe} */`);
    }
    lignes.push(`  ${j.variable}: ${j.valeur};`);
  }
  lignes.push("}");
  for (const c of data.conditions ?? []) {
    lignes.push(`${c.condition} {`, "  :root {");
    for (const [v, val] of Object.entries(c.jetons)) lignes.push(`    ${v}: ${val};`);
    lignes.push("  }", "}");
  }
  return `${lignes.join("\n")}\n`;
}

export function genererTs(data) {
  const corps = data.jetons.map((j) => `  ${JSON.stringify(j.variable)}: ${JSON.stringify(j.valeur)},`).join("\n");
  return `// ${ENTETE.replace(/\n/g, "\n// ")}
//
// Pour le code qui ne lit pas le CSS (courriels, PDF, SVG générés, données
// par défaut) : jeton("--couleur-16181a") rend la valeur, var() résolus.

export const JETONS = {
${corps}
} as const;

export type NomJeton = keyof typeof JETONS;

/** Valeur d'un jeton, les var(--…) qu'elle contient remplacés par leur valeur. */
export function jeton(nom: NomJeton): string {
  let v: string = JETONS[nom];
  for (let k = 0; k < 8 && v.includes("var("); k++) {
    v = v.replace(/var\\((--[\\w-]+)(?:,[^)]*)?\\)/g, (_m, n: string) => (JETONS as Record<string, string>)[n] ?? _m);
  }
  return v;
}

/** Points de rupture admis dans les @media et @container. */
export const RUPTURES = ${JSON.stringify((data.ruptures ?? []).map((r) => r.valeur))} as const;
`;
}

export function generer(data = lireJetons()) {
  return { css: genererCss(data), ts: genererTs(data) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { css, ts } = generer();
  if (process.argv.includes("--verifier")) {
    const ok = existsSync(CSS) && readFileSync(CSS, "utf8") === css && existsSync(TS) && readFileSync(TS, "utf8") === ts;
    if (!ok) {
      console.error("ALERTE ROUGE : app/styles/jetons.css ou app/design/jetons.ts ne suit plus app/design/jetons.json. Lancer npm run design:jetons.");
      process.exit(1);
    }
    console.log("Jetons générés à jour.");
  } else {
    writeFileSync(CSS, css);
    writeFileSync(TS, ts);
    console.log(`Jetons écrits : ${CSS.replace(RACINE + "/", "")}, ${TS.replace(RACINE + "/", "")}`);
  }
}
