import { z } from "zod";
import type { SampleItemInput } from "../domain/samples";
import { decodeJson, listOf } from "../domain/json-tree";

const kept = z.string().catch("");

/** Entrée gardée : l'identifiant de variante est exigé, un autre champ illisible prend sa valeur vide. */
const pickedSchema = z.object({
  variantId: z.string(),
  productId: kept,
  vendor: kept,
  title: kept,
  finish: kept,
  sku: kept,
  price: z.number().catch(0),
  image: kept,
  dimensions: kept,
  lead: kept,
  addedAt: kept,
});

export function parseSelection(raw: string): SampleItemInput[] {
  return (listOf(decodeJson(raw)) ?? []).flatMap((x) => {
    const p = pickedSchema.safeParse(x);

    return p.success ? [p.data] : [];
  });
}
