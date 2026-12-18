import {
  accessSchema,
  grossUnit,
  missingEssentials,
  needsDeliveryAddress,
  type QuoteState,
} from "./quote";

type Line = QuoteState["groups"][number]["items"][number];

type Extra = QuoteState["extras"][number];

type Part = NonNullable<Line["parts"]>[number];

const partFields = (l: Part, showRate: boolean) => {
  const fields = {
    id: l.id,
    name: l.name,
    detail: l.detail,
    image: l.image,
    qty: l.qty,
    price: l.price,
    discount: l.discount,
    taxable: l.taxable,
    vatRate: l.vatRate,
    priceConfirmed: l.priceConfirmed,
    chargePercent: l.chargePercent,
    gross: grossUnit(l),
    requiresShipping: l.requiresShipping,
    ...(l.manualRef && { manualRef: l.manualRef }),
    ...(l.manualDelivery && { manualDelivery: l.manualDelivery }),
    ...(l.manualPhoto ? { manualPhoto: l.manualPhoto } : l.manualColor ? { manualColor: l.manualColor } : {}),
    ...(l.areaPricing && l.areaPricing.show !== false && {
      areaPricing: l.areaPricing.show && showRate ? l.areaPricing : {
        hundredths: l.areaPricing.hundredths,
        ...(l.areaPricing.unit && { unit: l.areaPricing.unit }),
      },
    }),
  };

  const withFee: typeof fields & { deliveryFee?: true } = fields;

  if (l.deliveryFee) withFee.deliveryFee = true;

  return withFee;
};

// Lot : ses produits suivent, avec leurs seuls champs publics.
const lineFields = (l: Line, showRate: boolean) => {
  const fields: ReturnType<typeof partFields> & { parts?: ReturnType<typeof partFields>[] } = partFields(l, showRate);

  if (l.parts?.length) fields.parts = l.parts.map((p) => partFields(p, false));

  return fields;
};

export type ClientLine = ReturnType<typeof lineFields>;

export function clientQuote(s: QuoteState) {
  return {
    schemaVersion: s.schemaVersion,
    language: s.language,
    taxPolicy: s.taxPolicy,
    payment: s.payment,
    depositPercent: s.depositPercent,
    project: s.project,
    client: s.client,
    firstName: s.firstName,
    lastName: s.lastName,
    validity: s.validity,
    terms: s.terms,
    delivery: s.delivery,
    access: s.access ?? accessSchema.parse({}),
    note: s.note,
    missing: missingEssentials(s),
    needsAddress: needsDeliveryAddress(s),
    shipping: {
      address1: s.shipping.address1,
      address2: s.shipping.address2,
      zip: s.shipping.zip,
      city: s.shipping.city,
      countryCode: s.shipping.countryCode || "BE",
    },
    hideDiscounts: s.hideDiscounts,
    taxesIncluded: s.taxesIncluded,
    vatFranchise: s.vatFranchise,
    pdfPriceMode: s.pdfPriceMode,
    leadText: s.leadText,
    proClient: Boolean(s.customerVat.trim()),
    groups: s.groups.map((g) => ({
      id: g.id,
      section: g.section,
      sectionId: g.sectionId,
      selected: g.selected,
      items: g.items.map((l) => lineFields(l, !s.vatFranchise)),
    })),
    extras: s.extras.map((e: Extra) => {
      const extra: ClientLine & { selected: boolean; parent?: string } = { ...lineFields(e, !s.vatFranchise), selected: e.selected };

      if (e.parent) extra.parent = e.parent;

      return extra;
    }),
  };
}

export type ClientQuote = ReturnType<typeof clientQuote>;

type ClientPart = ReturnType<typeof partFields>;

const blankPart = ({ gross, areaPricing, ...l }: ClientPart): Part => {
  const part: Part = {
    ...l,
    sku: "",
    variantId: null,
    requiresShipping: l.requiresShipping ?? true,
    ...(areaPricing && { areaPricing: { unitCents: 0, ...areaPricing } }),
    sourcePrice: gross ?? null,
    sourceIncludesTax: gross != null,
    sourceVatRate: gross != null ? l.vatRate : null,
  };

  if (gross != null) part.fromShopGrossPrice = true;

  return part;
};

const blankLine = ({ parts, ...l }: ClientLine): Line => {
  const line: Line = blankPart(l);

  if (parts?.length) line.parts = parts.map(blankPart);

  return line;
};

const blankAddress = {
  address1: "",
  address2: "",
  city: "",
  zip: "",
  countryCode: "BE",
  company: "",
  firstName: "",
  lastName: "",
};

export function fromClientQuote({
  proClient,
  needsAddress: _needsAddress,
  shipping,
  ...c
}: ClientQuote): QuoteState {
  return {
    ...c,
    contact: "",
    email: "",
    phone: "",
    customerId: null,
    customerVat: proClient ? "pro" : "",
    company: "",
    shipping: { ...blankAddress, ...shipping },
    billing: blankAddress,
    billingSame: true,
    currency: "EUR",
    groups: c.groups.map((g) => ({
      ...g,
      syncQty: false,
      items: g.items.map(blankLine),
    })),
    extras: c.extras.map((e) => ({ ...blankLine(e), selected: e.selected, parent: e.parent })),
  };
}
