import db from "../db.server";
import { DEFAULT_LEAD_TIMES } from "../domain/brand-page";
import { ESTIMATE_PREFIX, usualLeadTimes } from "../domain/lead-time";
import { formatLeadTime } from "../domain/dashboard";

/** Délai habituel de chaque marque (page Marques, sinon liste par défaut). Base indisponible : la liste par défaut. */
export async function loadUsualLeadTimes(): Promise<Record<string, string>> {
  const rows = await db.brandSetting
    .findMany({ select: { vendor: true, leadTime: true } })
    .catch(() => []);
  return usualLeadTimes(rows, DEFAULT_LEAD_TIMES);
}

/** Carte du catalogue sans délai publié : le délai habituel de sa marque, en estimation. */
export function withUsualLead<T extends { vendor: string; leadTime: string | null }>(
  items: T[],
  usual: Record<string, string>,
): T[] {
  return items.map((p) =>
    p.leadTime || !usual[p.vendor]?.trim()
      ? p
      : { ...p, leadTime: `${ESTIMATE_PREFIX}${formatLeadTime(usual[p.vendor])}` },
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
