import { hasDeliveryAddress, type QuoteState } from "./quote";
import { normalizePostalCode, postalCodeValid } from "./postal-address";
import { PHONE_MESSAGE, ZIP_MESSAGE, phoneValid } from "./form-messages";
import { KeyedError } from "../lib/keyed-error";
import { fieldOf } from "./fields";
import { UserRefusal } from "./refusal";

/**
 * Adresse de livraison demandée à la commande (Cyril, 13/12/2026) : un devis
 * se prépare et s'envoie sans elle ; le client la donne en acceptant en
 * ligne, l'architecte en commandant directement. Elle est gardée sur la
 * décision, la révision figée (PDF) ne change pas.
 */
export type OrderAddress = {
  address1: string;
  address2: string;
  zip: string;
  city: string;
  countryCode: string;
  phone: string;
};

/** Noms des champs du formulaire de commande. */
export const ORDER_ADDRESS_FIELDS = {
  address1: "shipAddress1",
  address2: "shipAddress2",
  zip: "shipZip",
  city: "shipCity",
  countryCode: "shipCountry",
  phone: "shipPhone",
} as const;

/** Refus d'un champ de l'adresse, avec le nom du champ à corriger. */
export class OrderAddressError extends KeyedError {
  constructor(
    key: string,
    readonly field: string,
  ) {
    super(key);
  }
}

const text = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

/** Lit et contrôle l'adresse saisie à la commande. */
export function readOrderAddress(raw: Record<string, unknown>): OrderAddress {
  const f = ORDER_ADDRESS_FIELDS;
  const countryCode = /^[A-Z]{2}$/.test(
    text(raw[f.countryCode], 2).toUpperCase(),
  )
    ? text(raw[f.countryCode], 2).toUpperCase()
    : "BE";
  const a: OrderAddress = {
    address1: text(raw[f.address1], 150),
    address2: text(raw[f.address2], 150),
    zip: normalizePostalCode(countryCode, text(raw[f.zip], 20)),
    city: text(raw[f.city], 150),
    countryCode,
    phone: text(raw[f.phone], 40),
  };
  if (!a.address1)
    throw new OrderAddressError(
      "Rue et numéro, ex. Avenue Brugmann 12.",
      f.address1,
    );
  if (!a.zip) throw new OrderAddressError(ZIP_MESSAGE, f.zip);
  if (!postalCodeValid(countryCode, a.zip))
    throw new OrderAddressError(
      countryCode === "BE"
        ? "Code postal belge à 4 chiffres, ex. 1180."
        : "Vérifiez le code postal.",
      f.zip,
    );
  if (!a.city)
    throw new OrderAddressError(
      "Commune, ex. Uccle.",
      f.city,
    );
  // Téléphone obligatoire : le transporteur appelle avant de livrer (14/12/2026).
  if (!a.phone)
    throw new OrderAddressError(
      "Indiquez un numéro de téléphone.",
      f.phone,
    );
  if (!phoneValid(a.phone)) throw new OrderAddressError(PHONE_MESSAGE, f.phone);
  return a;
}

/** Adresse gardée sur la décision, ou null. */
export function parseOrderAddress(
  json: string | null | undefined,
): OrderAddress | null {
  if (!json) return null;
  try {
    const a: unknown = JSON.parse(json);
    const address1 = fieldOf(a, "address1");
    if (typeof address1 !== "string") return null;
    const str = (k: keyof OrderAddress, fallback: string) => {
      const v = fieldOf(a, k);
      return typeof v === "string" ? v : fallback;
    };
    return {
      address1,
      address2: str("address2", ""),
      zip: str("zip", ""),
      city: str("city", ""),
      countryCode: str("countryCode", "BE"),
      phone: str("phone", ""),
    };
  } catch {
    return null;
  }
}

/**
 * La révision telle qu'elle se livre : l'adresse donnée à la commande
 * remplace l'adresse vide du devis (et la facturation, si elle suit la
 * livraison). Une révision qui avait déjà son adresse la garde.
 */
export function withOrderAddress<
  T extends Pick<QuoteState, "shipping" | "billing" | "billingSame" | "phone">,
>(state: T, json: string | null | undefined): T {
  const a = parseOrderAddress(json);
  if (!a || hasDeliveryAddress(state.shipping)) return state;
  const shipping = {
    ...state.shipping,
    address1: a.address1,
    address2: a.address2,
    zip: a.zip,
    city: a.city,
    countryCode: a.countryCode,
  };
  return {
    ...state,
    shipping,
    billing: state.billingSame ? shipping : state.billing,
    phone: state.phone || a.phone,
  };
}

/** L'adresse sous les noms du formulaire, pour la relire plus tard. */
export function orderAddressFields(a: OrderAddress) {
  const f = ORDER_ADDRESS_FIELDS;
  return {
    [f.address1]: a.address1,
    [f.address2]: a.address2,
    [f.zip]: a.zip,
    [f.city]: a.city,
    [f.countryCode]: a.countryCode,
    [f.phone]: a.phone,
  };
}
