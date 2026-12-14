import db from "../db.server";
import { memo } from "./memo.server";

export function cached<T>(key: string, freshMs: number, load: () => Promise<T>): Promise<T> {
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
        return JSON.parse(row.value) as T;
      } catch {
      }
    }
    return refresh(key, load);
  });
}

const running = new Map<string, Promise<unknown>>();

export function recache<T>(key: string, load: () => Promise<T>): Promise<T> {
  return refresh(key, load);
}

function refresh<T>(key: string, load: () => Promise<T>): Promise<T> {
  const busy = running.get(key);
  if (busy) return busy as Promise<T>;
  const p = (async () => {
    const value = await load();
    const json = JSON.stringify(value);
    await db.readCache
      .upsert({ where: { key }, create: { key, value: json }, update: { value: json, at: new Date() } })
      .catch((e) => console.warn("[cache] écriture", key, e instanceof Error ? e.message.slice(0, 200) : e));
    return value;
  })().finally(() => running.delete(key));
  running.set(key, p);
  return p;
}
