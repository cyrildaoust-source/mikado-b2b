const store = new Map<string, { at: number; value: Promise<unknown> }>();

export function memo<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
): Promise<T> {
  const now = Date.now(),
    hit = store.get(key);
  if (hit && now - hit.at < ttlMs) return /* SAFETY: la valeur mise en cache sous cette clé est celle de fn, de type T. */ hit.value as Promise<T>;
  const value = load();
  store.set(key, { at: now, value });
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key);
  });
  if (store.size > 500) store.delete(store.keys().next().value!);
  return value;
}

export function forgetMemo(key: string) {
  store.delete(key);
}
