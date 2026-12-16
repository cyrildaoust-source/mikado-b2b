/**
 * Règles du design (page /mark, Cyril, 14/12/2026 : « tout définir une bonne
 * fois pour toutes, et ensuite tout va devoir respecter ça »).
 *
 * Deux sources versionnées :
 * - app/design/jetons.json : les jetons, une variable CSS chacun ;
 * - app/design/composants.json : ce que /mark montre et règle (couleurs de
 *   rôle, boutons état par état, mesures, paires de contraste).
 *
 * Par-dessus, des surcharges enregistrées en base depuis /mark : elles
 * s'appliquent à tout l'outil sans déploiement (root.tsx les pose en :root),
 * et /mark les exporte pour les reporter dans le code.
 */
import { z } from "zod";
import jetonsJson from "../design/jetons.json";
import composantsJson from "../design/composants.json";

// Ces deux fichiers versionnés sont validés à la compilation et sur le serveur.
// L’éditeur utilise les mêmes données sans réembarquer Zod dans le navigateur.
function lireSources() {
  const jetonBrut = z.object({
    variable: z.string(),
    valeur: z.string(),
    role: z.string().optional(),
    groupe: z.string().optional(),
  });
  const jetons = z.object({ jetons: z.array(jetonBrut) }).parse(jetonsJson).jetons;
  const etat = z.object({ cle: z.string(), nom: z.string(), alias: z.string().optional() });
  const propriete = z.object({ cle: z.string(), nom: z.string(), css: z.string() });
  const bouton = z.object({
    cle: z.string(),
    nom: z.string(),
    classe: z.string(),
    usage: z.string(),
    note: z.string().optional(),
    exemple: z.string().optional(),
    /** « boutons » ou « composants » : la section de /mark qui la montre. */
    section: z.string().optional(),
    /** Mots qui la font trouver par la recherche (hover, inline…). */
    alias: z.string().optional(),
    etats: z.record(z.string(), z.record(z.string(), z.string())),
  });
  const mesure = z.object({
    cle: z.string(),
    nom: z.string(),
    groupe: z.string(),
    famille: z.string(),
    apercu: z.string(),
    exemple: z.string().optional(),
    note: z.string().optional(),
    echelle: z.array(z.string()).optional(),
    /** Graisse avec laquelle ce texte s'affiche dans l'outil, pour l'aperçu. */
    graisse: z.string().optional(),
    /** Valeur des composants shadcn/ui quand elle diffère de celle d'origine : à trancher. */
    shadcn: z.string().optional(),
  });
  const commun = z.object({ nom: z.string(), jeton: z.string(), usage: z.string() });
  /** app/design/composants.json, lu une fois au chargement. */
  const composants = z
    .object({
      etats: z.array(etat),
      proprietes: z.array(propriete),
      boutons: z.array(bouton),
      communs: z.object({ focus: commun, desactive: commun }),
      couleurs: z.record(
        z.string(),
        z.object({ nom: z.string(), groupe: z.string(), role: z.string(), encre: z.string().optional() }),
      ),
      paires: z.array(z.tuple([z.string(), z.string()])),
      mesures: z.array(mesure),
      liees: z.record(z.string(), z.array(z.string())),
      noms: z.record(z.string(), z.string()),
      fixes: z.array(z.object({ regle: z.string(), controle: z.string() })),
    })
    .parse(composantsJson);
  return { jetons, composants };
}

type Sources = ReturnType<typeof lireSources>;
const fichiers = { jetons: jetonsJson.jetons, composants: composantsJson };
const { jetons: BRUTS, composants: COMPOSANTS }: Sources = import.meta.env?.SSR === false
  // SAFETY: les fichiers importés sont ceux validés par lireSources lors du build (stylesDessin).
  ? fichiers as typeof fichiers & Sources
  : lireSources();
const PAR_VARIABLE = new Map(BRUTS.map((j) => [j.variable, j.valeur]));

/**
 * Surcharges enregistrées depuis /mark, par clé :
 * - « jeton:mikado » → « #1640a6 » ;
 * - « bouton:principal.survol.fond » → « mikado-hover » (clé de jeton) ;
 * - « mesure:t-title » → « --texte-24 » (primitive) ;
 * - « commun:focus » → « mikado » ; « commun:desactive » → « --opacite-0-5 ».
 */
export type Surcharges = Record<string, string>;

export const cleJeton = (cle: string) => `jeton:${cle}`;
export const cleBouton = (b: string, e: string, p: string) => `bouton:${b}.${e}.${p}`;
export const cleMesure = (cle: string) => `mesure:${cle}`;
export const CLE_FOCUS = "commun:focus";
export const CLE_DESACTIVE = "commun:desactive";

/** Valeur rendue d'un jeton, var() résolus (même règle que jeton() de app/design/jetons.ts). */
export function resoudre(variable: string, s: Surcharges = {}): string {
  const lire = (n: string) => {
    const cle = n.slice(2);
    if (s[cleJeton(cle)]) return s[cleJeton(cle)];
    if (s[cleMesure(cle)]) return `var(${s[cleMesure(cle)]})`;
    return PAR_VARIABLE.get(n);
  };
  let v = lire(variable) ?? "";
  for (let k = 0; k < 8 && v.includes("var("); k++)
    v = v.replace(/var\((--[\w-]+)(?:,[^)]*)?\)/g, (m, n: string) => lire(n) ?? m);
  return v.trim().toLowerCase();
}

/* ------------------------------------------------------------------ */
/* Couleurs                                                            */
/* ------------------------------------------------------------------ */
export type JetonCouleur = {
  cle: string;
  variable: string;
  /** Couleur du code, var() résolus : #rrggbb. */
  valeur: string;
  nom: string;
  role: string;
  groupe: string;
  /** Pour un fond accentué : l'encre qui se pose dessus. */
  encre?: string;
};

const LIBELLES = COMPOSANTS.couleurs;

/** Familles de couleurs proposées pour chaque propriété d'un bouton (un gris de bordure peut servir de fond appuyé). */
export const PROPRIETE_GROUPES: ReadonlyMap<string, readonly string[]> = new Map([
  ["fond", ["Fonds", "Fonds accentués", "Bordures", "Marque", "Textes", "États"]],
  ["texte", ["Textes", "Marque", "États"]],
  ["filet", ["Bordures", "Marque", "Textes", "États"]],
]);
export const GROUPES = ["Marque", "Fonds", "Fonds accentués", "Textes", "Bordures", "États", "Devis et PDF"];

export const JETONS: JetonCouleur[] = Object.entries(LIBELLES)
  .filter(([cle]) => PAR_VARIABLE.has(`--${cle}`))
  .map(([cle, l]) => {
    const jeton: JetonCouleur = {
      cle,
      variable: `--${cle}`,
      valeur: resoudre(`--${cle}`),
      nom: l.nom,
      role: l.role,
      groupe: l.groupe,
    };
    if (l.encre) jeton.encre = l.encre;
    return jeton;
  });

/* ------------------------------------------------------------------ */
/* Boutons                                                             */
/* ------------------------------------------------------------------ */
export type Etat = Sources["composants"]["etats"][number];
export type Propriete = Sources["composants"]["proprietes"][number];
export type Bouton = Sources["composants"]["boutons"][number];

export const ETATS = COMPOSANTS.etats;
export const PROPRIETES = COMPOSANTS.proprietes;
export const BOUTONS = COMPOSANTS.boutons;
export const COMMUNS = COMPOSANTS.communs;
export const PAIRES = COMPOSANTS.paires;

/** États réglés pour un bouton (le choix sélectionné n'a que « au repos »). */
export const etatsDe = (b: Bouton) => ETATS.filter((e) => b.etats[e.cle]);

/** Valeurs d'un composant qui ne sont pas des jetons. */
export const TRANSPARENT = "transparent";
/** Texte d'un lien : la couleur du texte qui l'entoure. */
export const HERITE = "herite";

export const FIXES = COMPOSANTS.fixes;
export type RegleFixe = (typeof FIXES)[number];
const NOMS = COMPOSANTS.noms;
const LIEES = COMPOSANTS.liees;

/** Variable CSS d'une propriété de bouton : --bouton-principal-survol-fond. */
export const varBouton = (bouton: string, etat: string, prop: string) =>
  `--bouton-${bouton}${etat === "repos" ? "" : `-${etat}`}-${prop}`;

/* ------------------------------------------------------------------ */
/* Mesures : typographie, tailles, rayons, espacements, ombres          */
/* ------------------------------------------------------------------ */
export type Mesure = Sources["composants"]["mesures"][number];
export const MESURES = COMPOSANTS.mesures;
export const GROUPES_MESURES = [...new Set(MESURES.map((m) => m.groupe))];

/** Échelle proposée pour une mesure : une liste fermée, dans l'ordre. */
export function choixMesure(m: Mesure): { variable: string; valeur: string }[] {
  const liste = m.echelle ?? BRUTS.filter((j) => j.groupe === m.famille).map((j) => j.variable);
  const code = PAR_VARIABLE.get(`--${m.cle}`)?.match(/^var\((--[\w-]+)\)$/)?.[1];
  const avecCode = code && !liste.includes(code) ? [...liste, code] : liste;
  return avecCode.filter((v) => PAR_VARIABLE.has(v)).map((v) => ({ variable: v, valeur: PAR_VARIABLE.get(v)! }));
}

/**
 * Valeur posée pour une mesure : var(--primitive) pour un rôle (--t-title),
 * la valeur elle-même pour une primitive réglée (--graisse-600 : 700), pour
 * qu'une graisse n'en entraîne jamais une autre.
 */
function valeurMesure(m: Mesure, v: string): string {
  return primitiveMesure(m) === `--${m.cle}` ? (PAR_VARIABLE.get(v) ?? v) : `var(${v})`;
}

/** Primitive du code pour une mesure (--texte-22 pour --t-title). */
export function primitiveMesure(m: Mesure): string {
  const brute = PAR_VARIABLE.get(`--${m.cle}`) ?? "";
  // Une primitive réglée elle-même (les graisses) : sa valeur du code est elle-même.
  return brute.match(/^var\((--[\w-]+)\)$/)?.[1] ?? `--${m.cle}`;
}

/* ------------------------------------------------------------------ */
/* Valeurs                                                             */
/* ------------------------------------------------------------------ */
const HEX = /^#[0-9a-f]{6}$/i;
export const estHex = (v: string) => HEX.test(v);

export function couleurs(s: Surcharges = {}): Map<string, string> {
  return new Map(JETONS.map((j) => [j.cle, (s[cleJeton(j.cle)] ?? j.valeur).toLowerCase()]));
}

export function valeurBouton(b: Bouton, etat: string, prop: string, s: Surcharges = {}) {
  return s[cleBouton(b.cle, etat, prop)] ?? b.etats[etat]?.[prop] ?? TRANSPARENT;
}

export const focus = (s: Surcharges = {}) => s[CLE_FOCUS] ?? COMMUNS.focus.jeton;
export const desactive = (s: Surcharges = {}) => s[CLE_DESACTIVE] ?? `--${COMMUNS.desactive.jeton}`;
export const OPACITES = BRUTS.filter((j) => j.groupe === "Opacités").map((j) => ({
  variable: j.variable,
  valeur: j.valeur,
}));

/** Un désactivé doit se distinguer de l'actif (au plus 0,6) et rester lisible (au moins 0,3). */
export const OPACITES_DESACTIVE = OPACITES.filter((o) => Number(o.valeur) >= 0.3 && Number(o.valeur) <= 0.6);

const refJeton = (cle: string) => {
  if (cle === TRANSPARENT) return TRANSPARENT;
  if (cle === HERITE) return "inherit";
  return PAR_VARIABLE.has(`--${cle}`) ? `var(--${cle})` : TRANSPARENT;
};

/** Déclarations des variables des boutons (valeurs du code + surcharges). */
export function declarationsBoutons(s: Surcharges = {}): [string, string][] {
  const out: [string, string][] = [];
  for (const b of BOUTONS)
    for (const e of etatsDe(b))
      for (const p of PROPRIETES)
        out.push([varBouton(b.cle, e.cle, p.cle), refJeton(valeurBouton(b, e.cle, p.cle, s))]);
  out.push(["--bouton-focus", refJeton(focus(s))]);
  out.push(["--bouton-desactive-opacite", `var(${desactive(s)})`]);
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

/** Déclarations des couleurs et mesures changées (sans les boutons). */
/**
 * Au doigt, une commande garde la cible au doigt même si sa hauteur est
 * réglée plus bas : --plancher-doigt n'existe que sur écran tactile (charte.css).
 */
const AU_DOIGT = new Set(["control", "compact"]);
const plancher = (cle: string, v: string) => (AU_DOIGT.has(cle) ? `max(${v}, var(--plancher-doigt, ${v}))` : v);

function declarationsJetons(s: Surcharges): [string, string][] {
  const out: [string, string][] = [];
  for (const j of JETONS) {
    const v = s[cleJeton(j.cle)]?.toLowerCase();
    if (v && HEX.test(v) && v !== j.valeur) out.push([j.variable, v]);
  }
  for (const m of MESURES) {
    const v = s[cleMesure(m.cle)];
    if (v && v !== primitiveMesure(m) && choixMesure(m).some((c) => c.variable === v))
      out.push([`--${m.cle}`, plancher(m.cle, valeurMesure(m, v))]);
  }
  return out;
}

/**
 * Surcharges posées en :root au chargement de chaque page. Seules les
 * valeurs valides passent : une clé inconnue ou une couleur mal formée est
 * ignorée, jamais recopiée dans la page.
 */
export function cssSurcharges(s: Surcharges): string {
  const decl = declarationsJetons(s).map(([k, v]) => `${k}:${v}`);
  const defaut = new Map(declarationsBoutons());
  for (const [k, v] of declarationsBoutons(s)) if (defaut.get(k) !== v) decl.push(`${k}:${v}`);
  return decl.length ? `:root{${decl.join(";")}}` : "";
}

/**
 * Variables qui dérivent d'un jeton réglable (--primary = var(--mikado),
 * --focus, --mikado-ring…). Calculées une fois sur :root, elles ne suivraient
 * pas un aperçu posé plus bas dans la page : /mark les redéclare avec lui.
 */
const DERIVEES: [string, string][] = (() => {
  // Les couleurs des boutons aussi : --mikado-ring et --focus suivent le contour au clavier.
  const sources = new Set([
    ...JETONS.map((j) => j.variable),
    ...MESURES.map((m) => `--${m.cle}`),
    ...declarationsBoutons().map(([k]) => k),
  ]);
  const out: [string, string][] = [];
  let ajout = true;
  while (ajout) {
    ajout = false;
    for (const j of BRUTS) {
      if (sources.has(j.variable)) continue;
      const refs = [...j.valeur.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]);
      if (refs.some((r) => sources.has(r))) {
        sources.add(j.variable);
        out.push([j.variable, j.valeur]);
        ajout = true;
      }
    }
  }
  return out;
})();

/** Style de l'aperçu en direct : toutes les valeurs en cours, dérivées comprises. */
export function styleApercu(s: Surcharges, enregistrees: Surcharges = {}) {
  const v: Record<string, string> = {};
  const c = couleurs(s);
  for (const j of JETONS) v[j.variable] = c.get(j.cle)!;
  for (const m of MESURES) {
    // Une mesure ni changée ni enregistrée suit la page : sur tablette, les
    // commandes y passent à la taille du doigt, l'aperçu doit en faire autant.
    const k = cleMesure(m.cle);
    if (s[k] === undefined && enregistrees[k] === undefined) continue;
    const x = s[k] ?? primitiveMesure(m);
    // Une primitive non changée (graisse) garde sa valeur : var() sur elle-même l'annulerait.
    if (x !== `--${m.cle}`) v[`--${m.cle}`] = plancher(m.cle, valeurMesure(m, x));
  }
  for (const [k, x] of DERIVEES) v[k] = x;
  for (const [k, x] of declarationsBoutons(s)) v[k] = x;
  return v;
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
  if (!HEX.test(a) || !HEX.test(b)) return 0;
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
}

/** Seuil AA pour un texte de 13 px : 4,5 pour 1. */
export const SEUIL = 4.5;

/** Fond réel d'un bouton : le sien, ou la surface s'il est transparent. */
/** Fonds sur lesquels un bouton se pose : une carte, le fond de page. */
export const FONDS_AUTOUR = ["surface", "ground"] as const;
export function fondReel(b: Bouton, etat: string, c: Map<string, string>, s: Surcharges, autour = "surface") {
  const f = valeurBouton(b, etat, "fond", s);
  return c.get(f === TRANSPARENT ? autour : f);
}

export type Constat = { cle: string; message: string };

/** Arrondi vers le bas : 4,47 s'affiche 4,4 et ne passe jamais pour le seuil de 4,5. */
export const virgule = (n: number) => (Math.floor(n * 10 + 1e-9) / 10).toFixed(1).replace(".", ",");
export const nomCouleur = (cle: string) =>
  cle === TRANSPARENT ? "Aucun" : cle === HERITE ? "Couleur du texte autour" : (LIBELLES[cle]?.nom ?? cle);
/** « Bleu Mikado » → « bleu Mikado » : seule la première lettre passe en minuscule. */
export const minuscule = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/**
 * Ce qui empêche d'enregistrer : valeur mal formée, jeton inconnu, texte
 * illisible sur son fond. Une règle qui ne passe pas ne s'applique pas.
 */
/** Contraste minimal du soulignement d'un lien sur une carte. */
export const SOULIGNE = 2;

export function constats(s: Surcharges): Constat[] {
  const out: Constat[] = [];
  const cles = new Set(JETONS.map((j) => j.cle));
  for (const [k, v] of Object.entries(s)) {
    if (k.startsWith("jeton:")) {
      if (!cles.has(k.slice(6))) out.push({ cle: k, message: `Couleur inconnue : ${k.slice(6)}` });
      else if (!HEX.test(v))
        out.push({
          cle: k,
          message: `${nomCouleur(k.slice(6))} : « ${v} » n'est pas une couleur (#rrggbb)`,
        });
    } else if (k.startsWith("bouton:")) {
      const [b, e, p] = k.slice(7).split(".");
      const bt = BOUTONS.find((x) => x.cle === b);
      if (!bt || !bt.etats[e] || !PROPRIETES.some((x) => x.cle === p))
        out.push({ cle: k, message: `Règle inconnue : ${k.slice(7)}` });
      else if (v !== TRANSPARENT && !(v === HERITE && p === "texte") && !cles.has(v))
        out.push({
          cle: k,
          message: `${libelle(k)} : « ${v} » n'est pas une couleur de la charte`,
        });
    } else if (k.startsWith("mesure:")) {
      const m = MESURES.find((x) => x.cle === k.slice(7));
      if (!m || !choixMesure(m).some((c) => c.variable === v))
        out.push({ cle: k, message: `Mesure inconnue : ${k.slice(7)} = ${v}` });
    } else if (k === CLE_FOCUS) {
      if (!cles.has(v))
        out.push({
          cle: k,
          message: `${COMMUNS.focus.nom} : « ${v} » n'est pas une couleur de la charte`,
        });
    } else if (k === CLE_DESACTIVE) {
      if (!OPACITES_DESACTIVE.some((o) => o.variable === v))
        out.push({
          cle: k,
          message: `Désactivé : « ${v} » n'est pas une opacité permise (de 0,3 à 0,6)`,
        });
    } else out.push({ cle: k, message: `Clé inconnue : ${k}` });
  }
  if (out.length) return out;
  const c = couleurs(s);
  for (const b of BOUTONS)
    for (const e of etatsDe(b)) {
      if (valeurBouton(b, e.cle, "texte", s) === HERITE) continue;
      const texte = c.get(valeurBouton(b, e.cle, "texte", s));
      const cle = cleBouton(b.cle, e.cle, "texte");
      // Sans fond propre, le bouton se pose sur une carte ou sur le fond de page : les deux comptent.
      const fonds = FONDS_AUTOUR.map((f) => [f, fondReel(b, e.cle, c, s, f)] as const);
      if (!texte || fonds.some(([, f]) => !f)) {
        out.push({
          cle,
          message: `${b.nom} (${e.nom.toLowerCase()}) : le texte ne peut pas être transparent`,
        });
        continue;
      }
      const [pire, r] = fonds
        .map(([f, x]) => [f, contraste(texte, x!)] as const)
        .reduce((a, x) => (x[1] < a[1] ? x : a));
      if (r < SEUIL)
        out.push({
          cle,
          message: `${b.nom} (${e.nom.toLowerCase()}) : texte illisible${valeurBouton(b, e.cle, "fond", s) === TRANSPARENT ? ` ${pire === "ground" ? "sur le fond de page" : "sur une carte"}` : ""}, ${virgule(r)} pour 1 (il faut ${virgule(SEUIL)})`,
        });
    }
  // Garde-fous des tailles : doigt, lecture, hiérarchie des titres.
  const px = (cle: string) => {
    const m = MESURES.find((x) => x.cle === cle);
    return m ? parseFloat(resoudre(s[cleMesure(cle)] ?? primitiveMesure(m), s)) : NaN;
  };
  const nomMesure = (cle: string) => MESURES.find((x) => x.cle === cle)?.nom ?? cle;
  if (px("touch") < 44)
    out.push({
      cle: cleMesure("touch"),
      message: `${nomMesure("touch")} : 44 px au moins, sinon le doigt rate sa cible`,
    });
  if (px("t-body") < 12)
    out.push({ cle: cleMesure("t-body"), message: `${nomMesure("t-body")} : 12 px au moins pour rester lisible` });
  if (px("t-small") < 11)
    out.push({ cle: cleMesure("t-small"), message: `${nomMesure("t-small")} : 11 px au moins pour rester lisible` });
  if (px("t-section") > px("t-title"))
    out.push({
      cle: cleMesure("t-section"),
      message: `${nomMesure("t-section")} plus grand que le ${minuscule(nomMesure("t-title"))} : la hiérarchie s'inverse`,
    });
  const teinte = (cle: string) => nomTeinte(c.get(cle) ?? "").split(" ")[0];
  // La couleur d'action ne doit pas ressembler à un message : rouge, vert ou orange.
  for (const [etat, sens] of [
    ["danger", "le rouge des actions qui suppriment"],
    ["ok", "le vert de ce qui est réussi"],
    ["warn", "l'orange des avertissements"],
  ] as const)
    if (c.has(etat) && teinte("mikado") === teinte(etat))
      out.push({ cle: cleJeton("mikado"), message: `${nomCouleur("mikado")} se confond avec ${sens}` });
  // Un lien prend la couleur du texte autour : seul son soulignement le montre.
  const lien = BOUTONS.find((x) => x.cle === "lien");
  if (lien) {
    const trait = valeurBouton(lien, "repos", "filet", s);
    const r = trait === TRANSPARENT ? 1 : contraste(c.get(trait) ?? "", c.get("surface") ?? "");
    if (r < SOULIGNE)
      out.push({
        cle: cleBouton("lien", "repos", "filet"),
        message: `${lien.nom} (au repos) : soulignement ${trait === TRANSPARENT ? "absent" : `trop pâle, ${virgule(r)} pour 1`}, le lien se confond avec le texte (il faut ${virgule(SOULIGNE)})`,
      });
  }
  for (const [encre, fond] of PAIRES) {
    const r = contraste(c.get(encre) ?? "", c.get(fond) ?? "");
    if (r < SEUIL)
      out.push({
        cle: cleJeton(encre),
        message: `« ${nomCouleur(encre)} » sur « ${nomCouleur(fond)} » : illisible, ${virgule(r)} pour 1 (il faut ${virgule(SEUIL)})`,
      });
  }
  for (const j of JETONS.filter((x) => x.groupe === "Fonds accentués")) {
    const r = contraste(c.get(j.cle) ?? "", c.get("surface") ?? "");
    if (r < ECART)
      out.push({
        cle: cleJeton(j.cle),
        message: `${j.nom} se confond avec le fond des cartes (${virgule(r)} pour 1, il faut ${virgule(ECART)})`,
      });
  }
  for (const f of FONDS_AUTOUR)
    if (contraste(c.get(focus(s)) ?? "", c.get(f) ?? "") < 3) {
      out.push({
        cle: CLE_FOCUS,
        message: `${COMMUNS.focus.nom} : trop pâle ${f === "ground" ? "sur le fond de page" : "sur une carte"} (${virgule(contraste(c.get(focus(s)) ?? "", c.get(f) ?? ""))} pour 1, il faut 3)`,
      });
      break;
    }
  return out;
}

/** Ne garde que ce qui diffère du code : une valeur revenue au code s'efface. */
export function nettoyer(s: Surcharges) {
  const out: Surcharges = {};
  for (const [k, raw] of Object.entries(s)) {
    const v = k.startsWith("mesure:") || k === CLE_DESACTIVE ? raw.trim() : raw.trim().toLowerCase();
    if (valeurCode(k) === v) continue;
    out[k] = v;
  }
  return out;
}

/** Libellé lisible d'une surcharge, pour le récapitulatif avant enregistrement. */
export function libelle(k: string): string {
  if (k.startsWith("jeton:")) return nomCouleur(k.slice(6));
  if (k.startsWith("bouton:")) {
    const [b, e, p] = k.slice(7).split(".");
    const bt = BOUTONS.find((x) => x.cle === b);
    const et = ETATS.find((x) => x.cle === e);
    const pr = PROPRIETES.find((x) => x.cle === p);
    return `${bt?.nom ?? b}, ${minuscule(et?.nom ?? e)} : ${minuscule(pr?.nom ?? p)}`;
  }
  if (k.startsWith("mesure:")) return MESURES.find((m) => m.cle === k.slice(7))?.nom ?? k.slice(7);
  if (k === CLE_FOCUS) return COMMUNS.focus.nom;
  if (k === CLE_DESACTIVE) return `${COMMUNS.desactive.nom} : opacité`;
  return k;
}

/** Valeur du code pour une clé de surcharge (pour « avant → après »). */
export function valeurCode(k: string): string {
  if (k.startsWith("jeton:")) return JETONS.find((j) => j.cle === k.slice(6))?.valeur ?? "";
  if (k.startsWith("bouton:")) {
    const [b, e, p] = k.slice(7).split(".");
    return BOUTONS.find((x) => x.cle === b)?.etats[e]?.[p] ?? "";
  }
  if (k.startsWith("mesure:")) {
    const m = MESURES.find((x) => x.cle === k.slice(7));
    return m ? primitiveMesure(m) : "";
  }
  if (k === CLE_FOCUS) return COMMUNS.focus.jeton;
  if (k === CLE_DESACTIVE) return `--${COMMUNS.desactive.jeton}`;
  return "";
}

/** Valeur lisible : une primitive par sa valeur (« --texte-22 » → « 22px »), une couleur par son nom. */
export function lisible(v: string): string {
  if (NOMS[v]) return NOMS[v];
  if (v.startsWith("--")) {
    const brute = PAR_VARIABLE.get(v) ?? v;
    if (v.startsWith("--opacite-")) return `${Math.round(parseFloat(brute) * 100)} %`;
    if (brute.length > 24) return v.slice(2);
    // « 11px » s'écrit « 11 px », comme « 30 % ».
    return brute.replace(/(\d)(px|rem|em)\b/g, "$1 $2");
  }
  if (HEX.test(v)) return v.toLowerCase();
  return nomCouleur(v);
}

/**
 * Export pour le code : les deux fichiers JSON avec les surcharges reportées,
 * à recopier dans app/design/ puis « npm run design:jetons » et « npm run regles:css ».
 */
export function exporter(s: Surcharges) {
  const jetons = structuredClone(jetonsJson);
  for (const j of jetons.jetons) {
    const cle = j.variable.slice(2);
    const v = s[cleJeton(cle)];
    if (v) {
      // La primitive de même couleur si elle existe, sinon la couleur elle-même.
      const primitive = `--couleur-${v.slice(1).toLowerCase()}`;
      j.valeur = PAR_VARIABLE.has(primitive) ? `var(${primitive})` : v.toLowerCase();
    }
    const m = s[cleMesure(cle)];
    if (m) j.valeur = `var(${m})`;
  }
  const composants = structuredClone(composantsJson);
  // BOUTONS suit l'ordre du fichier : le bouton i est celui de composants.json.
  const boutons = composants.boutons.map((brut, i) => ({ ...brut, etats: etatsExportes(BOUTONS[i], s) }));
  if (s[CLE_FOCUS]) composants.communs.focus.jeton = s[CLE_FOCUS];
  if (s[CLE_DESACTIVE]) composants.communs.desactive.jeton = s[CLE_DESACTIVE].slice(2);
  return { jetons, composants: { ...composants, boutons } };
}

function etatsExportes(b: Bouton, s: Surcharges) {
  const etats = structuredClone(b.etats);
  for (const e of etatsDe(b))
    for (const p of PROPRIETES) {
      const v = s[cleBouton(b.cle, e.cle, p.cle)];
      if (v) etats[e.cle][p.cle] = v;
    }
  return etats;
}

/* ------------------------------------------------------------------ */
/* Nuances liées : changer le bleu recalcule son survol, son appui…     */
/* ------------------------------------------------------------------ */
type Hsl = [number, number, number];
function versHsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, sat, l];
}
/** Nom courant d'une teinte, pour chercher « gris » ou « rouge » sur /mark. */
export function nomTeinte(hex: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return "";
  const [h, sat, l] = versHsl(hex.toLowerCase());
  if (l > 0.94) return "blanc clair";
  if (l < 0.12) return "noir foncé";
  if (sat < 0.12) return l > 0.6 ? "gris clair" : "gris foncé";
  const nom =
    h < 15 || h >= 345
      ? "rouge"
      : h < 45
        ? "orange"
        : h < 70
          ? "jaune"
          : h < 170
            ? "vert"
            : h < 260
              ? "bleu"
              : h < 300
                ? "violet"
                : "rose";
  return `${nom} ${l > 0.7 ? "clair" : l < 0.35 ? "foncé" : ""}`.trim();
}
function versHex([h, sat, l]: Hsl): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[0, 8, 4]
    .map((n) =>
      Math.round(f(n) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}
const borne = (x: number) => Math.min(1, Math.max(0, x));

/** Couleurs qui suivent une couleur de base (le bleu Mikado : survol, appuyé, fond bleu). */
export const liees = (cle: string) => LIEES[cle] ?? [];

/**
 * Nouvelles nuances liées quand la couleur de base passe de « avant » à
 * « apres » : chaque nuance garde son écart de teinte, de saturation et de
 * clarté avec la base, tel qu'il est dans le code.
 */
export function nuances(cle: string, apres: string) {
  const base = JETONS.find((j) => j.cle === cle);
  if (!base || !HEX.test(apres)) return {};
  const [h0, s0, l0] = versHsl(base.valeur);
  const [h1, s1, l1] = versHsl(apres);
  const out: Surcharges = {};
  for (const n of liees(cle)) {
    const j = JETONS.find((x) => x.cle === n);
    if (!j) continue;
    const [h, sat, l] = versHsl(j.valeur);
    const ratio = s0 > 0 ? sat / s0 : 1;
    // Un fond teinté garde sa clarté, sous le blanc : décalé avec la base, il
    // foncerait sous une couleur claire et le texte d'action n'y serait plus
    // lisible ; plus clair, il se confondrait avec les cartes.
    const clair = l > 0.85 ? Math.min(0.965, l) : borne(l1 + (l - l0));
    out[cleJeton(n)] = versHex([(h1 + (h - h0) + 360) % 360, borne(s1 * ratio), clair]);
  }
  return out;
}

/** Écart de clarté entre deux couleurs : en dessous, deux états se confondent (deux couleurs égales comprises). */
export const distincts = (a: string, b: string) => contraste(a, b) >= ECART;
/** Écart minimal entre deux états ou entre un fond teinté et la carte : 1,1 pour 1. */
export const ECART = 1.1;

/**
 * Couleurs de bouton posées à la main hors de la charte, feuille par feuille :
 * les styles anciens que /mark ne pilote pas encore. Le test les plafonne,
 * /mark en affiche le compte.
 */
export function horsRegles(feuilles: Record<string, string>) {
  const out: Record<string, number> = {};
  for (const [nom, brut] of Object.entries(feuilles)) {
    if (["regles.css", "jetons.css", "mark.css"].includes(nom)) continue;
    const css = brut.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/(^|[\s,>+~(])(button|\.button)\b/.test(m[1])) continue;
      for (const d of m[2].matchAll(/(?:^|;)\s*(background(?:-color)?|color|border-color)\s*:\s*([^;]+)/g)) {
        const v = d[2].trim();
        if (/var\(--bouton-/.test(v) || /^(none|transparent|inherit|initial|unset|currentcolor)$/i.test(v)) continue;
        out[nom] = (out[nom] ?? 0) + 1;
      }
    }
  }
  return out;
}
/**
 * Tailles de texte, arrondis et ombres posés sans passer par un rôle de /mark :
 * ce que les anciens écrans gardent en propre.
 */
export type MesureAPart = "texte" | "hauteur" | "marge" | "arrondi" | "ombre";

export function mesuresHorsRegles(feuilles: Record<string, string>): Record<MesureAPart, number> {
  const out: Record<MesureAPart, number> = { texte: 0, hauteur: 0, marge: 0, arrondi: 0, ombre: 0 };
  const PROP: ReadonlyMap<string, MesureAPart> = new Map([
    ["font-size", "texte"],
    ["height", "hauteur"],
    ["min-height", "hauteur"],
    ["padding", "marge"],
    ["padding-inline", "marge"],
    ["border-radius", "arrondi"],
    ["box-shadow", "ombre"],
  ]);
  for (const [nom, brut] of Object.entries(feuilles)) {
    if (["regles.css", "jetons.css", "mark.css"].includes(nom)) continue;
    const css = brut.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const d of css.matchAll(
      /(?:^|[;{])\s*(font-size|height|min-height|padding|padding-inline|border-radius|box-shadow)\s*:\s*([^;}]+)/g,
    )) {
      const v = d[2].trim();
      if (
        /^(inherit|initial|unset|none|auto|0|100%|50%|1em|0\.\d+em|fit-content|max-content|min-content)( !important)?$/.test(
          v,
        )
      )
        continue;
      if (/var\(--(t-|control|compact|touch|gutter|radius-|pill|shadow-)/.test(v)) continue;
      // Un trait intérieur (filet d'une règle) ou l'anneau d'un champ ne sont pas des ombres.
      if (/^(inset )?0 0 0 var\(--(trait-|espace-)[\w-]+\) var\(--(bouton-|mikado-ring|focus)/.test(v)) continue;
      // Hauteurs et marges : seules celles des boutons et des champs ont un rôle sur /mark.
      const part = PROP.get(d[1]);
      if (part === undefined) continue;
      if (
        (part === "hauteur" || part === "marge") &&
        !/var\(--taille-(28|30|32|34|36|38|40|44)\)|var\(--espace-(8|10|12|14|16|18|20)\)/.test(v)
      )
        continue;
      out[part]++;
    }
  }
  return out;
}

/** Écran de l'outil que touche chaque feuille, dit comme Cyril le voit. */
const ECRANS: ReadonlyMap<string, string> = new Map(Object.entries({
  "outil.css": "Partout : icônes, menus déroulants, quantité − +",
  "systeme.css": "Partout : icônes, menus déroulants, quantité − +",
  "charte.css": "Partout : « Voir la fiche » du devis, boutons des photos",
  "studio.css": "Inscription, PDF et onglets des commandes",
  "ecrans.css": "Catalogue, fiche produit, devis, sélecteur de prix",
  "finition-pages.css": "Barre du haut, liste des devis, Marques, Accès, utilisateurs",
  "finition-devis.css": "Fenêtres du devis",
  "moodboard-editeur.css": "Moodboards (pièces, outils)",
  "finition-moodboard.css": "Moodboards",
  "carnet.css": "Carnets",
  "parrainage.css": "Parrainage",
  "mouvement.css": "Le + du catalogue, Agrandir, boutons pendant un envoi",
  "app.css": "Écrans d'administration (boutons noirs)",
  "refonte.css": "Écrans d'administration (boutons noirs)",
  "pro.css": "Écrans d'administration (boutons noirs)",
}));
/** horsRegles regroupé par écran, du plus touché au moins touché. */
export function horsReglesParEcran(parFeuille: Record<string, number>): [string, number][] {
  const out: Record<string, number> = {};
  for (const [f, n] of Object.entries(parFeuille)) {
    const e = ECRANS.get(f) ?? "Autres écrans";
    out[e] = (out[e] ?? 0) + n;
  }
  return Object.entries(out).sort((a, b) => b[1] - a[1]);
}
