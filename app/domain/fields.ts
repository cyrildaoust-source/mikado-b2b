/**
 * Lecture d'un champ sur une valeur de type inconnu (erreur levée, JSON
 * relu) sans `as` : le résultat reste `unknown` jusqu'à sa vérification.
 */
export function fieldOf(v: unknown, key: string): unknown {
  return v && typeof v === "object" ? Reflect.get(v, key) : undefined;
}

/**
 * Champ texte d'une valeur de type inconnu (erreur Prisma, Node ou fetch,
 * réponse d'action) : "" s'il manque ou n'est pas un texte.
 */
export function errorText(e: unknown, key: string): string {
  const v = fieldOf(e, key);
  return typeof v === "string" ? v : "";
}
