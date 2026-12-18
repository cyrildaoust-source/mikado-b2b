export type Finish = {
  id: string;
  image?: string;
  options: { name: string; value: string }[];
};

export type FinishAxis = { name: string; values: string[] };

/** Pour chaque valeur, conserver les autres choix compatibles. En cas d'égalité,
 * privilégier la variante courante, puis l'ordre du catalogue. */
export function finishChoices(axis: FinishAxis, variants: Finish[], selected: Finish) {
  const other = selected.options.filter((o) => o.name !== axis.name);
  const choices = new Map<string, { variant: Finish; changes: string[] }>();
  for (const variant of variants) {
    const value = variant.options.find((o) => o.name === axis.name)?.value;
    if (!value) continue;
    const changes = other.flatMap((previous) => {
      const next = variant.options.find((o) => o.name === previous.name);
      return next && next.value !== previous.value ? [next.value] : [];
    });
    const best = choices.get(value);
    if (!best || changes.length < best.changes.length || variant.id === selected.id) {
      choices.set(value, { variant, changes });
    }
  }
  return choices;
}
