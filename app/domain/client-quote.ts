import {
  accessSchema,
  grossUnit,
  missingEssentials,
  needsDeliveryAddress,
  type QuoteState,
} from "./quote";

/**
 * Ce que la page du client reçoit d'une révision figée : une liste blanche de
 * champs. Restent chez Mikado Pro : identifiants Shopify (produit, variante,
 * client), prix source du catalogue, famille, référence interne, adresse de
 * facturation, téléphone, e-mail et TVA du client. Le prix pro et la remise de palier ne sont jamais
 * dans un devis ; ils ne peuvent donc pas fuiter par ici.
 */
type Line = QuoteState["groups"][number]["items"][number];
type Extra = QuoteState["extras"][number];

type Part = NonNullable<Line["parts"]>[number];
const partFields = (l: Part) => {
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
  // Prix public TVAC de la boutique (celui du site), quand la ligne en part :
  // le total du client tombe alors au centime sur le prix du site.
  gross: grossUnit(l),
  };
  const withFee: typeof fields & { deliveryFee?: true } = fields;
  if (l.deliveryFee) withFee.deliveryFee = true;
  return withFee;
};
// Lot : ses produits suivent, avec leurs seuls champs publics.
const lineFields = (l: Line) => {
  const fields: ReturnType<typeof partFields> & { parts?: ReturnType<typeof partFields>[] } = partFields(l);
  if (l.parts?.length) fields.parts = l.parts.map(partFields);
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
    // Constat 37 : l'accès du client à son propre lieu de livraison.
    access: s.access ?? accessSchema.parse({}),
    note: s.note,
    // Constat 29 : ce qui manque pour une commande ferme (rien de privé).
    missing: missingEssentials(s),
    // Adresse de livraison à donner avec l'accord (Cyril, 13/12/2026).
    needsAddress: needsDeliveryAddress(s),
    // Test complet du 14/12/2026 : l'adresse que le devis connaît déjà, pour
    // la montrer ou préremplir le formulaire. Elle figure déjà sur le PDF du
    // même lien ; le téléphone et l'e-mail restent chez Mikado Pro.
    shipping: {
      address1: s.shipping.address1,
      address2: s.shipping.address2,
      zip: s.shipping.zip,
      city: s.shipping.city,
      countryCode: s.shipping.countryCode || "BE",
    },
    hideDiscounts: s.hideDiscounts,
    taxesIncluded: s.taxesIncluded,
    // Audit architecte du 12/12/2026 : bureau en franchise (pas de TVA) et
    // client professionnel (prix HTVA) ou particulier (prix TVAC par ligne).
    vatFranchise: s.vatFranchise,
    leadText: s.leadText,
    proClient: Boolean(s.customerVat.trim()),
    groups: s.groups.map((g) => ({
      id: g.id,
      section: g.section,
      sectionId: g.sectionId,
      selected: g.selected,
      items: g.items.map(lineFields),
    })),
    extras: s.extras.map((e: Extra) => {
      const extra: ClientLine & { selected: boolean; parent?: string } = { ...lineFields(e), selected: e.selected };
      if (e.parent) extra.parent = e.parent;
      return extra;
    }),
  };
}

export type ClientQuote = ReturnType<typeof clientQuote>;

/** Champs internes neutres : les calculs du devis tournent sans eux. */
type ClientPart = ReturnType<typeof partFields>;
const blankPart = ({ gross, ...l }: ClientPart): Part => {
  const part: Part = {
    ...l,
    sku: "",
    variantId: null,
    requiresShipping: true,
    sourcePrice: gross ?? null,
    sourceIncludesTax: gross != null,
    sourceVatRate: gross != null ? l.vatRate : null,
  };
  if (gross != null) part.exactGross = true;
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

/** Révision complète pour les calculs côté navigateur, sans donnée interne. */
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
    // Pas le numéro du client : seulement le fait qu'il en a un.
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
