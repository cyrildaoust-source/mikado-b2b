import type { Vars } from "../i18n/core";
import { KeyedError } from "./keyed-error";

/**
 * Message d'une erreur attrapée dans le navigateur (relecture du tour 4,
 * 15/12/2026). Une panne du navigateur (réseau coupé, réponse illisible) a un
 * texte anglais : l'écran montre alors une clé fixe. Seule une `Error` simple,
 * levée par notre code avec la réponse du serveur, garde son texte. Le
 * résultat est une clé française et ses variables, à passer à t().
 */
export const NETWORK_MESSAGE = "Connexion interrompue. Vérifiez votre réseau, puis réessayez.";

export type Shown = { text: string; vars?: Vars };

export function shownError(e: unknown, fallback: string): Shown {
  if (e instanceof TypeError) return { text: NETWORK_MESSAGE };
  if (e instanceof KeyedError) return { text: e.key, vars: e.vars };
  if (e instanceof Error && e.name === "Error" && e.message) return { text: e.message };
  return { text: fallback };
}
