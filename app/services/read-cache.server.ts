import type { z } from "zod";
import db from "../db.server";
import { memo } from "./memo.server";

/**
 * Lecture gardée en base (13/12/2026, Cyril : la page Échantillons « met 45 ans
 * à s'afficher »). Le cache en mémoire meurt avec chaque instance serveur ;
 * celui-ci vaut pour toutes. Une valeur périmée est servie tout de suite et
 * relue en arrière-plan ; seule une clé jamais lue attend Shopify. Une erreur
 * de la base retombe sur la lecture directe. Une valeur gardée qui ne suit
 * plus `schema` est relue comme une valeur illisible.
 */
export function cached<T>(
  key: string,
  freshMs: number,
  schema: z.ZodType<T>,
  load: () => Promise<T>,
): Promise<T> {
  return memo(`db:${key}`, Math.min(freshMs, 600000), async () => {
    const t = Date.now();
    const row = await db.readCache.findUnique({ where: { key } }).catch((e) => {
      console.warn("[cache] lecture", key, e instanceof Error ? e.message.slice(0, 200) : e);
      return null;
    });
    if (!row) console.info(`[cache] ${key} absent (${Date.now() - t} ms)`);
    if (row) {
      if (Date.now() - row.at.getTime() > freshMs) void refresh(key, load).catch(() => {});
      try {
        const kept = schema.safeParse(JSON.parse(row.value));
        if (kept.success) return kept.data;
      } catch {
      }
    }
    return refresh(key, load);
  });
}

const running = new Map<string, Promise<unknown>>();

export function recache<T>(key: string, load: () => Promise<T>, options?: { requireWrite: boolean }): Promise<T> {
  return refresh(key, load, options?.requireWrite);
}

function refresh<T>(key: string, load: () => Promise<T>, requireWrite = false): Promise<T> {
  const busy = running.get(key);
  if (busy) /* SAFETY: la lecture en cours sous cette clé est celle de load, de type T. */ return busy as Promise<T>;
  const p = (async () => {
    const value = await load();
    const json = JSON.stringify(value);
    await db.readCache
      .upsert({ where: { key }, create: { key, value: json }, update: { value: json, at: new Date() } })
      .catch((e) => {
        if (requireWrite) throw e;
        console.warn("[cache] écriture", key, e instanceof Error ? e.message.slice(0, 200) : e);
      });
    return value;
  })().finally(() => running.delete(key));
  running.set(key, p);
  return p;
}
