/**
 * Badge de statut, unique dans tout l'outil. Un seul style pour tous : fond
 * léger et texte de la même teinte, par les jetons de la charte (relecture 2,
 * défaut 6). Les états normaux et les alertes ne partagent aucune couleur :
 *
 *   Brouillon, Prêt, Archivé     gris
 *   Envoyé, Commandé             bleu clair (--info)
 *   Accepté                      bleu Mikado (--mikado)
 *   Contresigné, Payé, Livré     vert (--ok) ; Payé et Livré avec une coche
 *   Facturé                      violet (--billed)
 *   En retard, À vérifier        orange (--warn) avec une icône d'alerte
 *   Erreur, accès retiré         rouge : réservé au destructif
 *
 * Sur Badge shadcn. `statusOf()` lit le libellé de commercialStatus().
 * tests/systeme.test.ts refuse un fond plein et l'orange hors alerte.
 */
import type { ReactNode } from "react";
import { CheckIcon, TriangleAlertIcon } from "lucide-react";
import { Badge } from "./ui/badge";
import { cn } from "~/lib/utils";

export type StatusKey =
  | "draft"
  | "ready"
  | "sent"
  | "accepted"
  | "signed"
  | "invoiced"
  | "paid"
  | "late"
  | "ordered"
  | "delivered"
  | "archived"
  | "check"
  | "danger"
  | "neutral";

export const STATUS_CLASS: Record<StatusKey, string> = {
  draft: "bg-muted text-muted-foreground",
  ready: "bg-muted text-foreground",
  sent: "bg-(--info-bg) text-(--info)",
  accepted: "bg-(--mikado-soft) text-(--mikado)",
  signed: "bg-(--ok-bg) text-(--ok)",
  invoiced: "bg-(--billed-bg) text-(--billed)",
  paid: "bg-(--ok-bg) text-(--ok)",
  late: "bg-(--warn-bg) text-(--warn)",
  ordered: "bg-(--info-bg) text-(--info)",
  delivered: "bg-(--ok-bg) text-(--ok)",
  archived: "bg-muted text-muted-foreground",
  check: "bg-(--warn-bg) text-(--warn)",
  danger: "bg-(--danger-soft) text-(--danger)",
  neutral: "bg-muted text-foreground",
};

/** Alertes : seules à porter l'orange, toujours avec leur icône. */
export const ALERT_STATUS: ReadonlySet<StatusKey> = new Set(["late", "check"]);
/** États finis : une coche avant le libellé. */
const DONE_STATUS: ReadonlySet<StatusKey> = new Set(["paid", "delivered"]);

/** Étapes d'un projet commandé (domain/orders.ts, PROJECT_STEP_LABEL). */
export const PROJECT_STEP_STATUS: Record<"todo" | "partial" | "ordered" | "arrived" | "delivered", StatusKey> = {
  // À commander : l'étape normale d'un projet contresigné, pas une alerte.
  todo: "neutral",
  partial: "ordered",
  ordered: "ordered",
  arrived: "signed",
  delivered: "delivered",
};

/** Clé de couleur d'un libellé de statut (commercialStatus, À facturer, commandes). */
export function statusOf(label: string): StatusKey {
  const l = label.toLowerCase();
  if (/retard/.test(l)) return "late";
  if (/^supprim|^archiv/.test(l)) return "archived";
  if (/^à vérifier|^a verifier/.test(l)) return "check";
  if (/^brouillon|^pdf à préparer|^modifications/.test(l)) return "draft";
  if (/^prêt/.test(l)) return "ready";
  if (/^envoy/.test(l)) return "sent";
  if (/^accept/.test(l)) return "accepted";
  if (/^contresign/.test(l)) return "signed";
  if (/^factur/.test(l)) return "invoiced";
  if (/^pay/.test(l)) return "paid";
  if (/^livr|^arriv/.test(l)) return "delivered";
  if (/^command|^en commande/.test(l)) return "ordered";
  return "neutral";
}

export function StatusBadge({
  status,
  children,
  className,
  title,
}: {
  /** Clé de couleur ; sans elle, lue dans le libellé (texte). */
  status?: StatusKey;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  const key = status ?? (typeof children === "string" ? statusOf(children) : "neutral");
  return (
    <Badge
      variant="outline"
      data-status={key}
      title={title}
      className={cn("status-badge border-transparent", STATUS_CLASS[key], className)}
    >
      {ALERT_STATUS.has(key) && <TriangleAlertIcon aria-hidden="true" />}
      {DONE_STATUS.has(key) && <CheckIcon aria-hidden="true" />}
      {children}
    </Badge>
  );
}
