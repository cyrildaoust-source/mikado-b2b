/**
 * Boîte « Demandes » (audit architecte, constat 18, 15/12/2026) : un seul
 * formulaire pour écrire à Mikado Deco depuis l'outil, une seule page pour
 * relire ses demandes, leur statut et la réponse. Les signalements de
 * livraison et les demandes d'échantillons, gardés dans leurs propres tables,
 * y apparaissent aussi. Fonctions pures, sans base ni réseau.
 */
import { BRAND_NOTE_MAX, cleanBrand } from "./brand-request";
import { MODEL_REQUEST_FORMATS, parseModelRequestFormats } from "./models3d";
import type { FormValue } from "./form-value";
import { isOneOf } from "./one-of";

export const REQUEST_KINDS = [
  { key: "delai", label: "Délai ferme" },
  { key: "prix", label: "Prix ou finition" },
  { key: "models3d", label: "Fichiers 3D" },
  { key: "marque", label: "Marque manquante" },
  { key: "autre", label: "Autre question" },
] as const;

export type RequestKind = (typeof REQUEST_KINDS)[number]["key"];

export const REQUEST_STATUSES = [
  { key: "open", label: "Envoyée" },
  { key: "progress", label: "En cours" },
  { key: "answered", label: "Répondue" },
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number]["key"];

export const REQUEST_TEXT_MAX = 2000;
/** Demandes au plus par compte et par jour ; au-delà, on appelle la boutique. */
export const REQUESTS_PER_DAY = 20;

export const isRequestKind = (k: unknown): k is RequestKind =>
  REQUEST_KINDS.some((x) => x.key === k);
export const requestKindLabel = (k: string) =>
  REQUEST_KINDS.find((x) => x.key === k)?.label ?? "Autre question";
export const requestStatusLabel = (k: string) =>
  REQUEST_STATUSES.find((x) => x.key === k)?.label ?? "Envoyée";

const clean = (v: FormValue, max: number) =>
  String(v ?? "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, max);

const line = (v: FormValue, max: number) => clean(v, max).replace(/\s+/g, " ");

export type RequestInput = {
  kind: RequestKind;
  productId: string;
  product: string;
  quoteId: number | null;
  detail: string;
  message: string;
};

type FormLike = { get(name: string): FormValue; getAll(name: string): FormDataEntryValue[] };

/** Demande lue dans le formulaire commun ; une erreur lisible sinon. */
export function readRequest(form: FormLike): RequestInput | { error: string } {
  const kind = form.get("kind");
  if (!isRequestKind(kind)) return { error: "Choisissez le type de demande." };
  const message = clean(form.get("message"), REQUEST_TEXT_MAX);
  let detail = "";
  if (kind === "models3d") {
    const formats = parseModelRequestFormats(form.getAll("format"));
    if (!formats.length) return { error: "Cochez au moins un format." };
    detail = formats
      .map((f) => MODEL_REQUEST_FORMATS.find((m) => m.id === f)?.label ?? f)
      .join(", ");
  } else if (kind === "marque") {
    detail = cleanBrand(form.get("brand"));
    if (!detail) return { error: "Indiquez le nom de la marque." };
  } else if (message.length < 3) return { error: "Écrivez votre question." };
  const quote = Number(form.get("quote"));
  return {
    kind,
    productId: line(form.get("productId"), 40).replace(/[^\d]/g, ""),
    product: line(form.get("product"), 250),
    quoteId: Number.isSafeInteger(quote) && quote > 0 ? quote : null,
    detail,
    message: kind === "marque" ? message.slice(0, BRAND_NOTE_MAX) : message,
  };
}

/** Réponse de Mikado Pro : statut et mot pour l'architecte. */
export function readAnswer(form: { get(name: string): FormValue }):
  | { status: RequestStatus; answer: string }
  | { error: string } {
  const status = form.get("status");
  if (!isOneOf(REQUEST_STATUSES.map((s) => s.key), status)) return { error: "Statut inconnu." };
  const answer = clean(form.get("answer"), REQUEST_TEXT_MAX);
  if (status === "answered" && !answer) return { error: "Écrivez la réponse." };
  return { status, answer };
}

/** Une ligne de la page Demandes, quelle que soit la table d'origine. */
export type FeedRow = {
  key: string;
  /** request, issue, samples */
  source: "request" | "issue" | "samples";
  id: number;
  kindLabel: string;
  title: string;
  quoteTitle: string;
  message: string;
  /** open, progress, done : un code commun pour l'onglet et la couleur. */
  state: "open" | "progress" | "done";
  statusLabel: string;
  answer: string;
  createdAt: string;
  href: string;
  who: string;
};

type RequestRow = {
  id: number;
  kind: string;
  productId: string;
  product: string;
  quoteId: number | null;
  quoteTitle: string;
  detail: string;
  message: string;
  status: string;
  answer: string;
  createdAt: Date;
  who?: string;
};
type IssueRow = {
  id: number;
  kindLabel: string;
  product: string;
  description: string;
  status: string;
  statusLabel: string;
  response: string;
  createdAt: Date;
  quoteId: number;
  quoteTitle: string;
  who?: string;
};
type SampleRow = {
  id: number;
  number: string;
  status: string;
  statusLabel: string;
  project: string;
  note: string;
  answer: string;
  items: number;
  createdAt: Date;
  who?: string;
};

/** Toutes les demandes, de la plus récente à la plus ancienne. */
export function requestFeed(input: {
  requests: RequestRow[];
  issues: IssueRow[];
  samples: SampleRow[];
}): FeedRow[] {
  const rows: FeedRow[] = [
    ...input.requests.map((r): FeedRow => ({
      key: `r${r.id}`,
      source: "request",
      id: r.id,
      kindLabel: requestKindLabel(r.kind),
      title: [r.kind === "marque" ? r.detail : r.product, r.kind === "models3d" ? r.detail : ""]
        .filter(Boolean)
        .join(" · "),
      quoteTitle: r.quoteTitle,
      message: r.message,
      state: r.status === "answered" ? "done" : r.status === "progress" ? "progress" : "open",
      statusLabel: requestStatusLabel(r.status),
      answer: r.answer,
      createdAt: r.createdAt.toISOString(),
      href: r.productId ? `/app/catalogue/${r.productId}` : r.quoteId ? `/app/quotes/${r.quoteId}` : "",
      who: r.who ?? "",
    })),
    ...input.issues.map((i): FeedRow => ({
      key: `i${i.id}`,
      source: "issue",
      id: i.id,
      kindLabel: i.kindLabel,
      title: i.product,
      quoteTitle: i.quoteTitle,
      message: i.description,
      state: i.status === "resolved" ? "done" : i.status === "progress" ? "progress" : "open",
      statusLabel: i.statusLabel,
      answer: i.response,
      createdAt: i.createdAt.toISOString(),
      href: `/app/quotes/${i.quoteId}#suivi-livraison`,
      who: i.who ?? "",
    })),
    ...input.samples.map((s): FeedRow => ({
      key: `s${s.id}`,
      source: "samples",
      id: s.id,
      kindLabel: "Échantillons",
      title: s.project ? `${s.number} · ${s.project}` : s.number,
      quoteTitle: "",
      message: s.note,
      state: ["returned", "cancelled"].includes(s.status)
        ? "done"
        : s.status === "requested"
          ? "open"
          : "progress",
      statusLabel: s.statusLabel,
      answer: s.answer,
      createdAt: s.createdAt.toISOString(),
      href: `/app/echantillons#${s.number}`,
      who: s.who ?? "",
    })),
  ];
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
