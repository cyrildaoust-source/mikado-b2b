// Espace compte (Cyril, 03/12/2026) : « ce qu'il se passe » sur les devis
// d'un compte, en une seule liste datée. Fonctions pures : le service lit la
// base, ce module trie et rédige.

export type FeedKind =
  | "sent"
  | "viewed"
  | "feedback"
  | "accepted"
  | "signed"
  | "invoiced"
  | "paid"
  | "credited"
  | "credit"
  | "ordered"
  | "arrived"
  | "delivered";

/** Qui a fait le pas : le client, l'architecte ou Mikado Deco. */
export type FeedActor = "client" | "vous" | "mikado";
export const isFeedActor = (v: unknown): v is FeedActor => v === "client" || v === "vous" || v === "mikado";
export const FEED_ACTOR: Record<FeedKind, FeedActor> = {
  sent: "vous",
  viewed: "client",
  feedback: "client",
  accepted: "client",
  signed: "vous",
  invoiced: "mikado",
  paid: "mikado",
  credited: "mikado",
  credit: "mikado",
  ordered: "mikado",
  arrived: "mikado",
  delivered: "mikado",
};

export type FeedEvent = {
  at: string;
  kind: FeedKind;
  quoteId: number;
  quote: string;
  number: string | null;
  text: string;
};

export type FeedQuote = {
  id: number;
  title: string;
  customer: string;
  number: string | null;
  deliveredAt: Date | null;
  revisions: { sentAt: Date | null; publishedNumber: number | null }[];
  shares: { firstViewedAt: Date | null }[];
  feedbacks: { createdAt: Date; name: string }[];
  decisions: {
    acceptedAt: Date;
    /** Commande directe de l'architecte, sans signature du client. */
    direct?: boolean;
    clientFirstName: string;
    clientLastName: string;
    architectSignedAt: Date | null;
    invoicedAt: Date | null;
    /** Constat 60 : règlement, avoir et crédit de parrainage du dossier. */
    paidAt?: Date | null;
    creditedAt?: Date | null;
    creditedMerchandise?: number;
    creditUses?: {
      amount: number;
      createdAt: Date;
      cancelledAt: Date | null;
    }[];
  }[];
  brandOrders: {
    vendor: string;
    orderedAt: Date | null;
    arrivedAt: Date | null;
  }[];
};

const who = (first: string, last: string, fallback: string) =>
  `${first} ${last}`.trim() || fallback;

/** Tous les événements des devis depuis `since`, du plus récent au plus ancien. */
export function feedEvents(quotes: FeedQuote[], since: Date) {
  const out: FeedEvent[] = [];
  for (const q of quotes) {
    const push = (at: Date | null, kind: FeedKind, text: string) => {
      if (at && at >= since)
        out.push({
          at: at.toISOString(),
          kind,
          quoteId: q.id,
          quote: q.title,
          number: q.number,
          text,
        });
    };
    const client = q.customer.trim() || "Le client";
    // Constat 60 : règlement, avoir et crédit, reliés au dossier.
    const settle = (d: FeedQuote["decisions"][number]) => {
      push(d.paidAt ?? null, "paid", "Facture réglée, notée par Mikado Deco");
      if (d.creditedMerchandise)
        push(
          d.creditedAt ?? null,
          "credited",
          `Avoir sur la marchandise : ${euros(d.creditedMerchandise)} HTVA au total`,
        );
      for (const u of d.creditUses ?? []) {
        push(
          u.createdAt,
          "credit",
          `Crédit de parrainage de ${euros(u.amount)} déduit de la facture`,
        );
        push(
          u.cancelledAt,
          "credit",
          `Crédit de parrainage de ${euros(u.amount)} rendu, facture annulée`,
        );
      }
    };
    for (const r of q.revisions)
      push(
        r.sentAt,
        "sent",
        r.publishedNumber
          ? `Version R${r.publishedNumber} envoyée à ${client}`
          : `Devis envoyé à ${client}`,
      );
    // Une seule ouverture par lien : la première.
    for (const s of q.shares)
      push(
        s.firstViewedAt,
        "viewed",
        `Lien de la proposition pour ${client} ouvert (lecteur non vérifié)`,
      );
    for (const f of q.feedbacks)
      push(
        f.createdAt,
        "feedback",
        `${f.name.trim() || client} a envoyé ses choix et remarques`,
      );
    for (const d of q.decisions) {
      if (d.direct) {
        push(
          d.acceptedAt,
          "signed",
          "Commandé directement, transmis à Mikado Pro",
        );
        push(d.invoicedAt, "invoiced", "Facturé par Mikado Deco");
        settle(d);
        continue;
      }
      push(
        d.acceptedAt,
        "accepted",
        `${who(d.clientFirstName, d.clientLastName, client)} a accepté le devis`,
      );
      push(
        d.architectSignedAt,
        "signed",
        "Devis contresigné, transmis à Mikado Pro",
      );
      push(d.invoicedAt, "invoiced", "Facturé par Mikado Deco");
      settle(d);
    }
    for (const b of q.brandOrders) {
      push(b.orderedAt, "ordered", `Commandé chez ${b.vendor}`);
      push(b.arrivedAt, "arrived", `${b.vendor} arrivé chez Mikado Deco`);
    }
    push(q.deliveredAt, "delivered", `Livré à ${client}`);
  }
  // Ordre stable : date, puis dossier, puis type, pour une pagination sans saut.
  out.sort(
    (a, b) =>
      (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) ||
      b.quoteId - a.quoteId ||
      (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) ||
      (a.text < b.text ? -1 : a.text > b.text ? 1 : 0),
  );
  return out;
}

/** Les 30 premiers événements (première page). */
export function accountFeed(
  quotes: FeedQuote[],
  since: Date,
  limit = FEED_PAGE,
) {
  return feedEvents(quotes, since).slice(0, limit);
}

export const FEED_PAGE = 30;

/** Une page du journal, numérotée à partir de 1, avec le total sur la période. */
/** « Voir plus » (14/12/2026) : les `page` premières tranches du journal. */
export function feedPage(events: FeedEvent[], page: number, size = FEED_PAGE) {
  const most = Math.max(1, Math.ceil(events.length / size));
  const pages = Math.min(Math.max(1, Math.floor(page) || 1), most);
  return {
    events: events.slice(0, pages * size),
    total: events.length,
    pages,
    more: events.length > pages * size,
  };
}

const euros = (cents: number) =>
  new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" }).format(
    cents / 100,
  );

/** Événements rangés par jour de Bruxelles, dans l'ordre reçu. */
export function byDay(events: FeedEvent[], tz = "Europe/Brussels") {
  const key = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  const days: { day: string; events: FeedEvent[] }[] = [];
  for (const e of events) {
    const d = key.format(new Date(e.at));
    const last = days[days.length - 1];
    if (last?.day === d) last.events.push(e);
    else days.push({ day: d, events: [e] });
  }
  return days;
}

/** Initiales d'un nom de compte : « Atelier Lune » donne « AL ». */
export function initials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "?";
  return (
    words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)
  ).toUpperCase();
}
