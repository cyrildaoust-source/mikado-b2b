/**
 * Acompte que Mikado Deco demande à l'architecte sur sa commande (Cyril,
 * 03/12/2026) : 40 %, ou 30 % pour un petit projet. L'architecte ne le choisit
 * pas. Le plafond du petit projet n'est pas encore fixé : tant qu'il manque,
 * tout projet paie 40 %. Montants en centimes, HTVA.
 */
export const PRO_DEPOSIT_PERCENT = 40;
export const PRO_DEPOSIT_SMALL_PERCENT = 30;

export function proDeposit(net: number, smallProjectMax: number | null) {
  const small = smallProjectMax !== null && net <= smallProjectMax;
  const percent = small ? PRO_DEPOSIT_SMALL_PERCENT : PRO_DEPOSIT_PERCENT;
  return { percent, small, amount: Math.round((net * percent) / 100) };
}
export type ProDeposit = ReturnType<typeof proDeposit>;
