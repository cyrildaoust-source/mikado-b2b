export function withFullName<T extends Record<string, unknown>>(
  raw: T,
): T & { name: string } {
  if (!("firstName" in raw) && !("lastName" in raw))
    return raw as T & { name: string };
  const first = String(raw.firstName ?? "").trim();
  const last = String(raw.lastName ?? "").trim();
  return { ...raw, name: first && last ? `${first} ${last}` : "" };
}

export function splitName(full: string | null | undefined) {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: parts[0] ?? "", last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}
