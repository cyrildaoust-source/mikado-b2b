// Usage des modèles 3D : ouvertures de pCon et demandes de fichiers (Cyril, 14/12/2026).

export type Models3dUsage = {
  /** Ouvertures de pCon par des architectes. */
  pconOpens: number;
  /** Architectes différentes qui ont ouvert pCon. */
  pconArchitects: number;
  /** Ouvertures par marque, de la plus ouverte à la moins ouverte. */
  pconByVendor: { vendor: string; opens: number }[];
  /** Demandes de fichiers 3D envoyées à Mikado Deco. */
  requests: number;
};

/** Compte les lignes du journal d'audit des seules architectes (`user:<id>`). */
export function summarizeModels3dUsage(
  rows: { kind: string; actor: string | null; detail: string }[],
  architects: Set<string>,
): Models3dUsage {
  const byVendor = new Map<string, number>();
  const who = new Set<string>();
  let pconOpens = 0;
  let requests = 0;
  for (const r of rows) {
    if (!r.actor || !architects.has(r.actor)) continue;
    if (r.kind === "models3d.request") {
      requests++;
      continue;
    }
    pconOpens++;
    who.add(r.actor);
    let vendor = "";
    try {
      // SAFETY: hors demandes, les événements lus ici sont models3d.pcon, écrits avec detail.vendor (models3d-usage.server.ts).
      vendor = String((JSON.parse(r.detail) as { vendor?: unknown }).vendor ?? "");
    } catch {
      vendor = "";
    }
    if (vendor) byVendor.set(vendor, (byVendor.get(vendor) ?? 0) + 1);
  }
  return {
    pconOpens,
    pconArchitects: who.size,
    pconByVendor: [...byVendor]
      .map(([vendor, opens]) => ({ vendor, opens }))
      .sort((a, b) => b.opens - a.opens || a.vendor.localeCompare(b.vendor)),
    requests,
  };
}
