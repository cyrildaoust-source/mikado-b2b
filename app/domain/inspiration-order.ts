type Reference = { id: string; vendor: string; category: string; ambiances?: number };

// Mélange reproductible, indépendant de l'ordre de Shopify et du nombre de colonnes.
function rank(id: string) {
  let n = 0;

  for (const c of id) n = Math.imul(n ^ c.charCodeAt(0), 0x45d9f3b);

  return n >>> 0;
}

export function inspirationOrder(products: Reference[]) {
  const brands = new Map<string, Map<string, string[]>>();
  const counts = new Map<string, number>();

  for (const p of products) {
    if (p.ambiances === 0) continue;
    const groups = brands.get(p.vendor) ?? new Map<string, string[]>();
    const group = groups.get(p.category) ?? [];
    group.push(p.id);
    groups.set(p.category, group);
    brands.set(p.vendor, groups);
    counts.set(p.id, p.ambiances ?? 1);
  }

  for (const groups of brands.values())
    for (const group of groups.values()) group.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

  const ordered: string[] = [];
  const last = new Map<string, number>();
  const vendors = [...brands.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

  // Chaque marque a un tour. Privilégier la famille absente depuis le plus longtemps.
  while (brands.size) {
    for (const vendor of vendors) {
      const groups = brands.get(vendor);

      if (!groups) continue;
      let chosen = "";
      let oldest = Infinity;

      for (const category of groups.keys()) {
        const previous = last.get(category) ?? -1;

        if (previous < oldest || (previous === oldest && rank(category) < rank(chosen))) {
          chosen = category;
          oldest = previous;
        }
      }

      const group = groups.get(chosen)!;
      last.set(chosen, ordered.length);
      ordered.push(group.pop()!);

      if (!group.length) groups.delete(chosen);

      if (!groups.size) brands.delete(vendor);
    }
  }

  // Espacer les vues d'une même référence, sans perdre les suivantes.
  const slots: { id: string; index: number }[] = [];
  let round = ordered;

  for (let index = 0; round.length; index++) {
    for (const id of round) slots.push({ id, index });
    round = round.filter((id) => counts.get(id)! > index + 1);
  }

  return slots;
}
