/**
 * Constat 1 (Cyril, 14/12/2026) : la facture d'une décision, son échéance, son
 * paiement et ses avoirs se lisent dans Odoo au lieu d'être recopiés. Ce
 * module ne fait que traduire les pièces `account.move` lues en une ligne.
 */

/** Pièce Odoo telle que lue (facture `out_invoice` ou avoir `out_refund`). */
export type OdooMove = {
  id: number;
  name: string | false;
  state: string;
  payment_state: string;
  amount_untaxed: number;
  amount_residual: number;
  invoice_date_due?: string | false;
  ref?: string | false;
  reversed_entry_id?: false | [number, string];
};

/**
 * - draft : brouillon, pas encore validé dans Odoo ;
 * - not_paid, partial, in_payment, paid : statut de paiement Odoo ;
 * - reversed : extournée par avoir ; cancel : annulée.
 * « paid » peut venir d'un avoir lettré : ce n'est pas une preuve bancaire.
 */
export type OdooInvoiceState =
  | "draft"
  | "not_paid"
  | "partial"
  | "in_payment"
  | "paid"
  | "reversed"
  | "cancel";

export type OdooInvoiceView = {
  /** N° Odoo ; plusieurs factures (jalons) séparées par une virgule. */
  number: string | null;
  /** Échéance la plus proche d'une facture pas encore réglée (AAAA-MM-JJ). */
  dueDate: string | null;
  state: OdooInvoiceState;
  /** Restant dû TVAC, en centimes. */
  residual: number;
  /** Avoirs non annulés, montant HTVA en centimes. */
  credits: { number: string; amount: number; state: string }[];
  /** Fiche Odoo d'une facture unique, si l'adresse publique est connue. */
  url: string | null;
};

const cents = (v: number) => Math.round((v || 0) * 100);
const named = (m: OdooMove) => (m.name && m.name !== "/" ? m.name : null);

/** Ce qui relie une décision à ses pièces Odoo. */
export type OdooKey = {
  /** N° de facture noté à la main avant le constat 1. */
  invoiceNumber: string | null;
  /** Numéro du devis, ou son identifiant : référence `mikado:<clé>:<jalon>`. */
  quoteKey: string;
  /** Factures créées par le circuit des brouillons (BillingRequest). */
  invoiceIds: number[];
};

export function matchesDecision(key: OdooKey, m: OdooMove) {
  if (key.invoiceIds.includes(m.id)) return true;
  const name = named(m);
  if (key.invoiceNumber && name && name.toLowerCase() === key.invoiceNumber.trim().toLowerCase())
    return true;
  return typeof m.ref === "string" && m.ref.startsWith(`mikado:${key.quoteKey}:`);
}

function overallState(live: OdooMove[]): OdooInvoiceState {
  if (live.some((m) => m.state === "draft")) return "draft";
  const p = live.map((m) => m.payment_state);
  if (p.every((s) => s === "reversed")) return "reversed";
  // invoicing_legacy : facture soldée avant la mise en service d'Odoo.
  const settled = (s: string) => s === "paid" || s === "reversed" || s === "invoicing_legacy";
  if (p.every(settled)) return "paid";
  if (p.every((s) => settled(s) || s === "in_payment")) return "in_payment";
  if (p.some((s) => s !== "not_paid")) return "partial";
  return "not_paid";
}

export function odooInvoiceView(
  invoices: OdooMove[],
  credits: OdooMove[],
  baseUrl: string | null = null,
): OdooInvoiceView | null {
  if (!invoices.length) return null;
  const sorted = [...invoices].sort((a, b) => a.id - b.id);
  const live = sorted.filter((m) => m.state !== "cancel");
  const ids = new Set(sorted.map((m) => m.id));
  const open = live.filter((m) => m.state === "posted" && !["paid", "reversed", "invoicing_legacy"].includes(m.payment_state));
  const dues = (open.length ? open : live)
    .map((m) => m.invoice_date_due)
    .filter((d): d is string => !!d)
    .sort();
  const numbers = (live.length ? live : sorted).flatMap((m) => named(m) ?? []);
  return {
    number: numbers.length ? numbers.join(", ") : null,
    dueDate: (open.length ? dues[0] : dues.at(-1)) ?? null,
    state: live.length ? overallState(live) : "cancel",
    residual: live
      .filter((m) => m.state === "posted")
      .reduce((s, m) => s + cents(m.amount_residual), 0),
    credits: credits
      .filter(
        (c) =>
          c.state !== "cancel" &&
          !!c.reversed_entry_id &&
          ids.has(c.reversed_entry_id[0]),
      )
      .sort((a, b) => a.id - b.id)
      .map((c) => ({
        number: named(c) ?? "Avoir en brouillon",
        amount: cents(c.amount_untaxed),
        state: c.state,
      })),
    url:
      baseUrl && sorted.length === 1
        ? `${baseUrl}/web#id=${sorted[0].id}&model=account.move&view_type=form`
        : null,
  };
}
