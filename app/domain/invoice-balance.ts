// Constats 38 et 40 : ce qui reste dû sur une facture de Mikado Deco à
// l'architecte, dans l'ordre d'imputation affiché partout : montant facturé,
// avoirs sur la marchandise, crédit de parrainage, puis acompte plafonné au
// solde exigible. Fonction pure, en centimes HTVA.

export type InvoiceInput = {
  /** Montant HTVA facturé, figé à la contresignature. */
  net: number;
  /** Marchandise au prix pro dans ce montant (base des avoirs). */
  merchandisePro?: number;
  /** Avoirs cumulés sur la marchandise, au prix pro. */
  credited: number;
  /** Crédit de parrainage imputé (ou réservé) sur cette facture. */
  referralCredit: number;
  /** Acompte demandé à la commande, avant plafond. */
  deposit: { percent: number; amount: number } | null;
};

/** Montant HTVA qui reste facturé après des avoirs sur la marchandise. */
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
  // L'acompte reste un pourcentage du montant facturé ; il ne dépasse jamais
  // ce qui est réellement exigible.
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
