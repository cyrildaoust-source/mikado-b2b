import type { FormValue } from "./form-value";
import type { JsonInput } from "./json-tree";
/**
 * Constat 23 : l'accord ferme se confirme par un lien envoyé à l'adresse du
 * client inscrite sur la révision (choix de Cyril, 06/12/2026). Règles pures,
 * testées sans base.
 */

/** Durée de validité du lien de confirmation. */
// 72 h (audit architecte du 12/12/2026) : un client qui demande le lien un
// vendredi soir peut encore le suivre le lundi.
export const CONFIRM_HOURS = 72;
/** Envois au plus par lien de proposition sur la fenêtre ci-dessous. */
export const MAX_REQUESTS = 5;
export const REQUEST_WINDOW_MINUTES = 60;

/** Le lien expire au plus tôt de CONFIRM_HOURS ou de la fin de validité de la proposition. */
export function confirmExpiry(now: Date, shareExpiresAt: Date) {
  const limit = new Date(now.getTime() + CONFIRM_HOURS * 3600_000);
  return limit < shareExpiresAt ? limit : shareExpiresAt;
}

/** Adresse montrée sur la page publique : assez pour la reconnaître, pas pour la lire. */
export function maskEmail(email: string) {
  const [local, domain] = email.trim().split("@");
  if (!local || !domain) return "";
  const keep = local.length <= 2 ? 1 : 2;
  return `${local.slice(0, keep)}•••@${domain}`;
}

/** Secret du lien : 32 octets en base64url, comme les liens de proposition. */
export const CONFIRM_SECRET = /^[A-Za-z0-9_-]{43}$/;

/**
 * Code à 6 chiffres (Cyril, 14/12/2026) : il part par e-mail et se tape sur la
 * page, sans changer d'onglet. Valable CODE_MINUTES, CODE_ATTEMPTS essais
 * manqués au plus ; ensuite le client en demande un autre.
 */
export const CODE_MINUTES = 30;
export const CODE_ATTEMPTS = 5;
export const CODE_PATTERN = /^\d{6}$/;
/** Le code se tape avec ou sans espaces : on ne garde que les chiffres. */
/** Le code tel que tapé, sans espaces, points ni tirets ; le reste est gardé et refusé. */
export const cleanCode = (raw: FormValue | JsonInput) => String(raw ?? "").replace(/[\s.-]/g, "").slice(0, 12);
export function codeExpiry(now: Date, shareExpiresAt: Date) {
  const limit = new Date(now.getTime() + CODE_MINUTES * 60_000);
  return limit < shareExpiresAt ? limit : shareExpiresAt;
}
