import type { FormValue } from "../domain/form-value";
import db from "../db.server";
import { readState } from "../domain/quote";
import {
  BRAND_NOTE_MAX,
  brandDemand,
  cleanBrand,
  type BrandDemandRow,
} from "../domain/brand-demand";

/** Au-delà, une même personne n'enregistre plus de demande ce jour-là. */
const DAILY_LIMIT = 20;

/** « Une marque vous manque ? » : une demande par marque et par personne. */
export async function requestBrand(
  shop: string,
  userId: number,
  rawBrand: FormValue,
  rawNote: FormValue,
) {
  const brand = cleanBrand(rawBrand);
  if (!brand) throw Error("Indiquez le nom de la marque.");
  const note = String(rawNote ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BRAND_NOTE_MAX);
  const today = await db.brandRequest.count({
    where: { userId, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
  });
  if (today >= DAILY_LIMIT) throw Error("Merci, nous avons déjà vos demandes du jour.");
  const same = await db.brandRequest.findFirst({
    where: { shop, userId, brand: { equals: brand, mode: "insensitive" } },
  });
  if (same) {
    if (note && note !== same.note)
      await db.brandRequest.update({ where: { id: same.id }, data: { note } });
    return { brand, again: true };
  }
  await db.brandRequest.create({ data: { shop, userId, brand, note } });
  return { brand, again: false };
}

/**
 * Vue de Mikado Deco : marques demandées, citées, devisées et commandées par
 * les architectes (comptes Mikado Studio et administrateur exclus).
 */
export async function brandDemandView(
  shop: string,
  catalogue: string[],
): Promise<BrandDemandRow[]> {
  const users = await db.user.findMany({
    where: { role: { not: "admin" }, house: false },
    select: { id: true },
  });
  const ids = users.map((u) => u.id);
  const [requests, practice, quotes] = await Promise.all([
    db.brandRequest.findMany({
      where: { shop, userId: { in: ids } },
      orderBy: { createdAt: "desc" },
      select: { userId: true, brand: true, note: true },
    }),
    db.practiceProfile.findMany({
      where: { userId: { in: ids }, brands: { not: "" } },
      select: { userId: true, brands: true },
    }),
    db.quote.findMany({
      where: { shop, ownerId: { in: ids }, status: { not: "deleted" } },
      select: { id: true, status: true, state: true },
    }),
  ]);
  return brandDemand({
    catalogue,
    requests,
    practice,
    quotes: quotes.map((q) => ({ id: q.id, status: q.status, state: readState(q.state) })),
  });
}
