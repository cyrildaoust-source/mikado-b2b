import db from "../db.server";
import {
  BOUTONS,
  JETONS,
  MESURES,
  alias,
  constats,
  cssSurcharges,
  horsRegles,
  nettoyer,
  type Constat,
  type Surcharges,
} from "../domain/regles";

// Les surcharges sont lues à chaque page (root.tsx) : gardées 30 s en mémoire
// pour ne pas ajouter une requête à chaque chargement. Un enregistrement sur
// /mark vide le cache de l'instance qui l'a reçu ; les autres suivent en 30 s.
const DUREE = 30_000;
let cache: { at: number; css: string } | null = null;

export async function surcharges(): Promise<Surcharges> {
  const rows = await db.regleDesign.findMany({ select: { cle: true, valeur: true } });
  return Object.fromEntries(rows.map((r) => [r.cle, r.valeur]));
}

/** Feuille :root des règles changées sur /mark ; vide si rien n'a changé. */
export async function cssRegles(): Promise<string> {
  if (cache && Date.now() - cache.at < DUREE) return cache.css;
  try {
    // Une règle enregistrée puis rendue invalide par le code (jeton retiré)
    // est seule écartée : les autres continuent de s'appliquer.
    const css = cssSurcharges(applicables(await surcharges()).s);
    cache = { at: Date.now(), css };
    return css;
  } catch {
    // Base injoignable ou table absente : les valeurs du code suffisent.
    return "";
  }
}

/**
 * Règles enregistrées que l'outil peut appliquer, et celles qu'il écarte
 * parce que le code a changé depuis (jeton retiré, contraste devenu
 * insuffisant). /mark affiche les écartées.
 */
export function applicables(enregistrees: Surcharges): { s: Surcharges; ecartees: Constat[] } {
  let s = { ...enregistrees };
  const ecartees: Constat[] = [];
  for (let tour = 0; tour < 5; tour++) {
    const refus = constats(s);
    if (!refus.length) break;
    ecartees.push(...refus);
    const fautives = new Set(refus.map((x) => x.cle));
    const reste = Object.fromEntries(Object.entries(s).filter(([k]) => !fautives.has(k)));
    // Un contraste vient de la valeur du code : rien à retirer, on garde tout le reste.
    if (Object.keys(reste).length === Object.keys(s).length) break;
    s = reste;
  }
  return { s: constats(s).length ? {} : s, ecartees };
}

/**
 * Enregistre l'ensemble des règles changées (remplace les précédentes).
 * Refuse tout ce qui casserait une règle : couleur mal formée, jeton
 * inconnu, texte illisible sur son fond.
 */
export async function enregistrer(
  brutes: Surcharges,
  par: string | null,
  base?: string,
): Promise<{ refus: Constat[]; avant: Surcharges; apres: Surcharges }> {
  const apres = nettoyer(brutes);
  const refus = constats(apres);
  const avant = await surcharges();
  if (refus.length) return { refus, avant, apres };
  // Une autre fenêtre a enregistré depuis le chargement de la page : on n'écrase pas.
  if (base !== undefined && base !== empreinte(avant))
    return {
      refus: [{ cle: "", message: "Quelqu'un a enregistré d'autres règles entre-temps : recharge la page pour les voir." }],
      avant,
      apres,
    };
  await db.$transaction([
    db.regleDesign.deleteMany({ where: { cle: { notIn: Object.keys(apres) } } }),
    ...Object.entries(apres).map(([cle, valeur]) =>
      db.regleDesign.upsert({ where: { cle }, create: { cle, valeur, par }, update: { valeur, par } }),
    ),
  ]);
  cache = null;
  return { refus: [], avant, apres };
}

/** Empreinte d'un ensemble de règles, pour repérer un enregistrement concurrent. */
export const empreinte = (s: Surcharges) =>
  JSON.stringify(Object.fromEntries(Object.entries(s).sort(([a], [b]) => a.localeCompare(b))));

export type Version = { id: number; le: string; par: string | null; regles: Surcharges; nombre: number };

/** Les trente derniers enregistrements (la page en montre dix, sans doublons). */
export async function historique(): Promise<Version[]> {
  const rows = await db.auditLog.findMany({
    where: { kind: "design.regles" },
    orderBy: { id: "desc" },
    take: 30,
  });
  return rows.map((r) => {
    let regles: Surcharges = {};
    try {
      const d = JSON.parse(r.detail) as { apres?: string };
      regles = d.apres ? (JSON.parse(d.apres) as Surcharges) : {};
    } catch {
      regles = {};
    }
    return { id: r.id, le: r.at.toISOString(), par: r.actor, regles, nombre: Object.keys(regles).length };
  });
}

// Feuilles de l'outil, lues à la construction : « où c'est utilisé ».
const FEUILLES = import.meta.glob("../styles/*.css", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

/** Couleurs de bouton posées à la main hors des règles, par feuille. */
export function boutonsAPart(): Record<string, number> {
  return horsRegles(Object.fromEntries(Object.entries(FEUILLES).map(([f, t]) => [f.split("/").pop()!, t])));
}

/** Nombre d'emplois de chaque règle dans les feuilles (alias compris). */
export function emplois(): Record<string, number> {
  const texte = Object.entries(FEUILLES)
    .filter(([f]) => !/\/(jetons|mark)\.css$/.test(f))
    .map(([, t]) => t)
    .join("\n");
  const compter = (v: string) => texte.split(`var(${v})`).length - 1 + texte.split(`var(${v},`).length - 1;
  const out: Record<string, number> = {};
  const total = (v: string) => [v, ...alias(v)].reduce((n, x) => n + compter(x), 0);
  for (const j of JETONS) out[j.variable] = total(j.variable);
  for (const m of MESURES) out[`--${m.cle}`] = total(`--${m.cle}`);
  for (const b of BOUTONS) out[`bouton:${b.cle}`] = texte.split(`var(--bouton-${b.cle}`).length - 1;
  return out;
}
