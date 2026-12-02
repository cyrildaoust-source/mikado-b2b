import db from "../db.server";

// Suivi d'une commande, coché par Mikado Deco dans son tableau de bord et
// lu par l'architecte (Cyril, 02/12/2026). Shopify ne sait ni quand la
// marque a reçu la commande, ni quand la marchandise arrive au magasin.

export const TRACK_STEPS = [
  { key: "supplierOrderedAt", label: "Commandé chez la marque" },
  { key: "arrivedAt", label: "Arrivé chez Mikado" },
  { key: "deliveredAt", label: "Livré" },
] as const;

export type TrackKey = (typeof TRACK_STEPS)[number]["key"];

export function isTrackKey(v: string): v is TrackKey {
  return TRACK_STEPS.some((s) => s.key === v);
}

/** Coche ou décoche une étape. Ne touche qu'une commande de la boutique. */
export async function setTrackStep(
  shop: string,
  quoteId: number,
  step: TrackKey,
  done: boolean,
  now = new Date(),
) {
  const r = await db.conversion.updateMany({
    where: { quoteId, quote: { shop } },
    data: { [step]: done ? now : null },
  });
  return r.count > 0;
}
