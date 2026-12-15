import type { Vars } from "../i18n/core";
import { KeyedError } from "./keyed-error";

/**
 * Message d'une erreur attrapée dans le navigateur (relecture du tour 4,
 * 15/12/2026). Une panne du navigateur (réseau coupé, réponse illisible) a un
 * texte anglais : l'écran montre alors une clé fixe. Un refus du serveur se
 * relance en `KeyedError(data.error, data.vars)` (relecture du tour 6) ; une
 * `Error` simple ne porte qu'une clé écrite dans notre code. Le résultat est
 * une clé française et ses variables, à passer à t().
 */
export const NETWORK_MESSAGE = "Connexion interrompue. Vérifiez votre réseau, puis réessayez.";

export type Shown = { text: string; vars?: Vars };

export function shownError(cause: unknown, fallback: string): Shown {
  if (cause instanceof TypeError) return { text: NETWORK_MESSAGE };
  if (cause instanceof KeyedError) return { text: cause.key, vars: cause.vars };
  if (cause instanceof Error && cause.name === "Error" && cause.message) return { text: cause.message };
  return { text: fallback };
}
