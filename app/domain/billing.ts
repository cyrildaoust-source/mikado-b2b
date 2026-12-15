import {
  fiscalTotals,
  lineTotal,
  selectedLines,
  type QuoteState,
} from "./quote";

const billingKinds = [
  "deposit",
  "before_delivery",
  "after_delivery",
  "balance",
] as const;

type BillingKind = (typeof billingKinds)[number];

export type BillingMilestone = {
  kind: BillingKind;
  label: string;
  invoiceLabel: string;
  percent: number;
  amount: number;
  net: number;
  tax: number;
  requiresDeliveryConfirmation: boolean;
};

const definitions = (state: QuoteState) => {
  if (state.payment === "installments")
    return [
      {
        kind: "deposit" as const,
        label: "Acompte à la commande · 30 %",
        invoiceLabel: "Acompte de 30 % à la commande",
        percent: 30,
        requiresDeliveryConfirmation: false,
      },
      {
        kind: "before_delivery" as const,
        label: "Avant livraison · 50 %",
        invoiceLabel: "Acompte de 50 % avant livraison",
        percent: 50,
        requiresDeliveryConfirmation: false,
      },
      {
        kind: "after_delivery" as const,
        label: "Après livraison · 20 %",
        invoiceLabel: "Solde de 20 % après livraison",
        percent: 20,
        requiresDeliveryConfirmation: true,
      },
    ];
  if (state.depositPercent !== null && state.depositPercent > 0) {
    const percent = Math.min(100, state.depositPercent);
    return [
      {
        kind: "deposit" as const,
        label:
          percent === 100
            ? "Paiement intégral à la commande"
            : `Acompte à la commande · ${percent} %`,
        invoiceLabel:
          percent === 100
            ? "Paiement intégral à la commande"
            : `Acompte de ${percent} % à la commande`,
        percent,
        requiresDeliveryConfirmation: false,
      },
      ...(percent < 100
        ? [
            {
              kind: "balance" as const,
              label: `Solde avant livraison · ${100 - percent} %`,
              invoiceLabel: "Solde avant livraison",
              percent: 100 - percent,
              requiresDeliveryConfirmation: false,
            },
          ]
        : []),
    ];
  }
  return [];
};

export function billingMilestones(state: QuoteState): BillingMilestone[] {
  const totals = fiscalTotals(state);
  if (!totals.complete || state.taxPolicy !== "BE21")
    throw Error("Vérifiez les prix et la TVA avant de préparer la facturation.");
  const defs = definitions(state);
  if (!defs.length) return [];
  const percents = defs.map((definition) => definition.percent);
  const gross = allocateWithRemainderLast(percents, totals.gross);
  const net = allocateWithRemainderLast(percents, totals.net);
  return defs.map((definition, index) => {
    return {
      ...definition,
      amount: gross[index],
      net: net[index],
      tax: gross[index] - net[index],
    };
  });
}

function allocateWithRemainderLast(weights: number[], total: number) {
  const weightTotal = weights.reduce((sum, value) => sum + value, 0);
  let used = 0;
  return weights.map((weight, index) => {
    const value =
      index === weights.length - 1
        ? total - used
        : Math.round((total * weight) / weightTotal);
    used += value;
    return value;
  });
}
