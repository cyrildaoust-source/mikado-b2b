/**
 * Badge de statut, unique dans tout l'outil (relecture du 14/12/2026,
 * défauts 19 et 20). Une couleur par statut, partout la même, par les jetons
 * de la charte seulement :
 *
 *   Brouillon, Prêt, À préparer  gris
 *   Envoyé                       bleu clair (--info)
 *   Accepté                      bleu foncé (--mikado)
 *   Contresigné                  vert clair (--ok sur --ok-bg)
 *   Facturé                      ambre (--warn sur --warn-bg)
 *   Payé, Livré                  vert plein (--ok)
 *   En retard                    orange plein (--warn), partout
 *   Commandé                     contour bleu
 *   Archivé, Supprimé            contour gris
 *   Erreur, accès retiré         rouge : réservé au destructif
 *
 * Sur Badge shadcn. `statusOf()` lit le libellé de commercialStatus().
 */
import type { ReactNode } from "react";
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
  ready: "border-border bg-background text-muted-foreground",
  sent: "bg-(--info-bg) text-(--info)",
  accepted: "bg-(--mikado-soft) text-(--mikado)",
  signed: "bg-(--ok-bg) text-(--ok)",
  invoiced: "bg-(--warn-bg) text-(--warn)",
  paid: "bg-(--ok) text-(--surface)",
  late: "bg-(--warn) text-(--surface)",
  ordered: "border-(--mikado) bg-background text-(--mikado)",
  delivered: "bg-(--ok) text-(--surface)",
  archived: "border-border bg-background text-muted-foreground",
  check: "border-(--warn) bg-background text-(--warn)",
  danger: "bg-(--danger-soft) text-(--danger)",
  neutral: "bg-muted text-foreground",
};

/** Étapes d'un projet commandé (domain/orders.ts, PROJECT_STEP_LABEL). */
export const PROJECT_STEP_STATUS: Record<"todo" | "partial" | "ordered" | "arrived" | "delivered", StatusKey> = {
  todo: "check",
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
      {children}
    </Badge>
  );
}
