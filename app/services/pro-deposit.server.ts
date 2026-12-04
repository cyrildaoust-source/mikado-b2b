import { PRO_SMALL_PROJECT_MAX, proDeposit } from "../domain/pro-deposit";

/**
 * Plafond HTVA d'un « petit projet », en centimes : 8 000 € (Cyril,
 * 04/12/2026), ou PRO_SMALL_PROJECT_MAX_EUR s'il est renseigné.
 */
export function smallProjectMax(): number {
  const raw = (process.env.PRO_SMALL_PROJECT_MAX_EUR || "").trim();
  const eur = Number(raw.replace(",", "."));
  return raw && Number.isFinite(eur) && eur > 0 ? Math.round(eur * 100) : PRO_SMALL_PROJECT_MAX;
}

export function proDepositFor(net: number) {
  return proDeposit(net, smallProjectMax());
}
