import { isKeyOf, isOneOf } from "./one-of";

export const VISIT_STATUSES = ["requested", "confirmed", "declined", "done", "cancelled"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
/** Visites à venir : toutes affichées ; les passées passent par « Voir plus ». */
export const OPEN_VISIT_STATUSES: VisitStatus[] = ["requested", "confirmed"];

export const VISIT_LABELS: Record<VisitStatus, string> = {
  requested: "Demandée",
  confirmed: "Confirmée",
  declined: "Autre jour à prévoir",
  done: "Faite",
  cancelled: "Annulée",
};

export const MOMENTS = ["matin", "apres-midi"] as const;
export type Moment = (typeof MOMENTS)[number];
export const MOMENT_LABELS: Record<Moment, string> = { matin: "Matin", "apres-midi": "Après-midi" };

const NEXT: Record<VisitStatus, VisitStatus[]> = {
  requested: ["confirmed", "declined"],
  confirmed: ["done", "cancelled"],
  declined: [],
  done: [],
  cancelled: [],
};

export function canMoveVisit(from: string, to: string) {
  return isKeyOf(NEXT, from) && isOneOf(NEXT[from], to);
}

export const isVisitStatus = (s: unknown): s is VisitStatus =>
  isOneOf(VISIT_STATUSES, s);

export const canCancelVisit = (status: string) => status === "requested" || status === "confirmed";

export const visitNumber = (id: number) => `VIS-${String(id).padStart(4, "0")}`;

export const longDay = (d: Date | string, lang: "fr" | "nl" | "en" = "fr") =>
  new Date(d).toLocaleDateString(lang === "fr" ? "fr-BE" : lang === "nl" ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
