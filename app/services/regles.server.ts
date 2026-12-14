import db from "../db.server";
import {
  constats,
  cssSurcharges,
  nettoyer,
  type Constat,
  type Surcharges,
} from "../domain/regles";

// Les surcharges sont lues à chaque page (root.tsx) : gardées 30 s en mémoire
// pour ne pas ajouter une requête à chaque chargement. Un enregistrement sur
// /mark vide le cache de l'instance qui l'a reçu ; les autres suivent en 30 s.
const DUREE = 30_000;
let cache: { at: number; css: string; surcharges: Surcharges } | null = null;

export async function surcharges(): Promise<Surcharges> {
  const rows = await db.regleDesign.findMany({
    select: { cle: true, valeur: true },
  });
  return Object.fromEntries(rows.map((r) => [r.cle, r.valeur]));
}

/** Feuille :root des règles changées sur /mark ; vide si rien n'a changé. */
export async function cssRegles(): Promise<string> {
  if (cache && Date.now() - cache.at < DUREE) return cache.css;
  try {
    const s = await surcharges();
    // Une règle enregistrée puis rendue invalide par le code (jeton retiré)
    // ne s'applique pas : l'outil garde les valeurs du code.
    const css = constats(s).length ? "" : cssSurcharges(s);
    cache = { at: Date.now(), css, surcharges: s };
    return css;
  } catch {
    // Base injoignable ou table absente : les valeurs du code suffisent.
    return "";
  }
}

/**
 * Enregistre l'ensemble des règles changées (remplace les précédentes).
 * Refuse tout ce qui casserait une règle : couleur mal formée, jeton
 * inconnu, texte de bouton illisible sur son fond.
 */
export async function enregistrer(
  brutes: Surcharges,
  par: string | null,
): Promise<Constat[]> {
  const s = nettoyer(brutes);
  const refus = constats(s);
  if (refus.length) return refus;
  await db.$transaction([
    db.regleDesign.deleteMany({ where: { cle: { notIn: Object.keys(s) } } }),
    ...Object.entries(s).map(([cle, valeur]) =>
      db.regleDesign.upsert({
        where: { cle },
        create: { cle, valeur, par },
        update: { valeur, par },
      }),
    ),
  ]);
  cache = null;
  return [];
}
