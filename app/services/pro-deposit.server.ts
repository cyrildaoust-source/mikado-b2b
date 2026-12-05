import { proDeposit } from "../domain/pro-deposit";

/**
 * Plafond HTVA d'un « petit projet », en centimes, ou null : Mikado Deco
 * facture toujours 40 % à la commande et 60 % ensuite (Cyril, 05/12/2026).
 * PRO_SMALL_PROJECT_MAX_EUR rétablit l'acompte de 30 % sous ce montant.
 */
export function smallProjectMax(): number | null {
  const raw = (process.env.PRO_SMALL_PROJECT_MAX_EUR || "").trim();
  const eur = Number(raw.replace(",", "."));
  return raw && Number.isFinite(eur) && eur > 0 ? Math.round(eur * 100) : null;
}

export function proDepositFor(net: number) {
  return proDeposit(net, smallProjectMax());
}
