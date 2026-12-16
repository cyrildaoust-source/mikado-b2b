import { hasDeliveryAddress, type QuoteState } from "./quote";
import { normalizePostalCode, postalCodeValid } from "./postal-address";
import { PHONE_MESSAGE, ZIP_MESSAGE, phoneValid } from "./form-messages";
import { z } from "zod";
import { decodeJson, type Json } from "./json-tree";
import type { FormFields, FormValue } from "./form-value";
import { KeyedError } from "../lib/keyed-error";

export type OrderAddress = {
  address1: string;
  address2: string;
  zip: string;
  city: string;
  countryCode: string;
  phone: string;
};

export const ORDER_ADDRESS_FIELDS = {
  address1: "shipAddress1",
  address2: "shipAddress2",
  zip: "shipZip",
  city: "shipCity",
  countryCode: "shipCountry",
  phone: "shipPhone",
} as const;

export function requiredAddressMessages(country: string) {
  return country === "BE"
    ? { address1: "Rue et numéro, ex. Avenue Brugmann 12.", zip: ZIP_MESSAGE, city: "Commune, ex. Uccle.", phone: PHONE_MESSAGE }
    : {
        address1: "Indiquez la rue et le numéro.",
        zip: "Vérifiez le code postal.",
        city: "Indiquez la commune.",
        phone: "Vérifiez le numéro de téléphone et son indicatif international.",
      };
}

/** Refus d'un champ de l'adresse, avec le nom du champ à corriger. */
export class OrderAddressError extends KeyedError {
  constructor(
    key: string,
    readonly field: string,
  ) {
    super(key);
  }
}

const text = (v: FormValue | Json, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

/** Lit et contrôle l'adresse saisie à la commande. */
export function readOrderAddress(raw: FormFields): OrderAddress {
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

  const required = requiredAddressMessages(countryCode);

  if (!a.address1) throw new OrderAddressError(required.address1, f.address1);

  if (!a.zip) throw new OrderAddressError(required.zip, f.zip);
  if (!postalCodeValid(countryCode, a.zip))
    throw new OrderAddressError(
      countryCode === "BE"
        ? "Code postal belge à 4 chiffres, ex. 1180."
        : "Vérifiez le code postal.",
      f.zip,
    );

  if (!a.city) throw new OrderAddressError(required.city, f.city);
  if (!a.phone)
    throw new OrderAddressError(
      "Indiquez un numéro de téléphone.",
      f.phone,
    );
  if (!phoneValid(a.phone)) throw new OrderAddressError(required.phone, f.phone);
  return a;
}

const textOr = (fallback: string) => z.string().catch(fallback);
/** Adresse gardée en JSON : address1 obligatoire, les autres champs ont leur défaut. */
const storedAddress = z.object({
  address1: z.string(),
  address2: textOr(""),
  zip: textOr(""),
  city: textOr(""),
  countryCode: textOr("BE"),
  phone: textOr(""),
});

/** Adresse gardée sur la décision, ou null. */
export function parseOrderAddress(
  json: string | null | undefined,
): OrderAddress | null {
  if (!json) return null;
  const parsed = storedAddress.safeParse(decodeJson(json));
  return parsed.success ? parsed.data : null;
}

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
