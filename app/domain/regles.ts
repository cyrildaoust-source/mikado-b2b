/**
 * Règles du design (page /mark, Cyril, 14/12/2026 : « tout définir une bonne
 * fois pour toutes, et ensuite tout va devoir respecter ça »).
 *
 * Deux sources versionnées :
 * - app/design/jetons.json : les jetons (couleurs…), une variable CSS chacun ;
 * - app/design/composants.json : les boutons, variante par variante et état
 *   par état, chaque valeur étant la clé d'un jeton de couleur.
 *
 * Par-dessus, des surcharges enregistrées en base depuis /mark : elles
 * s'appliquent à tout l'outil sans déploiement (root.tsx les pose en :root),
 * et /mark les exporte en JSON pour les reporter dans le code.
 */
import jetonsJson from "../design/jetons.json";
import composantsJson from "../design/composants.json";

export type JetonCouleur = {
  cle: string;
  variable: string;
  /** Couleur rendue, var() résolus : #rrggbb. */
  valeur: string;
  role: string;
  groupe: string;
};

type JetonBrut = {
  variable: string;
  valeur: string;
  role?: string;
  groupe?: string;
};
const BRUTS = (jetonsJson as { jetons: JetonBrut[] }).jetons;
const PAR_VARIABLE = new Map(BRUTS.map((j) => [j.variable, j.valeur]));

/** Valeur rendue d'un jeton, var() résolus (même règle que jeton() de app/design/jetons.ts). */
function resoudre(variable: string): string {
  let v = PAR_VARIABLE.get(variable) ?? "";
  for (let k = 0; k < 8 && v.includes("var("); k++)
    v = v.replace(
      /var\((--[\w-]+)(?:,[^)]*)?\)/g,
      (m, n: string) => PAR_VARIABLE.get(n) ?? m,
    );
  return v.trim().toLowerCase();
}

/** Groupes de rôle dont les couleurs se règlent sur /mark. */
const GROUPES_COULEUR = ["Marque", "Fonds", "Encre", "Filets", "États"];
const ROLES = new Set(
  BRUTS.filter((j) => GROUPES_COULEUR.includes(j.groupe ?? "")).map(
    (j) => j.variable,
  ),
);

// Couleurs de rôle seulement : les primitives (--couleur-xxxxxx) se règlent à
// travers elles, et un alias (--primary = var(--mikado)) suit son jeton.
export const JETONS: JetonCouleur[] = BRUTS.filter(
  (j) =>
    ROLES.has(j.variable) &&
    !ROLES.has(j.valeur.match(/^var\((--[\w-]+)\)$/)?.[1] ?? "") &&
    /^#[0-9a-f]{6}$/.test(resoudre(j.variable)),
).map((j) => ({
  cle: j.variable.slice(2),
  variable: j.variable,
  valeur: resoudre(j.variable),
  role: j.role ?? "",
  groupe: j.groupe ?? "Autres",
}));

export const GROUPES = GROUPES_COULEUR.filter((g) => JETONS.some((j) => j.groupe === g));

export type Etat = { cle: string; nom: string; selecteur?: string };
export type Propriete = { cle: string; nom: string; css: string };
export type Bouton = {
  cle: string;
  nom: string;
  classe: string;
  usage: string;
  note?: string;
  etats: Record<string, Record<string, string>>;
};

export const ETATS: Etat[] = composantsJson.etats;
export const PROPRIETES: Propriete[] = composantsJson.proprietes;
export const BOUTONS: Bouton[] = composantsJson.boutons;
export const COMMUNS = composantsJson.communs;

/** Valeur d'un bouton qui n'est pas un jeton. */
export const TRANSPARENT = "transparent";

/** Variable CSS d'une propriété de bouton : --bouton-principal-survol-fond. */
export const varBouton = (bouton: string, etat: string, prop: string) =>
  `--bouton-${bouton}${etat === "repos" ? "" : `-${etat}`}-${prop}`;

/**
 * Surcharges enregistrées depuis /mark, par clé :
 * - « jeton:mikado » → « #1640a6 » ;
 * - « bouton:principal.survol.fond » → « mikado-hover » (clé de jeton).
 */
export type Surcharges = Record<string, string>;

export const cleJeton = (cle: string) => `jeton:${cle}`;
export const cleBouton = (b: string, e: string, p: string) =>
  `bouton:${b}.${e}.${p}`;

const HEX = /^#[0-9a-f]{6}$/i;

export function couleurs(s: Surcharges = {}): Map<string, string> {
  return new Map(JETONS.map((j) => [j.cle, s[cleJeton(j.cle)] ?? j.valeur]));
}

export function valeurBouton(
  b: Bouton,
  etat: string,
  prop: string,
  s: Surcharges = {},
) {
  return (
    s[cleBouton(b.cle, etat, prop)] ?? b.etats[etat]?.[prop] ?? TRANSPARENT
  );
}

const refJeton = (cle: string) => {
  if (cle === TRANSPARENT) return TRANSPARENT;
  const j = JETONS.find((t) => t.cle === cle);
  return j ? `var(${j.variable})` : TRANSPARENT;
};

/** Déclarations des variables des boutons (valeurs du code + surcharges). */
export function declarationsBoutons(s: Surcharges = {}): [string, string][] {
  const out: [string, string][] = [];
  for (const b of BOUTONS)
    for (const e of ETATS)
      for (const p of PROPRIETES)
        out.push([
          varBouton(b.cle, e.cle, p.cle),
          refJeton(valeurBouton(b, e.cle, p.cle, s)),
        ]);
  out.push(["--bouton-focus", refJeton(COMMUNS.focus.jeton)]);
  out.push(["--bouton-desactive-opacite", `var(--${COMMUNS.desactive.jeton})`]);
  return out;
}

/** Feuille app/styles/regles.css, générée par scripts/regles-css.ts. */
export function feuilleRegles(): string {
  const lignes = declarationsBoutons().map(([k, v]) => `  ${k}: ${v};`);
  return [
    "/*",
    " * Fichier généré par scripts/regles-css.ts depuis app/design/composants.json :",
    " * ne pas modifier à la main. Les règles se lisent et se changent sur /mark.",
    " */",
    ":root {",
    ...lignes,
    "}",
    "",
  ].join("\n");
}

/**
 * Surcharges posées en :root au chargement de chaque page. Seules les
 * valeurs valides passent : une clé inconnue ou une couleur mal formée est
 * ignorée, jamais recopiée dans la page.
 */
export function cssSurcharges(s: Surcharges): string {
  const decl: string[] = [];
  for (const j of JETONS) {
    const v = s[cleJeton(j.cle)]?.toLowerCase();
    if (v && HEX.test(v) && v !== j.valeur) decl.push(`${j.variable}:${v}`);
  }
  const defaut = new Map(declarationsBoutons());
  for (const [k, v] of declarationsBoutons(s))
    if (defaut.get(k) !== v) decl.push(`${k}:${v}`);
  return decl.length ? `:root{${decl.join(";")}}` : "";
}

/* ------------------------------------------------------------------ */
/* Contraste (WCAG 2.1)                                                */
/* ------------------------------------------------------------------ */
const lum = (hex: string) => {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

export function contraste(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
}

/** Seuil AA pour un texte de 13 px : 4,5 pour 1. */
export const SEUIL = 4.5;

/** Fond réel d'un bouton : le sien, ou la surface s'il est transparent. */
function fondReel(
  b: Bouton,
  etat: string,
  c: Map<string, string>,
  s: Surcharges,
) {
  const f = valeurBouton(b, etat, "fond", s);
  return c.get(f === TRANSPARENT ? "surface" : f);
}

export type Constat = { cle: string; message: string };

/**
 * Ce qui empêche d'enregistrer : valeur mal formée, jeton inconnu, texte
 * illisible sur son fond. Une règle qui ne passe pas ne s'applique pas.
 */
export function constats(s: Surcharges): Constat[] {
  const out: Constat[] = [];
  const cles = new Set(JETONS.map((j) => j.cle));
  for (const [k, v] of Object.entries(s)) {
    if (k.startsWith("jeton:")) {
      if (!cles.has(k.slice(6)))
        out.push({ cle: k, message: `Jeton inconnu : ${k.slice(6)}` });
      else if (!HEX.test(v))
        out.push({
          cle: k,
          message: `${k.slice(6)} : « ${v} » n'est pas une couleur #rrggbb`,
        });
    } else if (k.startsWith("bouton:")) {
      const [b, e, p] = k.slice(7).split(".");
      if (
        !BOUTONS.some((x) => x.cle === b) ||
        !ETATS.some((x) => x.cle === e) ||
        !PROPRIETES.some((x) => x.cle === p)
      )
        out.push({
          cle: k,
          message: `Règle de bouton inconnue : ${k.slice(7)}`,
        });
      else if (v !== TRANSPARENT && !cles.has(v))
        out.push({
          cle: k,
          message: `${k.slice(7)} : « ${v} » n'est pas un jeton de couleur`,
        });
    } else out.push({ cle: k, message: `Clé inconnue : ${k}` });
  }
  if (out.length) return out;
  const c = couleurs(s);
  for (const b of BOUTONS)
    for (const e of ETATS) {
      const texte = c.get(valeurBouton(b, e.cle, "texte", s));
      const fond = fondReel(b, e.cle, c, s);
      if (!texte || !fond) {
        out.push({
          cle: cleBouton(b.cle, e.cle, "texte"),
          message: `Bouton ${b.nom.toLowerCase()} (${e.nom.toLowerCase()}) : texte transparent`,
        });
        continue;
      }
      const r = contraste(texte, fond);
      if (r < SEUIL)
        out.push({
          cle: cleBouton(b.cle, e.cle, "texte"),
          message: `Bouton ${b.nom.toLowerCase()} (${e.nom.toLowerCase()}) : contraste ${String(r).replace(".", ",")} pour 1, il faut ${String(SEUIL).replace(".", ",")} au moins`,
        });
    }
  return out;
}

/** Ne garde que ce qui diffère du code : une valeur revenue au code s'efface. */
export function nettoyer(s: Surcharges): Surcharges {
  const out: Surcharges = {};
  for (const [k, raw] of Object.entries(s)) {
    const v = raw.trim().toLowerCase();
    if (k.startsWith("jeton:")) {
      const j = JETONS.find((t) => t.cle === k.slice(6));
      if (!j || v !== j.valeur) out[k] = v;
    } else if (k.startsWith("bouton:")) {
      const [b, e, p] = k.slice(7).split(".");
      const bt = BOUTONS.find((x) => x.cle === b);
      if (!bt || bt.etats[e]?.[p] !== v) out[k] = v;
    } else out[k] = v;
  }
  return out;
}

/**
 * Export pour le code : les deux fichiers JSON avec les surcharges reportées,
 * à recopier dans app/design/ puis « npm run regles:css ».
 */
export function exporter(s: Surcharges) {
  const jetons = structuredClone(jetonsJson) as { jetons: JetonBrut[] };
  for (const j of jetons.jetons) {
    const v = s[cleJeton(j.variable.slice(2))];
    if (!v) continue;
    // La primitive de même couleur si elle existe, sinon la couleur elle-même.
    const primitive = `--couleur-${v.slice(1)}`;
    j.valeur = PAR_VARIABLE.has(primitive) ? `var(${primitive})` : v;
  }
  const composants = structuredClone(composantsJson);
  for (const b of composants.boutons as Bouton[])
    for (const e of ETATS)
      for (const p of PROPRIETES) {
        const v = s[cleBouton(b.cle, e.cle, p.cle)];
        if (v) b.etats[e.cle][p.cle] = v;
      }
  return { jetons, composants };
}
