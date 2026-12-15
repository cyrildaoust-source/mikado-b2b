export function withFullName<T extends Record<string, unknown>>(
  raw: T,
): T & { name: string } {
  if (!("firstName" in raw) && !("lastName" in raw))
    // SAFETY: sans champs prénom ni nom, le formulaire envoie name lui-même, que l'appelant valide ensuite.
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

/** Noms distincts et non vides, dans l'ordre : un particulier (société = contact) n'apparaît qu'une fois. */
export function distinctNames(values: (string | null | undefined)[]): string[] {
  const names = new Set<string>();
  for (const value of values) {
    const name = (value ?? "").trim();
    if (name) names.add(name);
  }
  return [...names];
}
