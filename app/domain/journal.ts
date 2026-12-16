import { STUDIO_NAME } from "./brand";

export const JOURNAL_DAYS = 30;

export type JournalKind =
  | "account"
  | "quote"
  | "link"
  | "sent"
  | "viewed"
  | "reviewed"
  | "feedback"
  | "accepted"
  | "direct"
  | "signed"
  | "invoiced"
  | "paid"
  | "order";

export type JournalEntry = {
  at: Date;
  kind: JournalKind;
  text: string;
  userId: number | null;
  quoteId: number | null;
};

export const JOURNAL_TONE: Record<JournalKind, "neutral" | "client" | "done"> = {
  account: "neutral",
  quote: "neutral",
  link: "neutral",
  sent: "neutral",
  viewed: "client",
  reviewed: "client",
  feedback: "client",
  accepted: "done",
  direct: "done",
  signed: "done",
  invoiced: "done",
  paid: "done",
  order: "done",
};

type Who = { id: number; name: string } | null;
export type QuoteRow = {
  id: number;
  title: string;
  customer: string;
  createdAt: Date;
  owner: Who;
  shares: {
    createdAt: Date;
    firstViewedAt: Date | null;
    lastViewedAt: Date | null;
    views: number;
    revision: { publishedNumber: number | null };
  }[];
  revisions: { publishedNumber: number | null; sentAt: Date | null }[];
  feedbacks: { createdAt: Date; name: string; message: string }[];
  decisions: {
    direct: boolean;
    clientFirstName: string;
    clientLastName: string;
    acceptedAt: Date;
    gross: number;
    architectName: string | null;
    architectUserId?: number | null;
    architectSignedAt: Date | null;
    invoicedAt: Date | null;
    paidAt: Date | null;
  }[];
  conversion: { orderName: string | null; updatedAt: Date } | null;
};
type AccountRow = { id: number; name: string; createdAt: Date; house: boolean };

const euros = (cents: number) =>
  new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" }).format(cents / 100);

const times = (n: number) => (n === 2 ? "2e fois" : `${n}e fois`);

export function buildJournal(
  quotes: QuoteRow[],
  accounts: AccountRow[],
  since: Date,
  limit = 80,
  userId: number | null = null,
): JournalEntry[] {
  const out: JournalEntry[] = [];
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const add = (e: JournalEntry) => {
    if (e.at >= since && (userId === null || e.userId === userId)) out.push(e);
  };
  for (const a of accounts)
    add({
      at: a.createdAt,
      kind: "account",
      text: `Accès créé pour ${a.name}${a.house ? " (compte Mikado Studio)" : ""}`,
      userId: a.id,
      quoteId: null,
    });
  for (const q of quotes) {
    const who = q.owner?.name ?? "Mikado Deco";
    const of = `« ${q.title} »`;
    const client = q.customer || "le client";
    const base = { userId: q.owner?.id ?? null, quoteId: q.id };
    add({ ...base, at: q.createdAt, kind: "quote", text: `${who} a créé le devis ${of}` });
    for (const r of q.revisions)
      if (r.sentAt)
        add({
          ...base,
          at: r.sentAt,
          kind: "sent",
          text: `${who} a déclaré l'envoi de ${of}${r.publishedNumber ? ` (R${r.publishedNumber})` : ""}`,
        });
    for (const s of q.shares) {
      const rev = s.revision.publishedNumber ? ` (R${s.revision.publishedNumber})` : "";
      add({ ...base, at: s.createdAt, kind: "link", text: `${who} a créé le lien client de ${of}${rev}` });
      if (s.firstViewedAt)
        add({
          ...base,
          at: s.firstViewedAt,
          kind: "viewed",
          text: `Lien de ${of}${rev} ouvert (lecteur non vérifié)`,
        });
      if (
        s.lastViewedAt &&
        s.views > 1 &&
        s.firstViewedAt &&
        s.lastViewedAt.getTime() !== s.firstViewedAt.getTime()
      )
        add({
          ...base,
          at: s.lastViewedAt,
          kind: "reviewed",
          text: `Lien de ${of} rouvert (${times(s.views)}, lecteur non vérifié)`,
        });
    }
    for (const f of q.feedbacks)
      add({
        ...base,
        at: f.createdAt,
        kind: "feedback",
        text: f.message
          ? `${f.name} a envoyé une remarque sur ${of}`
          : `${f.name} a envoyé ses choix sur ${of}`,
      });
    for (const d of q.decisions) {
      const name = `${d.clientFirstName} ${d.clientLastName}`.trim() || client;
      add({
        ...base,
        at: d.acceptedAt,
        kind: d.direct ? "direct" : "accepted",
        text: d.direct
          ? `${who} a commandé ${of} directement (${euros(d.gross)} TVAC)`
          : `${name} a accepté ${of} (${euros(d.gross)} TVAC)`,
      });
      if (d.architectSignedAt && !d.direct) {
        const signer = d.architectUserId ? names.get(d.architectUserId) : null;
        const by = d.architectName === STUDIO_NAME && signer
          ? `${signer} (${STUDIO_NAME})`
          : d.architectName || who;
        add({
          ...base,
          userId: d.architectUserId ?? base.userId,
          at: d.architectSignedAt,
          kind: "signed",
          text: `${by} a contresigné ${of}`,
        });
      }
      if (d.invoicedAt)
        add({ ...base, at: d.invoicedAt, kind: "invoiced", text: `${of} facturé` });
      if (d.paidAt) add({ ...base, at: d.paidAt, kind: "paid", text: `${of} payé` });
    }
    if (q.conversion?.orderName)
      add({
        ...base,
        at: q.conversion.updatedAt,
        kind: "order",
        text: `Commande Shopify ${q.conversion.orderName} pour ${of}`,
      });
  }
  out.sort((a, b) => b.at.getTime() - a.at.getTime());
  return groupCreations(out).slice(0, limit);
}

function groupCreations(entries: JournalEntry[]): JournalEntry[] {
  const day = (d: Date) => d.toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" });
  const out: JournalEntry[] = [];
  let run: JournalEntry[] = [];
  const flush = () => {
    if (run.length > 1) {
      const who = run[0].text.replace(/ a créé le devis .*$/, "");
      out.push({ ...run[0], quoteId: null, text: `${who} a créé ${run.length} devis` });
    } else out.push(...run);
    run = [];
  };
  for (const e of entries) {
    const prev = run[0];
    if (
      e.kind === "quote" &&
      (!prev || (prev.userId === e.userId && day(prev.at) === day(e.at)))
    )
      run.push(e);
    else {
      flush();
      if (e.kind === "quote") run.push(e);
      else out.push(e);
    }
  }
  flush();
  return out;
}

export type LinkState = {
  sentAt: Date;
  views: number;
  lastViewedAt: Date | null;
  revoked: boolean;
};

export function linkState(
  shares: {
    createdAt: Date;
    views: number;
    lastViewedAt: Date | null;
    revokedAt: Date | null;
  }[],
): LinkState | null {
  const last = [...shares].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (!last) return null;
  return {
    sentAt: last.createdAt,
    views: last.views,
    lastViewedAt: last.lastViewedAt,
    revoked: Boolean(last.revokedAt),
  };
}
