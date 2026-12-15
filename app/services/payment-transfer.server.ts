import QRCode from "qrcode";
import { paymentSchedule, type QuoteState } from "../domain/quote";
import type { Seller } from "../domain/seller";
import { epcPayload, structuredReference, type Transfer } from "../domain/payment-transfer";

export function sellerIban(seller: Seller | null) {
  if (!seller) return null;
  if (seller.iban) return { iban: seller.iban.replace(/\s+/g, ""), bic: seller.bic || "" };
  for (const l of seller.legal ?? []) {
    const m = l.match(/^IBAN ([A-Z0-9 ]+?)(?: · BIC (\S+))?$/);
    if (m) return { iban: m[1].replace(/\s+/g, ""), bic: m[2] || "" };
  }
  return null;
}

export function transferFor(
  decision: { id: number; gross: number },
  state: QuoteState,
  seller: Seller | null,
): (Transfer & { label: string }) | null {
  const account = sellerIban(seller);
  const first = paymentSchedule(state, decision.gross)[0];
  if (!account || !first || first.amount <= 0) return null;
  return {
    name: seller?.name || "",
    iban: account.iban,
    bic: account.bic,
    amount: first.amount,
    reference: structuredReference(decision.id),
    label: first.label,
  };
}

const qrOptions = { errorCorrectionLevel: "M" as const, margin: 1 };

export const transferQrPng = (t: Transfer) =>
  QRCode.toBuffer(epcPayload(t), { ...qrOptions, type: "png", width: 360 });

export const transferQrSvg = (t: Transfer) =>
  QRCode.toString(epcPayload(t), { ...qrOptions, type: "svg" });
