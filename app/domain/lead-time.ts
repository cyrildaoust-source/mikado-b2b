/**
 * Délai de la marque affiché dans l'outil pro (Cyril, 05/12/2026) : seulement
 * le délai posé sur la fiche Shopify (`custom.lead_time`), tel quel. Pas
 * d'« En stock », pas de délai deviné : une fiche sans délai lisible n'affiche
 * rien.
 */
import { parseLeadTime } from "./dashboard";

export function leadTimeLabel(raw: string | null | undefined): string | null {
  const t = parseLeadTime(raw);
  if (!t) return null;
  return `Délai marque : ${t.text}`;
}
