// Les groupes et conflits sont ceux de tailwind-merge, calculés par Vite
// pour les classes présentes dans les composants, variantes comprises.
export type Conflicts = (string | [string, string])[];

export function mergeClasses(groups: Conflicts) {
  const replaces = new Map<string, string[]>();

  for (const group of groups) {
    const names = (Array.isArray(group) ? group[0] : group).split(" ");
    const list = Array.isArray(group) ? names.concat(group[1].split(" ")) : names;

    for (const name of names) replaces.set(name, list);
  }

  const cache = new Map<string, string>();

  return (value: string) => {
    const cached = cache.get(value);

    if (cached !== undefined) return cached;
    const names = value.trim().split(/\s+/);
    const removed = new Set<string>();
    const keep: string[] = [];

    for (let i = names.length - 1; i >= 0; i--) {
      const name = names[i];

      if (removed.has(name)) continue;
      keep.push(name);
      const conflicts = replaces.get(name);

      if (conflicts) for (const other of conflicts) removed.add(other);
    }

    const result = keep.reverse().join(" ");

    if (cache.size >= 500) cache.clear();
    cache.set(value, result);

    return result;
  };
}
