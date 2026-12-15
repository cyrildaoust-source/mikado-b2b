import { translate, type Vars } from "../i18n/core";

/**
 * Refus dont le texte a des variables (relecture du tour 5, 15/12/2026) : la
 * clé française et ses variables voyagent jusqu'à l'écran, qui les passe à
 * t(key, vars). Le message reste le texte français, pour les journaux.
 */
export class KeyedError extends Error {
  constructor(
    readonly key: string,
    readonly vars?: Vars,
  ) {
    super(translate("fr", key, vars));
  }
}
