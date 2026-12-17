/**
 * Feuille de style par zone (constat 19, 15/12/2026) : la page du client et
 * les pages d'entrée chargent ensemble.css sans les feuilles des écrans de
 * l'outil qu'elles n'affichent pas. Les éditeurs ont une feuille allégée.
 */
export type StyleZone = "outil" | "dessin" | "client" | "entree";

const ENTREE = new Set([
  "routes/_index",
  "routes/connexion",
  "routes/inscription",
  "routes/parrainage.$code",
  "routes/invitation.$token",
  "routes/mot-de-passe-oublie",
  "routes/nouveau-mot-de-passe.$token",
  "routes/conditions",
  "routes/mentions-legales",
  "routes/suivi",
]);

export function editorFor(route: string | undefined) {
  if (route === "routes/app.carnets.$id") return "carnet";
  if (route === "routes/app.quotes.$id_.moodboard") return "planche";
  return null;
}

/** Zone de la page, d'après les routes affichées (la plus profonde décide). */
export function styleZone(routeIds: string[]): StyleZone {
  const id = routeIds[routeIds.length - 1] ?? "";
  if (editorFor(id)) return "dessin";
  if (id === "routes/essai-client" || id.startsWith("routes/d.")) return "client";
  return ENTREE.has(id) ? "entree" : "outil";
}
