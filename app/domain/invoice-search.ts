/**
 * Recherche dans la file d'À facturer (relecture 6, défaut 1) : la frappe
 * filtre les lignes déjà affichées, par numéro de devis ou de facture,
 * projet, client, bureau ou architecte, sans tenir compte des accents.
 */
import { fold } from "./search-fold";

export type InvoiceSearchRow = {
  number: string;
  project: string;
  customer: string;
  client: string;
  firm: string;
  architect?: string | null;
  invoiceNumber?: string | null;
};

export function invoiceMatches(row: InvoiceSearchRow, query: string) {
  const q = fold(query);
  if (!q) return true;
  const text = fold(
    [row.number, row.project, row.customer, row.client, row.firm, row.architect, row.invoiceNumber]
      .filter(Boolean)
      .join(" "),
  );
  return text.includes(q);
}
