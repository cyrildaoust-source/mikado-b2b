import { z } from "zod";
import {
  clientView,
  optionsOf,
  repriceExtras,
  type QuoteState,
} from "./quote";

export type Choices = {
  groups: Record<string, string>;
  options: Record<string, boolean>;
};

/** Choix envoyés par le navigateur : identifiants bornés, champs absents vides. */
export const choicesSchema = z.object({
  groups: z.record(z.string().max(100), z.string().max(100)).default({}),
  options: z.record(z.string().max(100), z.boolean()).default({}),
}) satisfies z.ZodType<Choices, unknown>;

/** Choix enregistrés en base, relus sans les bornes de saisie. */
const storedChoicesSchema = z.object({
  groups: z.record(z.string(), z.string()).default({}),
  options: z.record(z.string(), z.boolean()).default({}),
}) satisfies z.ZodType<Choices, unknown>;

/** Relit la colonne `choices` d'une décision ou d'un retour client. */
export const readChoices = (raw: string): Choices =>
  storedChoicesSchema.parse(JSON.parse(raw));

/** Options que le client peut cocher : celles rattachées à un produit. */
export const choosableOptions = (s: QuoteState) =>
  s.extras.filter(
    (e) => !e.deliveryFee && s.groups.some((g) => g.id === e.parent),
  );

export function initialChoices(s: QuoteState): Choices {
  return {
    groups: Object.fromEntries(s.groups.map((g) => [g.id, g.selected])),
    options: Object.fromEntries(
      choosableOptions(s).map((e) => [e.id, e.selected]),
    ),
  };
}

export function applyChoices(raw: QuoteState, choices: Partial<Choices>): QuoteState {
  return selectChoices(clientView(raw), choices);
}

export function selectChoices(s: QuoteState, choices: Partial<Choices>): QuoteState {
  const allowed = new Set(choosableOptions(s).map((e) => e.id));
  return repriceExtras({
    ...s,
    groups: s.groups.map((g) => {
      const pick = choices.groups?.[g.id];
      return pick && g.items.some((i) => i.id === pick)
        ? { ...g, selected: pick }
        : g;
    }),
    extras: s.extras.map((e) =>
      allowed.has(e.id) && choices.options?.[e.id] !== undefined
        ? { ...e, selected: choices.options[e.id] }
        : e,
    ),
  });
}

export function productBlock(s: QuoteState, groupId: string) {
  const g = s.groups.find((x) => x.id === groupId)!;
  return { group: g, options: optionsOf(s, groupId).filter((e) => !e.deliveryFee) };
}

export function hasChoices(s: QuoteState) {
  return s.groups.some((g) => g.items.length > 1) || choosableOptions(s).length > 0;
}

export function choiceChanges(s: QuoteState, choices: Partial<Choices>): string[] {
  const init = initialChoices(s);
  const out: string[] = [];
  for (const g of s.groups) {
    const pick = choices.groups?.[g.id];
    if (!pick || pick === init.groups[g.id]) continue;
    const to = g.items.find((i) => i.id === pick);
    const from = g.items.find((i) => i.id === init.groups[g.id]);
    if (to) out.push(from ? `Préfère ${to.name} à ${from.name}` : `Préfère ${to.name}`);
  }
  for (const e of choosableOptions(s)) {
    const v = choices.options?.[e.id];
    if (v !== undefined && v !== init.options[e.id])
      out.push(v ? `Ajoute l'option ${e.name}` : `Retire l'option ${e.name}`);
  }
  return out;
}
