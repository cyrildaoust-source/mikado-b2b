import type { Vars } from "../i18n/core";

/** Message promis après un envoi : montré quand le serveur a répondu. */
export type Pending = { done: string; undo?: () => void };
export type Outcome = { error: string; vars?: Vars } | Pending | null;

/**
 * Message à montrer quand un envoi en arrière-plan revient (relecture du
 * 15/12/2026) : rien tant que le serveur n'a pas répondu, l'erreur s'il
 * refuse, sinon le message promis avec son « Annuler ».
 */
export function settledOutcome(
  state: "idle" | "loading" | "submitting",
  data: { error?: string; vars?: Vars } | undefined,
  pending: Pending | null,
): Outcome {
  if (!pending || state !== "idle" || !data) return null;
  if (data.error) return { error: data.error, vars: data.vars };
  return pending;
}
