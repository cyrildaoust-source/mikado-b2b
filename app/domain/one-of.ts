/**
 * Vrai si `v` est l'une des valeurs de `list`. Le type de `v` se resserre sur
 * ces valeurs : plus besoin de `as` après un test d'appartenance.
 */
export const isOneOf = <T extends string | number>(list: readonly T[], v: unknown): v is T =>
  list.some((x) => x === v);

/** Vrai si `k` est une clé propre de `obj` (jamais une clé héritée comme `toString`). */
export const isKeyOf = <O extends object>(obj: O, k: string | null | undefined): k is keyof O & string =>
  k !== null && k !== undefined && Object.hasOwn(obj, k);

/** Clés propres de `obj`, typées sans `as` : chacune passe par `isKeyOf`. */
export const keysOf = <O extends object>(obj: O): (keyof O & string)[] =>
  Object.keys(obj).filter((k): k is keyof O & string => isKeyOf(obj, k));
