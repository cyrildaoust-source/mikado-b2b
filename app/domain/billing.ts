import { z } from "zod";
import { translate, type Lang } from "../i18n/core";
import { percentOf, rateText, remainingPercent } from "./percentage";
import type { ProDeposit } from "./pro-deposit";
import {
  fiscalTotals,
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

const definitions = (state: QuoteState, lang: Lang) => {
  if (state.payment === "installments")
    return [
      {
        kind: "deposit" as const,
        label: translate(lang, "Acompte à la commande · 30 %"),
        invoiceLabel: "Acompte de 30 % à la commande",
        percent: 30,
        requiresDeliveryConfirmation: false,
      },
      {
        kind: "before_delivery" as const,
        label: translate(lang, "Avant livraison · 50 %"),
        invoiceLabel: "Acompte de 50 % avant livraison",
        percent: 50,
        requiresDeliveryConfirmation: false,
      },
      {
        kind: "after_delivery" as const,
        label: translate(lang, "Après livraison · 20 %"),
        invoiceLabel: "Solde de 20 % après livraison",
        percent: 20,
        requiresDeliveryConfirmation: true,
      },
    ];
  if (state.depositPercent !== null && state.depositPercent > 0) {
    const percent = Math.min(100, state.depositPercent);
    const balance = remainingPercent(percent);
    return [
      {
        kind: "deposit" as const,
        label:
          percent === 100
            ? translate(lang, "Paiement intégral à la commande")
            : translate(lang, "Acompte à la commande · {p} %", { p: rateText(percent, lang) }),
        invoiceLabel:
          percent === 100
            ? "Paiement intégral à la commande"
            : `Acompte de ${rateText(percent)} % à la commande`,
        percent,
        requiresDeliveryConfirmation: false,
      },
      ...(percent < 100
        ? [
            {
              kind: "balance" as const,
              label: translate(lang, "Solde avant livraison · {p} %", { p: rateText(balance, lang) }),
              invoiceLabel: "Solde avant livraison",
              percent: balance,
              requiresDeliveryConfirmation: false,
            },
          ]
        : []),
    ];
  }
  return [];
};

export function billingMilestones(state: QuoteState, lang: Lang = "fr"): BillingMilestone[] {
  const totals = fiscalTotals(state);
  if (!totals.complete || state.taxPolicy !== "BE21")
    throw Error("Vérifiez les prix et la TVA avant de préparer la facturation.");
  const defs = definitions(state, lang);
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
  let used = 0;
  return weights.map((weight, index) => {
    const value =
      index === weights.length - 1
        ? total - used
        : percentOf(total, weight);
    used += value;
    return value;
  });
}

/** Montants figés à la contresignature d'une commande (colonne `billing`). */
export type BillingSnapshot = {
  kind: "architect" | "direct";
  className?: string | null;
  discount?: number;
  merchandisePublic?: number;
  merchandisePro?: number;
  deliveryPercent?: number;
  delivery?: number;
  net: number;
  tax?: number;
  gross?: number;
  /** Acompte figé à la contresignature ; absent avant le 13/12/2026. */
  deposit?: ProDeposit;
};

const depositSchema = z.object({ percent: z.number(), small: z.boolean(), amount: z.number() }) satisfies z.ZodType<ProDeposit>;

// Les champs non décrits sont gardés : l'export de projet les recopie.
const billingSnapshotSchema = z.looseObject({
  kind: z.enum(["architect", "direct"]),
  className: z.string().nullable().optional(),
  discount: z.number().optional(),
  merchandisePublic: z.number().optional(),
  merchandisePro: z.number().optional(),
  deliveryPercent: z.number().optional(),
  delivery: z.number().optional(),
  net: z.number(),
  tax: z.number().optional(),
  gross: z.number().optional(),
  deposit: depositSchema.optional(),
}) satisfies z.ZodType<BillingSnapshot>;

/**
 * Montants figés relus en base ; `null` s'ils sont absents, illisibles ou sans
 * `kind`. Un ancien enregistrement sans `net` donne NaN, comme le calcul le
 * donnait avant ce schéma, plutôt que d'écarter toute la facture.
 */
export const readBilling = (raw: string | null | undefined): BillingSnapshot | null => {
  if (!raw) return null;
  try {
    const r = billingSnapshotSchema.partial().safeParse(JSON.parse(raw));
    return r.success && r.data.kind !== undefined ? { ...r.data, kind: r.data.kind, net: r.data.net ?? NaN } : null;
  } catch {
    return null;
  }
};

/**
 * Champs lisibles d'un `billing`, sans exiger le reste : pour les lectures qui
 * ne regardent qu'un montant (commission, comptabilité, PDF d'acceptation).
 */
export const readBillingFields = (raw: string | null | undefined): Partial<BillingSnapshot> | null => {
  if (!raw) return null;
  try {
    const r = billingSnapshotSchema.partial().safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
};
