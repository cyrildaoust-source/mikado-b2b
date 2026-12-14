import type { VatNumber } from "../domain/vat";

/**
 * Registre européen de TVA (VIES) : dit si un numéro est actif et donne, le
 * plus souvent, le nom et l'adresse déclarés. Aucune clé n'est nécessaire.
 * « unavailable » couvre une panne ou un délai dépassé : la demande attend
 * alors Mikado Deco au lieu d'ouvrir un compte.
 */
export type ViesResult =
  | { status: "valid"; name: string; address: string }
  | { status: "invalid" }
  | { status: "unavailable"; reason: string };

type Lookup = (vat: VatNumber) => Promise<ViesResult>;
let override: Lookup | null = null;
/** Les tests posent ici une réponse fixe. */
export function setViesLookup(l: Lookup | null) {
  override = l;
}

const clean = (s: unknown) => {
  const t = typeof s === "string" ? s.replace(/\s*\n\s*/g, ", ").trim() : "";
  return t === "---" ? "" : t;
};

export async function checkVies(vat: VatNumber): Promise<ViesResult> {
  if (override) return override(vat);
  const url = `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${vat.country}/vat/${vat.number}`;
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { status: "unavailable", reason: `VIES ${r.status}` };
    // SAFETY: réponse du service VIES, champs lus ensuite.
    const body = (await r.json()) as {
      isValid?: boolean;
      userError?: string;
      name?: string;
      address?: string;
    };
    if (body.isValid)
      return { status: "valid", name: clean(body.name), address: clean(body.address) };
    if (body.userError && !["VALID", "INVALID", "INVALID_INPUT"].includes(body.userError))
      return { status: "unavailable", reason: body.userError };
    return { status: "invalid" };
  } catch (e) {
    return { status: "unavailable", reason: e instanceof Error ? e.name : "erreur" };
  }
}
