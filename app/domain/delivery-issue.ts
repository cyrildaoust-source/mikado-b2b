/**
 * Problème à la livraison (Cyril, 14/12/2026, d'après l'étude de marché
 * prescripteurs : « qui gère la casse ? ») : l'architecte, vendeur auprès de
 * son client, signale une pièce abîmée, manquante ou erronée depuis le devis.
 * Mikado Deco le suit et répond ; l'architecte voit où il en est.
 */

export const ISSUE_KINDS = [
  { key: "broken", label: "Pièce abîmée ou cassée" },
  { key: "missing", label: "Pièce manquante" },
  { key: "wrong", label: "Mauvaise pièce ou mauvaise finition" },
  { key: "other", label: "Autre problème" },
] as const;

export type IssueKind = (typeof ISSUE_KINDS)[number]["key"];

export const ISSUE_STATUSES = [
  { key: "open", label: "Signalé" },
  { key: "progress", label: "Pris en charge par Mikado Pro" },
  { key: "resolved", label: "Réglé" },
] as const;

export type IssueStatus = (typeof ISSUE_STATUSES)[number]["key"];

export const ISSUE_TEXT_MAX = 2000;
export const ISSUE_PRODUCT_MAX = 250;
export const ISSUE_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
/** Au-delà, un devis n'enregistre plus de signalement : Mikado Deco est déjà prévenu. */
export const ISSUE_LIMIT = 30;

export const issueKindLabel = (k: string) =>
  ISSUE_KINDS.find((x) => x.key === k)?.label ?? "Autre problème";
export const issueStatusLabel = (k: string) =>
  ISSUE_STATUSES.find((x) => x.key === k)?.label ?? "Signalé";

const clean = (v: unknown, max: number) =>
  String(v ?? "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, max);

/** Signalement lu dans le formulaire ; une erreur lisible sinon. */
export function readIssue(form: { get(name: string): unknown }):
  | { kind: IssueKind; product: string; description: string }
  | { error: string } {
  const kind = String(form.get("kind") ?? "");
  if (!ISSUE_KINDS.some((k) => k.key === kind))
    return { error: "Choisissez le type de problème." };
  const description = clean(form.get("description"), ISSUE_TEXT_MAX);
  if (description.length < 5)
    return { error: "Décrivez le problème en quelques mots." };
  return {
    kind: kind as IssueKind,
    product: clean(form.get("product"), ISSUE_PRODUCT_MAX).replace(/\s+/g, " "),
    description,
  };
}

/** Suivi posé par Mikado Deco : statut et réponse à l'architecte. */
export function readIssueUpdate(form: { get(name: string): unknown }):
  | { status: IssueStatus; response: string }
  | { error: string } {
  const status = String(form.get("status") ?? "");
  if (!ISSUE_STATUSES.some((s) => s.key === status))
    return { error: "Statut inconnu." };
  return {
    status: status as IssueStatus,
    response: clean(form.get("response"), ISSUE_TEXT_MAX),
  };
}

