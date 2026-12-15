export const PRO_DEPOSIT_PERCENT = 40;
export const PRO_DEPOSIT_SMALL_PERCENT = 30;
export const PRO_SMALL_PROJECT_MAX = 800_000;

export function proDeposit(net: number, smallProjectMax: number | null) {
  const small = smallProjectMax !== null && net < smallProjectMax;
  const percent = small ? PRO_DEPOSIT_SMALL_PERCENT : PRO_DEPOSIT_PERCENT;
  return { percent, small, amount: Math.round((net * percent) / 100) };
}
export type ProDeposit = ReturnType<typeof proDeposit>;
