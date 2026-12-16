import db from "../db.server";
import type { FormValue } from "../domain/form-value";
import type { JsonInput } from "../domain/json-tree";
import {
  basketAddResult,
  basketAdditions,
  parseBasketItem,
  type BasketAddResult,
} from "../domain/sample-basket";
import { parseSampleItems } from "../domain/samples";
import { createSampleRequest, staleBasket } from "./samples.server";

// Panier d'échantillons en base (audit architecte, constat 11, 15/12/2026).

const fields = {
  id: true,
  variantId: true,
  productId: true,
  vendor: true,
  title: true,
  finish: true,
  sku: true,
  image: true,
} as const;

export function listBasket(userId: number) {
  return db.sampleBasketItem.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: fields,
  });
}

// Une ligne est immuable. Retirer puis reprendre la même finition lui donne un nouvel id.
export function basketVersion(items: { id: number }[]) {
  return items.map((i) => i.id).join(",");
}

/** Une relecture peut constater un changement de compte dans un autre onglet. */
export async function currentBasket(userId: number) {
  const items = await listBasket(userId);
  return { userId, items, version: basketVersion(items) };
}

export async function addToBasket(userId: number, raw: JsonInput): Promise<BasketAddResult> {
  const item = parseBasketItem(raw);
  const current = await listBasket(userId);
  const result = basketAddResult(current, item);
  if (result === "added" && item)
    await db.sampleBasketItem
      .create({ data: { userId, ...item } })
      // Deux clics rapprochés : la contrainte unique a déjà gardé la finition.
      .catch(() => null);
  return result;
}

export async function removeFromBasket(userId: number, variantId: string) {
  await db.sampleBasketItem.deleteMany({ where: { userId, variantId: variantId.slice(0, 120) } });
}

/** Reprise de l'ancienne sélection du navigateur : rien de perdu, pas de doublon. */
export async function importToBasket(userId: number, raw: FormValue) {
  const current = await listBasket(userId);
  const add = basketAdditions(current, parseSampleItems(raw));
  if (add.length)
    await db.sampleBasketItem.createMany({
      data: add.map((i) => ({ userId, ...i })),
      skipDuplicates: true,
    });
  return add.length;
}

/** Le panier part en une demande, puis se vide. */
export async function sendBasket(
  userId: number,
  form: { version: FormValue; project: FormValue; neededBy: FormValue; delivery: FormValue; note: FormValue },
) {
  const items = await listBasket(userId);
  if (!items.length) return { ok: false as const, error: "Aucun échantillon à demander." };
  if (basketVersion(items) !== form.version) return staleBasket;
  return createSampleRequest(userId, { ...form, items }, items.map((i) => i.id));
}
