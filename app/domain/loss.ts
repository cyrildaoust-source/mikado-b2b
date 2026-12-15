/**
 * Devis perdu et son motif (Cyril, 14/12/2026, d'après l'étude de marché
 * prescripteurs et son addendum) : compter la raison de chaque abandon avant
 * de décider d'un second circuit de facturation, du néerlandais ou d'une
 * nouvelle marque. L'architecte la choisit en archivant le devis ; « simple
 * rangement » n'en pose aucune.
 */

import { isOneOf } from "./one-of";
import { rawText } from "./form-value";
import type { FormValue } from "./form-value";

export const LOSS_REASONS = [
  { key: "price", label: "Le client a trouvé moins cher ailleurs" },
  { key: "client_bought", label: "Le client a acheté lui-même" },
  { key: "billing", label: "Facturer moi-même ne convenait pas" },
  { key: "delay", label: "Délai trop long" },
  { key: "brand", label: "Marque ou produit absent du catalogue" },
  { key: "project", label: "Projet abandonné ou reporté" },
  { key: "other", label: "Autre raison" },
] as const;

export type LossReason = (typeof LOSS_REASONS)[number]["key"];

/** Longueur maximale de la précision libre. */
export const LOSS_NOTE_MAX = 300;

const KEYS = LOSS_REASONS.map((r) => r.key);

export const isLossReason = (v: unknown): v is LossReason => isOneOf(KEYS, v);

export const lossLabel = (key: string | null | undefined) =>
  LOSS_REASONS.find((r) => r.key === key)?.label ?? "";

/**
 * Motif lu dans le formulaire d'archivage. Rien, ou une valeur inconnue :
 * simple rangement, sans motif. La précision n'est gardée qu'avec un motif.
 */
export type LossChoice = { reason: LossReason | null; note: string };

export function readLoss(form: { get(name: string): FormValue }): LossChoice {
  const raw = form.get("lossReason");
  const reason = isLossReason(raw) ? raw : null;
  const note = reason
    ? String(form.get("lossNote") ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, LOSS_NOTE_MAX)
    : "";
  return { reason, note };
}

/**
 * Motif de l'archivage (constat 23, 15/12/2026) : seul « perdu » compte dans
 * les devis perdus, avec sa raison ou « autre » ; tout autre motif range le
 * devis sans raison.
 */
export function archiveLoss(form: { get(name: string): FormValue }): {
  reason: LossReason | null;
  note: string;
} {
  if ((rawText(form.get("motive")) || "done") !== "lost") return { reason: null, note: "" };
  const loss = readLoss(form);
  return loss.reason ? loss : { reason: "other", note: "" };
}

/** Un devis accepté, contresigné ou commandé ne se déclare pas perdu. */
export const canDeclareLoss = (status: string) => status === "draft";

export type LossRow = { reason: string | null; at: Date | null };

/**
 * Compte des motifs, dans l'ordre de la liste, avec la part de chacun sur
 * les devis perdus. Les motifs à zéro restent, pour que la liste ne bouge pas.
 */
export function lossCounts(rows: LossRow[], since?: Date) {
  const kept = rows.filter(
    (r) => isLossReason(r.reason) && (!since || (r.at && r.at >= since)),
  );
  const total = kept.length;
  return {
    total,
    reasons: LOSS_REASONS.map((r) => {
      const count = kept.filter((k) => k.reason === r.key).length;
      return {
        key: r.key,
        label: r.label,
        count,
        share: total ? count / total : 0,
      };
    }),
  };
}
