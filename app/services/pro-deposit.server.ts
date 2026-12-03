import { proDeposit } from "../domain/pro-deposit";

/**
 * Plafond HTVA d'un « petit projet », en euros, lu dans
 * PRO_SMALL_PROJECT_MAX_EUR. Vide tant que Cyril ne l'a pas donné : null, et
 * l'acompte reste à 40 %.
 */
export function smallProjectMax(): number | null {
  const raw = (process.env.PRO_SMALL_PROJECT_MAX_EUR || "").trim();
  if (!raw) return null;
  const eur = Number(raw.replace(",", "."));
  return Number.isFinite(eur) && eur > 0 ? Math.round(eur * 100) : null;
}

export function proDepositFor(net: number) {
  return proDeposit(net, smallProjectMax());
}
