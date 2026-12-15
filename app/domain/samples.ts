/**
 * Échantillons suivis (feuille de route du 11/12/2026, chantier 6). La
 * sélection devient une demande enregistrée : l'architecte voit où elle en
 * est, Mikado Deco la prépare, la met à disposition au magasin ou l'envoie,
 * puis note le retour. Fonctions pures, sans base ni réseau.
 */
import { lineText, rawText, type FormValue } from "./form-value";
import { decodeJson, jsonOf, listOf, objectOf, type Json, type JsonInput } from "./json-tree";

import { isOneOf } from "./one-of";

export const SAMPLE_STATUSES = ["requested", "ready", "sent", "returned", "cancelled"] as const;
export type SampleStatus = (typeof SAMPLE_STATUSES)[number];
/** Demandes en cours : toutes affichées ; les terminées passent par « Voir plus ». */
export const OPEN_SAMPLE_STATUSES: SampleStatus[] = ["requested", "ready", "sent"];

export const SAMPLE_DELIVERIES = ["magasin", "envoi"] as const;
export type SampleDelivery = (typeof SAMPLE_DELIVERIES)[number];

export const STATUS_LABELS: Record<SampleStatus, string> = {
  requested: "Demandée",
  ready: "Prête au magasin",
  sent: "Envoyée",
  returned: "Rendue",
  cancelled: "Annulée",
};

export const DELIVERY_LABELS: Record<SampleDelivery, string> = {
  magasin: "Je passe au magasin d'Uccle",
  envoi: "À m'envoyer",
};

/** Finitions au plus par demande : la taille de la sélection. */
export const SAMPLE_ITEMS_MAX = 30;
/** Demandes au plus par compte et par jour. */
export const SAMPLE_REQUESTS_PER_DAY = 10;
/** Jours après la remise au-delà desquels un échantillon est « à rendre ». */
export const SAMPLE_RETURN_DAYS = 30;

/** Ce que Mikado Deco peut faire d'une demande dans chaque état. */
const NEXT: Record<SampleStatus, SampleStatus[]> = {
  requested: ["ready", "sent", "cancelled"],
  ready: ["returned", "sent", "cancelled"],
  sent: ["returned"],
  returned: [],
  cancelled: [],
};

export function nextStatuses(status: string): SampleStatus[] {
  return isStatus(status) ? NEXT[status] : [];
}

export function canMove(from: string, to: string) {
  return isOneOf(nextStatuses(from), to);
}

export function isStatus(s: FormValue): s is SampleStatus {
  return isOneOf(SAMPLE_STATUSES, s);
}

/** L'architecte peut retirer sa demande tant qu'elle n'est pas préparée. */
export const canCancelOwn = (status: string) => status === "requested";

/** Libellé d'action pour Mikado Deco. */
export const ACTION_LABELS: Record<SampleStatus, string> = {
  requested: "",
  ready: "Prête au magasin",
  sent: "Envoyée",
  returned: "Rendue",
  cancelled: "Annuler la demande",
};

export type SampleItemInput = {
  variantId: string;
  productId: string;
  vendor: string;
  title: string;
  finish: string;
  sku: string;
  image: string;
};

const text = lineText;

/** Photo gardée seulement si elle vient de Shopify (comme partout dans l'outil). */
const safeImage = (v: Json | undefined) => {
  const s = text(v, 600);
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname === "cdn.shopify.com" ? s : "";
  } catch {
    return "";
  }
};

/**
 * Finitions envoyées par la page Sélection (JSON), relues champ par champ.
 * Les doublons de variante sont retirés ; au plus SAMPLE_ITEMS_MAX.
 */
/** Finitions reçues en texte JSON (formulaire) ou déjà décodées (panier). */
export function parseSampleItems(raw: FormValue | JsonInput): SampleItemInput[] {
  const json = rawText(raw);
  const list = listOf(json === null ? (raw == null ? null : jsonOf(raw)) : decodeJson(json));
  if (!list) return [];
  const seen = new Set<string>();
  const out: SampleItemInput[] = [];
  for (const x of list) {
    const o = objectOf(x);
    if (!o) continue;
    const variantId = text(o.variantId, 120);
    const title = text(o.title, 300);
    if (!/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(variantId) || !title) continue;
    if (seen.has(variantId)) continue;
    seen.add(variantId);
    out.push({
      variantId,
      productId: text(o.productId, 120),
      vendor: text(o.vendor, 150),
      title,
      finish: text(o.finish, 200),
      sku: text(o.sku, 80),
      image: safeImage(o.image),
    });
    if (out.length >= SAMPLE_ITEMS_MAX) break;
  }
  return out;
}

/** Date « à recevoir avant le » (AAAA-MM-JJ), à midi UTC ; null si vide ou passée. */
export function parseNeededBy(raw: FormValue, now = new Date()): Date | null {
  const s = text(raw, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  return d < today ? null : d;
}

export function parseDelivery(raw: FormValue | string): SampleDelivery {
  return raw === "envoi" ? "envoi" : "magasin";
}

/** Échantillons remis depuis plus de 30 jours et pas encore rendus. */
export function isOverdue(
  r: { status: string; readyAt: Date | string | null; sentAt: Date | string | null },
  now = new Date(),
) {
  if (r.status !== "ready" && r.status !== "sent") return false;
  const from = r.status === "sent" ? r.sentAt : r.readyAt;
  if (!from) return false;
  const days = (now.getTime() - new Date(from).getTime()) / 86400000;
  return days > SAMPLE_RETURN_DAYS;
}

/** Numéro lisible d'une demande : « ECH-0042 ». */
export const sampleNumber = (id: number) => `ECH-${String(id).padStart(4, "0")}`;
