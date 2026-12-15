const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

export function renameKeys(map: Record<string, string>) {
  const walk = (raw: unknown): unknown => {
    if (Array.isArray(raw)) return raw.map(walk);
    if (!isRecord(raw)) return raw;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      const name = map[key] ?? key;
      if (name !== key && name in raw) continue;
      out[name] = walk(value);
    }
    return out;
  };
  return walk;
}
