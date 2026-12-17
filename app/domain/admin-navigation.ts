/** Seules les rubriques du menu sont mémorisées. Jamais un dossier, un filtre ou un nom. */
export const adminPaths = [
  "/app/utilisateurs", "/app/commandes", "/app/a-facturer", "/app/demandes", "/app/devis",
  "/app/statistiques", "/app/activite", "/app?vue=projets", "/app/parrainage",
  "/app/echantillons", "/app/marques", "/app/matieres",
];
export const shortcutLimit = 5;
export const defaultShortcuts = adminPaths.slice(0, shortcutLimit);

export function adminSection(path: string, search: string) {
  if (path === "/app") return new URLSearchParams(search).get("vue") === "projets" ? "/app?vue=projets" : null;
  if (/^\/app\/quotes(\/|$)/.test(path)) return "/app/devis";
  if (/^\/app\/(cabinet|pratique)(\/|$)/.test(path)) return "/app/utilisateurs";
  return adminPaths.find((p) => path === p || path.startsWith(p + "/")) ?? null;
}

export const shortcutKey = (id: number) => "mikado-raccourcis-" + id;
export const usageKey = (id: number) => "mikado-rubriques-" + id;

export function decodeSections(value: string) {
  return value.split(",").filter((p) => adminPaths.includes(p));
}

export function readShortcuts(cookie: string, id: number) {
  const name = shortcutKey(id) + "=";
  const raw = cookie.split(/;\s*/).find((s) => s.startsWith(name))?.slice(name.length);
  if (!raw) return defaultShortcuts;
  try {
    const paths = [...new Set(decodeSections(decodeURIComponent(raw)))];
    return paths.length && paths.length <= shortcutLimit ? paths : defaultShortcuts;
  } catch {
    return defaultShortcuts;
  }
}

export function ranking(opens: string[]) {
  const counts = new Map<string, number>();
  for (const p of opens) counts.set(p, (counts.get(p) ?? 0) + 1);
  return adminPaths.map((to) => ({ to, count: counts.get(to) ?? 0 }))
    .sort((a, b) => b.count - a.count);
}
