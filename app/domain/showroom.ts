/**
 * Visite au showroom d'Uccle (feuille de route du 11/12/2026, chantier 7).
 * L'architecte propose un jour et un moment depuis un devis ; Mikado Deco
 * confirme l'heure et sort les produits retenus avant son arrivée. Aucun
 * horaire n'est inventé ici : Mikado Deco confirme ou propose un autre jour.
 * Fonctions pures, sans base ni réseau.
 */

import { isKeyOf, isOneOf } from "./one-of";
import { z } from "zod";
import { rawText, type FormValue } from "./form-value";
import { decodeJson, listOf } from "./json-tree";

/**
 * Visites au showroom masquées le 11/12/2026, sur demande de Cyril : trop peu
 * de pièces exposées pour l'instant (tissus Kvadrat à commander). Le code reste
 * en place ; passer à `true` pour rouvrir le menu, le lien du devis et la page.
 */
export const SHOWROOM_ENABLED: boolean = false;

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

export const parseMoment = (v: FormValue): Moment => (v === "apres-midi" ? "apres-midi" : "matin");

/** Jour souhaité (AAAA-MM-JJ) à midi UTC : à partir de demain, dans les 90 jours. */
export function parseVisitDay(raw: FormValue, now = new Date()): Date | null {
  const s = (rawText(raw) ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  const today = new Date(now);
  today.setUTCHours(12, 0, 0, 0);
  const days = Math.round((d.getTime() - today.getTime()) / 86400000);
  return days >= 1 && days <= 90 ? d : null;
}

export function parsePeople(raw: FormValue) {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 10) : 2;
}

/** Heure confirmée : « 14:30 » (champ horaire) devient « 14 h 30 ». */
export function parseTime(raw: FormValue): string | null {
  const m = rawText(raw)?.trim().match(/^(\d{1,2})[:h ]?\s*(\d{2})?$/) ?? null;
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return null;
  return `${h} h ${String(min).padStart(2, "0")}`;
}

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

/** L'architecte annule sa visite tant qu'elle n'a pas eu lieu. */
export const canCancelVisit = (status: string) => status === "requested" || status === "confirmed";

/** Produit à sortir pour la visite, figé à la demande. */
export type VisitItem = {
  room: string;
  vendor: string;
  title: string;
  finish: string;
  sku: string;
  image: string;
  qty: number;
};

const itemText = z.string().catch("");
/** Produit gardé en JSON : un champ illisible prend sa valeur vide, la quantité 1. */
const visitItemSchema = z
  .object({
    room: itemText,
    vendor: itemText,
    title: itemText,
    finish: itemText,
    sku: itemText,
    image: itemText,
    qty: z.number().catch(1),
  })
  .catch({ room: "", vendor: "", title: "", finish: "", sku: "", image: "", qty: 1 });

export function readVisitItems(json: string): VisitItem[] {
  return (listOf(decodeJson(json)) ?? []).map((x) => visitItemSchema.parse(x));
}

/** Numéro lisible : « VIS-0007 ». */
export const visitNumber = (id: number) => `VIS-${String(id).padStart(4, "0")}`;

/** Jour en toutes lettres, heure de Bruxelles : « mardi 15 décembre 2026 ». */
export const longDay = (d: Date | string, lang: "fr" | "nl" | "en" = "fr") =>
  new Date(d).toLocaleDateString(lang === "fr" ? "fr-BE" : lang === "nl" ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
