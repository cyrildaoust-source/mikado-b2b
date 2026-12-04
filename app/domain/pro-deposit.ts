/**
 * Acompte que Mikado Deco demande à l'architecte sur sa commande (Cyril,
 * 03/12/2026) : 40 %, ou 30 % pour un petit projet. L'architecte ne le choisit
 * pas. Petit projet : moins de 8 000 € HTVA (Cyril, 04/12/2026).
 * Montants en centimes, HTVA.
 */
export const PRO_DEPOSIT_PERCENT = 40;
export const PRO_DEPOSIT_SMALL_PERCENT = 30;
/** Plafond exclu d'un petit projet, en centimes HTVA. */
export const PRO_SMALL_PROJECT_MAX = 800_000;

export function proDeposit(net: number, smallProjectMax: number | null) {
  const small = smallProjectMax !== null && net < smallProjectMax;
  const percent = small ? PRO_DEPOSIT_SMALL_PERCENT : PRO_DEPOSIT_PERCENT;
  return { percent, small, amount: Math.round((net * percent) / 100) };
}
export type ProDeposit = ReturnType<typeof proDeposit>;
