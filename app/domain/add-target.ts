import { rawText, type FormValue } from "./form-value";
import { fold } from "./search-fold";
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

export type QuoteChoice = { id: number; title: string; customer: string; number: string | null };

/** Une cible ouverte par son lien peut être plus ancienne que les devis récents. */
export function quoteChoices(quotes: QuoteChoice[], current: QuoteChoice | null, query = "") {
  const ordered = current
    ? [
        { id: current.id, title: current.title, customer: current.customer, number: current.number },
        ...quotes.filter((q) => q.id !== current.id),
      ]
    : quotes;
  const words = fold(query).split(" ").filter(Boolean);
  if (!words.length) return ordered;
  return ordered.filter((q) => {
    const text = fold([q.title, q.customer, q.number].join(" "));
    return words.every((word) => text.includes(word));
  });
}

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

/** Pièce proposée : celle choisie en dernier pour ce devis, sinon la dernière. */
export function targetRoomId(sections: { id: string }[], saved: string) {
  if (saved && sections.some((s) => s.id === saved)) return saved;
  return sections.at(-1)?.id ?? "";
}

export const NEW_ROOM = "nouvelle";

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
