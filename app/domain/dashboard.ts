/**
 * Tableau de bord de l'outil pro : classement des devis et délais.
 *
 * Fonctions pures, sans base ni Shopify, pour rester testables. Le service
 * (services/dashboard.server.ts) lit les devis et les délais puis appelle ces
 * fonctions.
 */
import {
  conversionNeedsCheck,
  currentRelease,
  lastReleased,
} from "./quote-status";

/** Étape d'un devis vue de l'architecte. */
export type Stage =
  | "draft"
  | "ready"
  | "sent"
  | "accepted"
  | "ordered"
  | "check";

export type StageInput = {
  status: string;
  version: number;
  conversion?: { status: string; orderStatus?: string | null } | null;
  revisions?: {
    version: number;
    publishedNumber: number | null;
    sentAt: unknown;
    pdfGeneratedAt?: unknown;
  }[];
};

export function stage(q: StageInput): Stage | null {
  if (q.status === "deleted" || q.status === "archived") return null;
  if (conversionNeedsCheck(q.conversion)) return "check";
  if (q.status === "converted") return "ordered";
  if (q.status === "accepted") return "accepted";
  // Même règle que la liste des devis : la version en cours a son PDF. Une
  // modification après l'envoi ramène le devis en préparation (« Modifications
  // en cours ») ; la révision envoyée reste signalée par editingAfterRelease.
  const ready = currentRelease(q);
  if (!ready) return "draft";
  return ready.sentAt ? "sent" : "ready";
}

export function editingAfterRelease(q: StageInput) {
  const last = lastReleased(q.revisions);
  return !!last && last.version !== q.version && !!last.sentAt;
}

/* ------------------------------------------------------------------ */
/* À faire                                                             */
/* ------------------------------------------------------------------ */

/** « aujourd'hui », « hier », « il y a 4 jours ». */
export const ago = (n: number | null) =>
  n === null
    ? ""
    : n <= 0
      ? "aujourd'hui"
      : n === 1
        ? "hier"
        : `il y a ${n} jours`;
/** « 1 jour », « 3 jours » : le nombre et le mot accordé. */
export const plural = (n: number, one: string, many: string) =>
  `${n} ${n > 1 ? many : one}`;

export type Todo<Q> = {
  q: Q;
  text: string;
  tone: "warning" | "critical" | "info" | "success";
  rank: number;
};

/** Ce qu'un devis du tableau de bord dit de lui-même pour la liste « À faire ». */
type TodoQuote = {
  stage: Stage;
  feedbackAt: string | null;
  validity: string | null;
  validityLeft: number | null;
  sentDays: number | null;
  revision: number | null;
  decision: { status: string; direct: boolean; deadline: string } | null;
};

/**
 * Ce qu'il y a à faire, du plus urgent au moins urgent (8 au plus). `day`
 * écrit une date courte dans la langue de l'écran.
 */
export function todos<Q extends TodoQuote>(quotes: Q[], day: (iso: string) => string): Todo<Q>[] {
  const out: Todo<Q>[] = [];
  for (const q of quotes) {
    if (q.feedbackAt)
      out.push({
        q,
        rank: 0,
        tone: "info",
        text: `Le client a envoyé ses choix et remarques le ${day(q.feedbackAt)} : préparez une nouvelle version`,
      });
    if (q.stage === "check")
      out.push({
        q,
        rank: 0,
        tone: "critical",
        text: "Commande à vérifier par Mikado Pro",
      });
    if (q.stage === "sent" && q.validityLeft !== null && q.validityLeft < 0)
      out.push({
        q,
        rank: 1,
        tone: "critical",
        text: `Validité dépassée depuis le ${day(q.validity + "T12:00:00Z")}  : préparez une nouvelle version PDF, valable un mois`,
      });
    else if (
      q.stage === "sent" &&
      q.validityLeft !== null &&
      q.validityLeft <= 7
    )
      out.push({
        q,
        rank: 2,
        tone: "warning",
        text:
          q.validityLeft === 0
            ? "Dernier jour de validité"
            : `Valable encore ${plural(q.validityLeft, "jour", "jours")}`,
      });
    else if (q.stage === "sent" && (q.sentDays ?? 0) >= FOLLOW_UP_DAYS)
      out.push({
        q,
        rank: 3,
        tone: "warning",
        text: `Relancer le client : devis envoyé ${ago(q.sentDays)}`,
      });
    // Constat 34 : la tâche vient de la décision, pas du libellé ni du marquage
    // d'envoi. Contresigné ou facturé : plus rien à signer.
    if (
      q.stage === "accepted" &&
      q.decision?.status === "accepted" &&
      !q.decision.direct
    )
      out.push({
        q,
        rank: 0,
        tone: "success",
        text: `Accepté par le client : à contresigner, objectif le ${day(q.decision.deadline)}`,
      });
    else if (q.stage === "ready")
      out.push({
        q,
        rank: 4,
        tone: "info",
        text: `PDF prêt : envoyez la révision R${q.revision} au client`,
      });
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 8);
}


/* ------------------------------------------------------------------ */
/* Délais                                                              */
/* ------------------------------------------------------------------ */

/**
 * Délai `custom.lead_time` posé par l'importateur : « 7-10 jours ouvrés »,
 * « 6-10 semaines », « 3 semaines » ou « sur demande ». C'est le délai annoncé
 * par la marque jusqu'à la boutique, quand Mikado Deco n'a pas l'article.
 */
export type LeadTime =
  | { kind: "days"; min: number; max: number; text: string }
  | { kind: "onRequest"; text: string };

const FORMAT =
  /^([1-9][0-9]*)(?:\s*[-–]\s*([1-9][0-9]*))?\s+(jours?\s+ouvrés?|jours?|semaines?)$/i;

export function parseLeadTime(raw: string | null | undefined): LeadTime | null {
  const text = (raw || "").trim().replace(/\s+/g, " ");
  if (!text) return null;
  if (/^sur demande$/i.test(text))
    return { kind: "onRequest", text: "sur demande" };
  const m = FORMAT.exec(text);
  if (!m) return null;
  const a = Number(m[1]),
    b = Number(m[2] || m[1]);
  if (a > b) return null;
  const unit = m[3].toLowerCase();
  const factor = unit.startsWith("semaine")
    ? 5
    : unit.includes("ouvr")
      ? 1
      : 5 / 7;
  return {
    kind: "days",
    min: Math.round(a * factor),
    max: Math.round(b * factor),
    text,
  };
}

export function longest(times: (LeadTime | null)[]): LeadTime | null {
  let best: LeadTime | null = null;
  for (const t of times) {
    if (!t) continue;
    if (t.kind === "onRequest") return t;
    if (
      !best ||
      (best.kind === "days" &&
        (t.max > best.max || (t.max === best.max && t.min > best.min)))
    )
      best = t;
  }
  return best;
}

/** Dimanche de Pâques (calcul grégorien de Meeus), en UTC. */
function easter(year: number) {
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    month = Math.floor((h + l - 7 * m + 114) / 31),
    day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}

const ONE_DAY = 86_400_000;

function legalHolidays(year: number) {
  const easterSunday = easter(year);
  const newYearsDay = Date.UTC(year, 0, 1);
  const easterMonday = easterSunday + ONE_DAY;
  const labourDay = Date.UTC(year, 4, 1);
  const ascensionDay = easterSunday + 39 * ONE_DAY;
  const whitMonday = easterSunday + 50 * ONE_DAY;
  const nationalDay = Date.UTC(year, 6, 21);
  const assumptionDay = Date.UTC(year, 7, 15);
  const allSaintsDay = Date.UTC(year, 10, 1);
  const armisticeDay = Date.UTC(year, 10, 11);
  const christmasDay = Date.UTC(year, 11, 25);
  return [
    newYearsDay,
    easterMonday,
    labourDay,
    ascensionDay,
    whitMonday,
    nationalDay,
    assumptionDay,
    allSaintsDay,
    armisticeDay,
    christmasDay,
  ];
}

function yearEndClosure(year: number) {
  return [24, 25, 26, 27, 28, 29, 30, 31].map((d) => Date.UTC(year, 11, d));
}

const closedDayCache = new Map<number, Set<number>>();
function closedDays(year: number) {
  let set = closedDayCache.get(year);
  if (set) return set;
  set = new Set([...legalHolidays(year), ...yearEndClosure(year)]);
  closedDayCache.set(year, set);
  return set;
}

export function isWorkingDay(d: Date) {
  const w = d.getUTCDay();
  return w !== 0 && w !== 6 && !closedDays(d.getUTCFullYear()).has(d.getTime());
}

export function addWorkingDays(from: Date, days: number) {
  const d = new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()),
  );
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isWorkingDay(d)) left--;
  }
  return d;
}

export function arrivalWindow(orderedAt: Date, t: LeadTime | null) {
  if (!t || t.kind !== "days") return null;
  return {
    from: addWorkingDays(orderedAt, t.min),
    to: addWorkingDays(orderedAt, t.max),
  };
}

export type QuoteLeadTime = {
  longest: LeadTime | null;
  missing: number;
  products: number;
};

export function quoteLeadTime(
  variantIds: string[],
  byVariant: Map<string, string | null>,
): QuoteLeadTime {
  const ids = [...new Set(variantIds)];
  const times = ids.map((id) => parseLeadTime(byVariant.get(id)));
  return {
    longest: longest(times),
    missing: times.filter((t) => !t).length,
    products: ids.length,
  };
}

export const FOLLOW_UP_DAYS = 10;

const DAY = 86400000;

export function needsFollowUp(
  st: Stage | null,
  sentAt: Date | null,
  now: Date,
) {
  return st === "sent" && !!sentAt && daysBetween(sentAt, now) >= FOLLOW_UP_DAYS;
}

export function followUpCutoff(now: Date) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
      (FOLLOW_UP_DAYS - 1) * DAY,
  );
}

export function daysBetween(a: Date, b: Date) {
  const day = (d: Date) =>
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((day(b) - day(a)) / DAY);
}

export function validityLeft(validity: string, today: Date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validity)) return null;
  return daysBetween(today, new Date(`${validity}T00:00:00Z`));
}

export function firstName(name: string | null | undefined) {
  const first = (name || "").trim().split(/\s+/)[0] || "";
  return first.includes("@") ? "" : first;
}

export function deliveryLabel(
  fulfillment: string | null | undefined,
  cancelled = false,
) {
  if (cancelled) return "Commande annulée";
  switch (fulfillment) {
    case "FULFILLED":
      return "Livrée";
    case "PARTIALLY_FULFILLED":
      return "Livrée en partie";
    case "IN_PROGRESS":
    case "PENDING_FULFILLMENT":
    case "OPEN":
    case "SCHEDULED":
    case "ON_HOLD":
    case "UNFULFILLED":
      return "En commande";
    default:
      return null;
  }
}

export type ArchitectClass = {
  id: number;
  name: string;
  discountPercent: number;
  thresholdCentsExclVat: number;
};

export type ClassStatus = {
  current: ArchitectClass | null;
  next: ArchitectClass | null;
  remaining: number;
  progress: number;
  volume: number;
  earned: boolean;
  guarantee: { until: string; keep: number; soon: boolean } | null;
  welcome: "open" | "counted" | null;
  welcomeUntil?: string | null;
};

export function sortClasses(classes: ArchitectClass[]) {
  return [...classes].sort(
    (a, b) =>
      a.thresholdCentsExclVat - b.thresholdCentsExclVat || a.discountPercent - b.discountPercent || a.id - b.id,
  );
}

export function classStatus(
  classes: ArchitectClass[],
  assignedId: number | null,
  volume: number,
  peak = volume,
): ClassStatus {
  const sorted = sortClasses(classes);
  const reached = Math.max(volume, peak);
  const earnedIndex = sorted.reduce(
    (best, c, i) => (c.thresholdCentsExclVat <= reached ? i : best),
    -1,
  );
  const assignedIndex = sorted.findIndex((c) => c.id === assignedId);
  const index = Math.max(earnedIndex, assignedIndex);
  const current = index >= 0 ? sorted[index] : null;
  const next =
    sorted
      .slice(index + 1)
      .find(
        (c) => c.discountPercent > (current?.discountPercent ?? -1) && c.thresholdCentsExclVat > reached,
      ) || null;
  const remaining = next ? Math.max(0, next.thresholdCentsExclVat - volume) : 0;
  const progress = next
    ? next.thresholdCentsExclVat
      ? Math.min(1, volume / next.thresholdCentsExclVat)
      : 1
    : 1;
  return {
    current,
    next,
    remaining,
    progress,
    volume,
    earned: index >= 0 && index === earnedIndex && earnedIndex >= assignedIndex,
    guarantee: null,
    welcome: null,
  };
}

export type Accepted = { at: Date; amount: number };

export const WINDOW_MONTHS = 12;
export const WINDOW_DAYS = Math.round((365 * WINDOW_MONTHS) / 12);
export const GUARANTEE_DAYS = WINDOW_DAYS;
export const GUARANTEE_ALERT_DAYS = 60;
export const WELCOME_DAYS = 60;

const days = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

export function rollingVolume(items: Accepted[], at: Date) {
  const since = days(at, -WINDOW_DAYS).getTime();
  return items.reduce(
    (sum, i) =>
      i.at.getTime() > since && i.at.getTime() <= at.getTime()
        ? sum + i.amount
        : sum,
    0,
  );
}

export function loyaltyStatus(
  classes: ArchitectClass[],
  assignedId: number | null,
  accepted: Accepted[],
  createdAt: Date | null,
  now: Date,
): ClassStatus {
  const sorted = [...accepted].sort((a, b) => a.at.getTime() - b.at.getTime());
  const first = sorted[0];
  const welcome =
    !!first &&
    !!createdAt &&
    first.at.getTime() - createdAt.getTime() <= WELCOME_DAYS * DAY &&
    first.at.getTime() >= createdAt.getTime() - DAY;
  const items = sorted.map((i, n) =>
    n === 0 && welcome ? { ...i, amount: i.amount * 2 } : i,
  );
  const volume = rollingVolume(items, now);
  const since = days(now, -GUARANTEE_DAYS).getTime();
  const points = items
    .filter((i) => i.at.getTime() > since && i.at.getTime() <= now.getTime())
    .map((i) => ({ at: i.at, volume: rollingVolume(items, i.at) }));
  const peak = points.reduce((m, p) => Math.max(m, p.volume), volume);
  const status = classStatus(classes, assignedId, volume, peak);
  const c = status.current;
  let guarantee: ClassStatus["guarantee"] = null;
  if (status.earned && c && volume < c.thresholdCentsExclVat) {
    const last = points.filter((p) => p.volume >= c.thresholdCentsExclVat).pop();
    if (last) {
      const until = days(last.at, GUARANTEE_DAYS);
      guarantee = {
        until: until.toISOString().slice(0, 10),
        keep: c.thresholdCentsExclVat - volume,
        soon: daysBetween(now, until) <= GUARANTEE_ALERT_DAYS,
      };
    }
  }
  const open =
    !first &&
    !!createdAt &&
    now.getTime() - createdAt.getTime() <= WELCOME_DAYS * DAY;
  return {
    ...status,
    guarantee,
    welcome: welcome ? "counted" : open ? "open" : null,
    welcomeUntil: open && createdAt ? days(createdAt, WELCOME_DAYS).toISOString().slice(0, 10) : null,
  };
}

export function afterOrder(tier: ClassStatus, amount: number) {
  const counted = tier.welcome === "open" ? amount * 2 : amount;
  const volume = tier.volume + counted;
  const reaches = tier.next && volume >= tier.next.thresholdCentsExclVat ? tier.next : null;
  return {
    counted,
    volume,
    reaches,
    remaining: tier.next && !reaches ? tier.next.thresholdCentsExclVat - volume : 0,
  };
}

export const percent = (n: number) =>
  `${n.toLocaleString("fr-BE", { maximumFractionDigits: 2 })} %`;
