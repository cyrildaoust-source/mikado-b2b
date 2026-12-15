import type { FormValue } from "./form-value";
import { repriceExtras, type QuoteState } from "./quote";
import { choosableOptions, selectChoices, type Choices } from "./proposal";

/** Un changement que la reprise des choix du client ferait au brouillon. */
export type FeedbackChange =
  | { kind: "alternative"; from: string; to: string }
  | { kind: "option"; name: string; included: boolean };

/**
 * Constat 32 : ce que « Reprendre ses choix » change dans le brouillon actuel,
 * et non dans la version que le client a vue. Une retouche faite depuis, qui
 * va déjà dans le sens du client, ne compte pas.
 */
export function feedbackChanges(s: QuoteState, choices: Partial<Choices>): FeedbackChange[] {
  const out: FeedbackChange[] = [];
  for (const g of s.groups) {
    const pick = choices.groups?.[g.id];
    if (!pick || pick === g.selected) continue;
    const to = g.items.find((i) => i.id === pick);
    const from = g.items.find((i) => i.id === g.selected);
    if (to && from) out.push({ kind: "alternative", from: from.name, to: to.name });
  }
  for (const e of choosableOptions(s)) {
    const v = choices.options?.[e.id];
    if (v !== undefined && v !== e.selected)
      out.push({ kind: "option", name: e.name, included: v });
  }
  return out;
}

/** Brouillon avec les choix du client posés dessus. */
export const withFeedbackChoices = (s: QuoteState, choices: Partial<Choices>) =>
  selectChoices(s, choices);

/**
 * « Annuler » la reprise des choix : chaque alternative ou option que la
 * reprise a changée revient à son état d'avant, sauf si l'architecte l'a
 * retouchée depuis. Le reste du brouillon actuel est gardé.
 */
export function undoFeedbackChoices(current: QuoteState, before: QuoteState, applied: QuoteState): QuoteState {
  const was = new Map(before.groups.map((g) => [g.id, g.selected]));
  const set = new Map(applied.groups.map((g) => [g.id, g.selected]));
  const wasOn = new Map(before.extras.map((e) => [e.id, e.selected]));
  const setOn = new Map(applied.extras.map((e) => [e.id, e.selected]));
  return repriceExtras({
    ...current,
    groups: current.groups.map((g) =>
      was.has(g.id) && was.get(g.id) !== set.get(g.id) && g.selected === set.get(g.id)
        ? { ...g, selected: was.get(g.id)! }
        : g,
    ),
    extras: current.extras.map((e) =>
      wasOn.has(e.id) && wasOn.get(e.id) !== setOn.get(e.id) && e.selected === setOn.get(e.id)
        ? { ...e, selected: wasOn.get(e.id)! }
        : e,
    ),
  });
}

/** Retour du client à marquer « repris » (ou à démarquer après « Annuler »). */
export type FeedbackMark = { feedback: number; applied: boolean };

/**
 * Le marqueur part avec l'enregistrement du brouillon qui contient les choix
 * (relecture du 15/12/2026) : marqué avant, un onglet fermé ou un
 * enregistrement refusé laissait un retour « repris » sans ses choix.
 */
export function feedbackMarkFields(mark: FeedbackMark | null): Record<string, string> {
  return mark ? { feedback: String(mark.feedback), applied: mark.applied ? "1" : "0" } : {};
}

export function readFeedbackMark(form: { get(name: string): FormValue }): FeedbackMark | null {
  const id = Number(form.get("feedback"));
  return Number.isInteger(id) && id > 0 ? { feedback: id, applied: form.get("applied") === "1" } : null;
}

/** Marqueur encore à envoyer après la réponse d'un enregistrement. */
export function pendingFeedbackMark(
  pending: FeedbackMark | null,
  sent: FeedbackMark | null,
  saved: boolean,
): FeedbackMark | null {
  return saved && pending === sent ? null : pending;
}
