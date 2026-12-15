/**
 * Communication structurée belge (+++123/4567/89012+++) : dix chiffres et
 * leur reste modulo 97 (97 quand le reste vaut 0).
 */
export function structuredReference(base: number) {
  const digits = String(Math.abs(Math.trunc(base)) % 10_000_000_000).padStart(10, "0");
  const check = Number(BigInt(digits) % 97n) || 97;
  const all = `${digits}${String(check).padStart(2, "0")}`;
  return `+++${all.slice(0, 3)}/${all.slice(3, 7)}/${all.slice(7)}+++`;
}

export function validStructuredReference(ref: string) {
  const m = /^\+\+\+(\d{3})\/(\d{4})\/(\d{5})\+\+\+$/.exec(ref.trim());
  if (!m) return false;
  const all = m.slice(1).join("");
  const check = Number(BigInt(all.slice(0, 10)) % 97n) || 97;
  return check === Number(all.slice(10));
}

export type Transfer = {
  name: string;
  iban: string;
  bic?: string;
  amount: number;
  reference: string;
};

/**
 * Contenu du QR code EPC (« QR de virement SEPA », version 002) : les
 * applications bancaires belges et européennes préremplissent le virement.
 * La communication structurée va dans la zone libre, où les banques belges la
 * reconnaissent.
 */
export function epcPayload(t: Transfer) {
  const clean = (s: string, max: number) =>
    s.replace(/[\r\n]+/g, " ").trim().slice(0, max);
  const euros = (t.amount / 100).toFixed(2);
  return [
    "BCD",
    "002",
    "1",
    "SCT",
    clean(t.bic || "", 11),
    clean(t.name, 70),
    t.iban.replace(/\s+/g, "").toUpperCase(),
    `EUR${euros}`,
    "",
    "",
    clean(t.reference, 140),
  ].join("\n");
}
