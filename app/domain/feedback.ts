import type { QuoteState } from "./quote";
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
    if (typeof v === "boolean" && v !== e.selected)
      out.push({ kind: "option", name: e.name, included: v });
  }
  return out;
}

/** Brouillon avec les choix du client posés dessus. */
export const withFeedbackChoices = (s: QuoteState, choices: Partial<Choices>) =>
  selectChoices(s, choices);
