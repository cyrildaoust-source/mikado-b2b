import db from "../db.server";
import { brandData } from "./brand-data.server";
import { ESTIMATE_PREFIX, usualLeadTimes } from "../domain/lead-time";

/**
 * Règles de délai : délai habituel de chaque marque (page Marques, sinon celui
 * publié par l'importateur) et marques dont le délai de la fiche vient d'un
 * document de la marque. Base indisponible : les délais de l'importateur seuls.
 */
export async function loadLeadRules(): Promise<{
  usual: Record<string, string>;
  sourced: ReadonlySet<string>;
}> {
  const [rows, data] = await Promise.all([
    db.brandSetting.findMany({ select: { vendor: true, leadTime: true } }).catch(() => []),
    brandData(),
  ]);
  return { usual: usualLeadTimes(rows, data.usualLeadTimes), sourced: data.sourcedLeadTimes };
}

/** Délai habituel de chaque marque. */
export async function loadUsualLeadTimes(): Promise<Record<string, string>> {
  return (await loadLeadRules()).usual;
}

/** Marques dont `custom.lead_time` s'affiche « Délai marque ». */
export async function sourcedBrands(): Promise<ReadonlySet<string>> {
  return (await brandData()).sourcedLeadTimes;
}

/** Carte du catalogue sans délai publié : le délai habituel de sa marque, en estimation. */
export function withUsualLead<T extends { vendor: string; leadTime: string | null }>(
  items: T[],
  usual: Record<string, string>,
): T[] {
  return items.map((p) =>
    p.leadTime || !usual[p.vendor]?.trim()
      ? p
      : { ...p, leadTime: `${ESTIMATE_PREFIX}${usual[p.vendor].trim()}` },
  );
}

/**
 * Livraison estimée pour la page client (lien secret, sans compte) : lecture
 * Shopify en direct dans l'outil autonome, délais fictifs en démonstration.
 * Rien en cas d'erreur : la proposition s'ouvre.
 */
export async function shareDelivery(stateJson: string) {
  try {
    const { isDemo } = await import("./context.server");
    const { isStandalone } = await import("./mode.server");
    const { quoteLeadTimes } = await import("./dashboard.server");
    if (isDemo()) return (await quoteLeadTimes(null, true, stateJson)).delivery;
    if (!isStandalone()) return null;
    const { standaloneAdmin } = await import("./admin-client.server");
    return (await quoteLeadTimes(standaloneAdmin(), false, stateJson)).delivery;
  } catch {
    return null;
  }
}
