import { clientNames, lineTax, lineTotal, type Line, type QuoteState } from "./quote";

export type PdfPriceMode = "htva" | "tvac";

export function isPdfPriceMode(value: unknown): value is PdfPriceMode {
  return value === "htva" || value === "tvac";
}

export function suggestedPdfPriceMode(s: QuoteState): PdfPriceMode {
  return clientNames(s).company.trim() || s.customerVat.trim() ? "htva" : "tvac";
}

export function defaultPdfPriceMode(s: QuoteState, published = false): PdfPriceMode {
  // Les anciennes versions figées, sans choix enregistré, étaient en HTVA.
  return s.pdfPriceMode ?? (published ? "htva" : suggestedPdfPriceMode(s));
}

// La TVA est arrondie par ligne après remise, et par composant dans un lot.
export function displayLineTotal(line: Line, mode: PdfPriceMode): number {
  return lineTotal(line) + (mode === "tvac" ? lineTax(line) : 0);
}

export function displayUnitPrice(line: Line, mode: PdfPriceMode): number {
  if (mode === "htva") return line.price;
  return displayLineTotal({ ...line, qty: 1, discount: 0 }, mode);
}
