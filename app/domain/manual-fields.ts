import { z } from "zod";
import { imageSize } from "../services/image-size";

/** Une ligne mesurée reste un seul forfait dans le devis et dans Shopify. */
export const MAX_AREA_HUNDREDTHS = 100_000_000;

/** Plafond d'un prix unitaire ou du coût du forfait, en centimes. */
export const LINE_PRICE_MAX = 100_000_000;
const hundredths = z.number().int().positive().max(MAX_AREA_HUNDREDTHS);
const amount = z.number().int().min(0).max(LINE_PRICE_MAX);
const unit = z.enum(["m2", "l", "roll", "m", "h", "piece"]);

export type ManualUnit = z.infer<typeof unit>;

export const measure = z.object({
  hundredths,
  unit: unit.optional(),
  show: z.boolean().optional(),
});

const labour = z.object({ hundredths, unitCents: amount });

const costs = z.object({
  materials: labour.extend({ unit }).optional(),
  labour: labour.optional(),
  subcontract: amount.optional(),
});

type Costs = z.infer<typeof costs>;

// Arrondir par poste. Un prix de revient nul est différent d'un coût inconnu.
function sum({ materials, labour, subcontract }: Costs) {
  if (!materials && !labour && subcontract === undefined) return undefined;

  const subtotal = (item?: Costs["labour"]) =>
    item ? Math.round(item.hundredths * item.unitCents / 100) : 0;

  return subtotal(materials) + subtotal(labour) + (subcontract ?? 0);
}

const costBreakdown = costs.refine((value) => (sum(value) ?? 0) <= LINE_PRICE_MAX, {
  message: "Le coût total ne peut pas dépasser 1 000 000 €.",
});

export function breakdownCost(cost: Costs): number | undefined {
  const result = costBreakdown.safeParse(cost);

  return result.success ? sum(result.data) : undefined;
}

export const MANUAL_PHOTO_MAX = 45_000;
export const MANUAL_PHOTO_SIDE = 420;
export const manualColorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
const prefix = "data:image/jpeg;base64,";

export const manualPhotoSchema = z.string().refine((value) => {
  if (value.length > MANUAL_PHOTO_MAX || !value.startsWith(prefix)) return false;
  const payload = value.slice(prefix.length);

  if (payload.length % 4 !== 0 || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(payload)) return false;
  const binary = atob(payload);

  // Ne pas diffuser les métadonnées EXIF, qui peuvent contenir la localisation.
  if (!binary.endsWith("\xff\xd9") || binary.includes("Exif\x00\x00")) return false;
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  const size = imageSize(bytes, "image/jpeg");

  return !!size && size.width > 0 && size.height > 0 &&
    Math.max(size.width, size.height) <= MANUAL_PHOTO_SIDE;
}, { message: "La vignette du devis est invalide." });

const delivery = z.enum(["included", "extra", "pickup", "none"]);

export const manualFields = {
  pendingQuote: z.boolean().optional(),
  unitCost: amount.optional(),
  costBreakdown: costBreakdown.optional(),
  manualPreset: z.enum([
    "paint", "paintOnly", "wallpaper", "installation", "joinery",
    "plumbing", "upholstery", "curtains", "custom",
  ]).optional(),
  manualDelivery: delivery.optional(),
  manualRef: z.string().trim().max(120).optional(),
  manualColor: manualColorSchema.optional(),
  manualPhoto: manualPhotoSchema.optional(),
};

/** Le métrage et les coûts restent utiles avant réception du devis du prestataire. */
export function pendingPrice(area?: z.infer<typeof measure>) {
  return {
    pendingQuote: true,
    price: 0,
    priceConfirmed: false,
    manualGross: undefined,
    areaPricing: area && { ...area, unitCents: 0 },
  };
}

/** Le détail validé fait foi, même si le brouillon contient un ancien total. */
export function normalizeManualFields<L extends {
  costBreakdown?: Costs;
  manualDelivery?: z.infer<typeof delivery>;
  pendingQuote?: boolean;
  areaPricing?: z.infer<typeof measure>;
}>(line: L): L {
  const { costBreakdown, manualDelivery, pendingQuote } = line;

  if (!costBreakdown && !manualDelivery && !pendingQuote) return line;

  return {
    ...line,
    ...(pendingQuote && pendingPrice(line.areaPricing)),
    ...(costBreakdown && { unitCost: sum(costBreakdown) }),
    ...(manualDelivery && { requiresShipping: manualDelivery === "included" || manualDelivery === "extra" }),
  };
}
