import db from "../db.server";
import { quoteSchema } from "../domain/quote";
import { billingMilestones } from "../domain/billing";
import {
  matchesDecision,
  odooInvoiceView,
  type OdooKey,
  type OdooMove,
  type OdooInvoiceView,
} from "../domain/odoo-invoice";
import {
  odooConfigured,
  odooId,
  odooPublicUrl,
  odooRpc,
  type OdooRpc,
} from "./odoo.server";
import { billingMode, requestBilling } from "./billing-v2.server";
import { markInvoiced, markPaid } from "./decision.server";

// Constat 1 (Cyril, 14/12/2026) : « À facturer » lit la facture dans Odoo.
// Lecture seule ; la seule écriture Odoo reste le brouillon du circuit
// existant (requestBilling, puis le worker), coupé tant que
// ODOO_AUTOMATION_ENABLED n'est pas à true.

const moveFields = [
  "id",
  "name",
  "state",
  "payment_state",
  "amount_untaxed",
  "amount_residual",
  "invoice_date_due",
  "ref",
  "reversed_entry_id",
];

/** Lecture seule : il suffit des clés, l'automatisation peut rester coupée. */
export const odooReadable = (shop: string) =>
  odooConfigured() && process.env.ODOO_SHOP === shop;

/** Une page ne doit pas attendre les 65 s du pont : 10 s, puis repli. */
const READ_TIMEOUT = 10_000;

function within<T>(p: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error("Odoo ne répond pas.")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export type DecisionRef = {
  id: number;
  quoteId: number;
  /** Numéro affiché du devis (`#id` faute de numéro). */
  number: string;
  invoiceNumber: string | null;
};

export type OdooRead = {
  available: boolean;
  byDecision: Map<number, OdooInvoiceView | null>;
};

/**
 * Factures et avoirs Odoo de chaque décision : par la facture du circuit des
 * brouillons, par le n° noté à la main, ou par la référence `mikado:<devis>:`.
 * Odoo absent ou en panne : available faux, la saisie à la main reste.
 */
export async function readOdooInvoices(
  shop: string,
  rows: DecisionRef[],
  rpc: OdooRpc = odooRpc,
): Promise<OdooRead> {
  const byDecision = new Map<number, OdooInvoiceView | null>();
  if (!odooReadable(shop)) return { available: false, byDecision };
  if (!rows.length) return { available: true, byDecision };
  try {
    const requests = await db.billingRequest.findMany({
      where: { quoteId: { in: rows.map((r) => r.quoteId) }, invoiceId: { not: null } },
      select: { quoteId: true, invoiceId: true },
    });
    const keys = new Map<number, OdooKey>(
      rows.map((r) => [
        r.id,
        {
          invoiceNumber: r.invoiceNumber,
          quoteKey: r.number.startsWith("#") ? String(r.quoteId) : r.number,
          invoiceIds: requests
            .filter((q) => q.quoteId === r.quoteId)
            .map((q) => q.invoiceId!),
        },
      ]),
    );
    const terms: unknown[][] = [];
    const ids = [...keys.values()].flatMap((k) => k.invoiceIds);
    const names = rows.flatMap((r) => (r.invoiceNumber ? [r.invoiceNumber] : []));
    if (ids.length) terms.push(["id", "in", ids]);
    if (names.length) terms.push(["name", "in", names]);
    for (const k of new Set([...keys.values()].map((k) => k.quoteKey)))
      terms.push(["ref", "=like", `mikado:${k}:%`]);
    const company = odooId("ODOO_COMPANY_ID");
    const context = { allowed_company_ids: [company] };
    const invoices = await within(
      rpc<OdooMove[]>(
        "account.move",
        "search_read",
        [
          [
            ["move_type", "=", "out_invoice"],
            ["company_id", "=", company],
            ...Array(terms.length - 1).fill("|"),
            ...terms,
          ],
        ],
        { fields: moveFields, limit: 500, context },
      ),
      READ_TIMEOUT,
    );
    const credits = invoices.length
      ? await within(
          rpc<OdooMove[]>(
            "account.move",
            "search_read",
            [
              [
                ["move_type", "=", "out_refund"],
                ["company_id", "=", company],
                ["reversed_entry_id", "in", invoices.map((m) => m.id)],
              ],
            ],
            { fields: moveFields, limit: 500, context },
          ),
          READ_TIMEOUT,
        )
      : [];
    const base = odooPublicUrl();
    for (const r of rows) {
      const mine = invoices.filter((m) => matchesDecision(keys.get(r.id)!, m));
      byDecision.set(r.id, odooInvoiceView(mine, credits, base));
    }
    return { available: true, byDecision };
  } catch (e) {
    console.error("[odoo] lecture des factures", e instanceof Error ? e.message : e);
    return { available: false, byDecision: new Map() };
  }
}

const brusselsToday = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Brussels" });

/**
 * Reporte dans Mikado Pro ce qu'Odoo établit, pour que le parrainage suive :
 * facture validée → décision facturée (n°, échéance, crédit déduit) ; facture
 * soldée sans avoir → payée ce jour (Odoo ne donne pas ici la date du
 * paiement). Les avoirs ne sont pas reportés : ils se lisent dans `credits`.
 * Rend le nombre de décisions mises à jour.
 */
export async function applyOdooFacts(
  shop: string,
  rows: (DecisionRef & {
    status: string;
    paidAt: string | null;
    referralCredit: number;
  })[],
  read: OdooRead,
) {
  let changed = 0;
  for (const r of rows) {
    const o = read.byDecision.get(r.id);
    if (!o?.number || ["draft", "cancel", "reversed"].includes(o.state)) continue;
    try {
      if (r.status === "signed" && o.dueDate) {
        await markInvoiced(shop, r.id, null, o.dueDate, r.referralCredit, o.number);
        changed++;
      } else if (
        r.status === "invoiced" &&
        !r.paidAt &&
        o.state === "paid" &&
        !o.credits.length
      ) {
        await markPaid(shop, r.id, null, brusselsToday());
        changed++;
      }
    } catch (e) {
      console.error(`[odoo] décision ${r.id}`, e instanceof Error ? e.message : e);
    }
  }
  return changed;
}

/**
 * « Créer la facture dans Odoo » : demande le brouillon de la prochaine
 * échéance du devis par le circuit existant (requestBilling). Refusé tant que
 * le connecteur n'est pas activé ou que le devis n'a pas sa commande Shopify.
 */
export async function requestOdooInvoice(
  shop: string,
  decisionId: number,
  actor: string | null,
  milestoneConfirmed = false,
) {
  if (billingMode(shop) === "disabled")
    throw Error("Le connecteur Odoo n’est pas activé pour cette boutique.");
  const d = await db.quoteDecision.findFirst({
    where: { id: decisionId, quote: { shop } },
    select: {
      status: true,
      quote: { select: { id: true, state: true, billingRequests: { select: { kind: true } } } },
    },
  });
  if (!d || !["signed", "invoiced"].includes(d.status))
    throw Error("Seule une commande contresignée se facture.");
  const state = quoteSchema.parse(JSON.parse(d.quote.state));
  const asked = new Set(d.quote.billingRequests.map((b) => b.kind));
  const next = billingMilestones({ ...state, vatFranchise: false }).find(
    (m) => !asked.has(m.kind),
  );
  if (!next) throw Error("Toutes les factures de ce devis sont déjà demandées à Odoo.");
  await requestBilling(shop, d.quote.id, next.kind, actor, milestoneConfirmed);
  return next.label;
}
