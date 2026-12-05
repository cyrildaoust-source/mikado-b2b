/**
 * Délai de la marque affiché dans l'outil pro (Cyril, 05/12/2026) : seulement
 * le délai que la marque publie elle-même, référence par référence, posé par
 * l'importateur sur la fiche Shopify (`custom.lead_time`). Les estimations
 * générales par marque (liste de Cyril du 11/10/2026) ne s'affichent pas.
 * Pas d'« En stock », pas de délai deviné : sinon, rien.
 */
import { parseLeadTime } from "./dashboard";

/**
 * Marques dont le délai de la fiche vient d'un document de la marque, lu par
 * l'importateur (mikado-importer, docs/LEAD_TIMES.md) :
 * - HKliving : portail B2B (« In stock », « Production time », date prévue) ;
 * - Fermob : fichier Info Dispo (classes de délai par référence couleur).
 * Une marque s'ajoute ici quand l'importateur pose ses délais depuis sa source.
 */
export const BRAND_SOURCED_LEAD_TIMES = new Set(["HKliving", "Fermob"]);

export function leadTimeLabel(
  raw: string | null | undefined,
  vendor: string | null | undefined,
  sourced: ReadonlySet<string> = BRAND_SOURCED_LEAD_TIMES,
): string | null {
  if (!vendor || !sourced.has(vendor)) return null;
  const t = parseLeadTime(raw);
  if (!t) return null;
  return `Délai marque : ${t.text}`;
}
