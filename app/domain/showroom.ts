/**
 * Visite au showroom d'Uccle (feuille de route du 11/12/2026, chantier 7).
 * L'architecte propose un jour et un moment depuis un devis ; Mikado Deco
 * confirme l'heure et sort les produits retenus avant son arrivée. Aucun
 * horaire n'est inventé ici : Mikado Deco confirme ou propose un autre jour.
 * Fonctions pures, sans base ni réseau.
 */

import type { Moment } from "./visit-status";
import { z } from "zod";
import { rawText, type FormValue } from "./form-value";
import { decodeJson, listOf } from "./json-tree";

export { SHOWROOM_ENABLED } from "./showroom-enabled";

export * from "./visit-status";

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
