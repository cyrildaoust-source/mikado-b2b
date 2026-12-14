export type InvoiceInput = {
  net: number;
  merchandisePro?: number;
  credited: number;
  referralCredit: number;
  deposit: { percent: number; amount: number } | null;
};

export function netAfterCredits(
  net: number,
  merchandisePro: number | undefined,
  credited: number,
) {
  const merchandise = merchandisePro ?? 0;
  if (merchandise <= 0) return net;
  return Math.max(
    0,
    Math.round((net * (merchandise - credited)) / merchandise),
  );
}

export function invoiceBalance(i: InvoiceInput) {
  const afterCredits = netAfterCredits(i.net, i.merchandisePro, i.credited);
  const creditNotes = i.net - afterCredits;
  const referral = Math.min(i.referralCredit, afterCredits);
  const due = afterCredits - referral;
  const deposit = i.deposit ? Math.min(i.deposit.amount, due) : null;
  return {
    net: i.net,
    creditNotes,
    referral,
    due,
    deposit,
    depositCapped: !!i.deposit && deposit! < i.deposit.amount,
    afterDeposit: deposit === null ? due : due - deposit,
  };
}
export type InvoiceBalance = ReturnType<typeof invoiceBalance>;
