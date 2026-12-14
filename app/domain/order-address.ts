import { hasDeliveryAddress, type QuoteState } from "./quote";
import { normalizePostalCode, postalCodeValid } from "./postal-address";
import { PHONE_MESSAGE, ZIP_MESSAGE, phoneValid } from "./form-messages";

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

export class OrderAddressError extends Error {
  constructor(
    message: string,
    readonly field: string,
  ) {
    super(message);
  }
}

const text = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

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
      "Indiquez la rue et le numéro de la livraison, comme Avenue Brugmann 12.",
      f.address1,
    );
  if (!a.zip) throw new OrderAddressError(ZIP_MESSAGE, f.zip);
  if (!postalCodeValid(countryCode, a.zip))
    throw new OrderAddressError(
      countryCode === "BE"
        ? "Saisissez un code postal belge de 4 chiffres, comme 1180."
        : "Vérifiez le code postal.",
      f.zip,
    );
  if (!a.city)
    throw new OrderAddressError(
      "Indiquez la commune de livraison, comme Uccle.",
      f.city,
    );
  if (!a.phone)
    throw new OrderAddressError(
      "Indiquez un numéro de téléphone.",
      f.phone,
    );
  if (!phoneValid(a.phone)) throw new OrderAddressError(PHONE_MESSAGE, f.phone);
  return a;
}

export function parseOrderAddress(
  json: string | null | undefined,
): OrderAddress | null {
  if (!json) return null;
  try {
    const a = JSON.parse(json) as Partial<OrderAddress>;
    if (!a || typeof a.address1 !== "string") return null;
    return {
      address1: a.address1,
      address2: a.address2 ?? "",
      zip: a.zip ?? "",
      city: a.city ?? "",
      countryCode: a.countryCode ?? "BE",
      phone: a.phone ?? "",
    };
  } catch {
    return null;
  }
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
