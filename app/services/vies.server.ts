import type { VatNumber } from "../domain/vat";

export type ViesResult =
  | { status: "valid"; name: string; address: string }
  | { status: "invalid" }
  | { status: "unavailable"; reason: string };

type Lookup = (vat: VatNumber) => Promise<ViesResult>;
let lookupForTests: Lookup | null = null;
export function setViesLookupForTests(l: Lookup | null) {
  lookupForTests = l;
}

const clean = (s: unknown) => {
  const t = typeof s === "string" ? s.replace(/\s*\n\s*/g, ", ").trim() : "";
  return t === "---" ? "" : t;
};

export async function checkVies(vat: VatNumber): Promise<ViesResult> {
  if (lookupForTests) return lookupForTests(vat);
  const url = `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${vat.country}/vat/${vat.number}`;
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { status: "unavailable", reason: `VIES ${r.status}` };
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
