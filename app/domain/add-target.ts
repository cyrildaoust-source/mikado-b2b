import { rawText, type FormValue } from "./form-value";
/**
 * « Ajouter au devis » de la fiche (audit architecte, constat 10, 15/12/2026) :
 * un seul panneau, devis, pièce, comme produit, alternative ou option. Ces
 * fonctions traduisent les choix en emplacement et fixent la pièce proposée
 * d'office, la même que celle de la barre du catalogue.
 */

/** Devis cible dans l'adresse (?devis=…), plus dans un cookie. */
export const QUOTE_PARAM = "devis";
/** « Ne plus ajouter à ce devis » : la barre reste sans devis. */
export const NO_QUOTE = "aucun";

/** Les liens du catalogue et des fiches gardent aussi le choix « sans devis ». */
export function catalogueLinks(target: string | null) {
  return (path: string) => {
    if (!target) return path;
    const [url, search] = path.split("?");
    const params = new URLSearchParams(search);
    params.set(QUOTE_PARAM, target);
    return `${url}?${params}`;
  };
}

/** Seule une pièce choisie et toujours présente peut être proposée par défaut. */
export function targetRoomId(sections: { id: string }[], saved: string) {
  if (saved && sections.some((s) => s.id === saved)) return saved;
  return "";
}

export const NEW_ROOM = "nouvelle";
/** Identité réservée dans chaque devis. Une pièce nommée « À répartir » reste distincte. */
export const UNASSIGNED_ROOM = "unassigned";

/**
 * Emplacement (format de parsePlacement) lu dans le formulaire : `placement`
 * tel quel s'il est donné (bouton + du catalogue), sinon les choix du panneau.
 */
export function placementFromForm(form: { get(name: string): FormValue }): string {
  const given = rawText(form.get("placement"));
  if (given) return given;
  const as = String(form.get("as") ?? "produit");
  const group = String(form.get("group") ?? "");
  if ((as === "alternative" || as === "option") && group) return `${as}:${group}`;
  const room = String(form.get("room") ?? "");
  if (room === NEW_ROOM) {
    const title = String(form.get("roomTitle") ?? "").replace(/\s+/g, " ").trim();
    return title ? `newSection:${title.slice(0, 120)}` : "end";
  }
  return room ? `section:${room}` : "end";
}
