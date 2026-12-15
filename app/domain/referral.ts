export const REFERRAL_RATE = 2;
export const REFERRAL_MONTHS = 12;

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function makeReferralCode(random: (n: number) => Uint8Array) {
  return [...random(8)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}
export const isReferralCode = (s: string) => /^[a-z2-9]{8}$/.test(s);

export function referralEnd(referredAt: Date) {
  const end = new Date(referredAt);
  end.setMonth(end.getMonth() + REFERRAL_MONTHS);
  return end;
}

export const commissionOf = (cents: number) =>
  Math.round((cents * REFERRAL_RATE) / 100);

export type ReferralSale = {
  quoteId: number;
  decisionId?: number;
  signedAt: Date;
  status: string;
  merchandiseCents: number;
  paidAt?: Date | null;
  creditedCents?: number;
};

export type CommissionLine = ReferralSale & {
  base: number;
  commission: number;
  state: "pending" | "earned" | "cancelled";
};

export function commissionLines(
  sales: ReferralSale[],
  referredAt: Date | null,
): CommissionLine[] {
  if (!referredAt) return [];
  const end = referralEnd(referredAt);
  return sales
    .filter(
      (s) =>
        (s.status === "signed" || s.status === "invoiced") &&
        s.signedAt >= referredAt &&
        s.signedAt < end &&
        s.merchandiseCents > 0,
    )
    .sort((a, b) => b.signedAt.getTime() - a.signedAt.getTime())
    .map((s) => {
      const base = Math.max(0, s.merchandiseCents - Math.max(0, s.creditedCents ?? 0));
      const state: CommissionLine["state"] =
        base === 0 ? "cancelled" : s.status === "invoiced" && s.paidAt ? "earned" : "pending";
      return { ...s, base, commission: state === "cancelled" ? 0 : commissionOf(base), state };
    });
}

export type StatementLine = {
  decisionId: number;
  quoteId: number;
  filleulId: number;
  merchandiseCents: number;
  commission: number;
};

export function statementLines(
  lines: (CommissionLine & { filleulId: number })[],
  stated: Map<number, number>,
  until: Date,
): StatementLine[] {
  const out: StatementLine[] = [];
  for (const l of lines) {
    if (l.decisionId === undefined) continue;
    const already = stated.get(l.decisionId) ?? 0;
    const counts = l.state === "earned" && !!l.paidAt && l.paidAt <= until;
    const worth = counts ? l.commission : l.state === "cancelled" ? 0 : already;
    const delta = worth - already;
    if (delta !== 0)
      out.push({
        decisionId: l.decisionId,
        quoteId: l.quoteId,
        filleulId: l.filleulId,
        merchandiseCents: counts ? l.base : 0,
        commission: delta,
      });
  }
  return out;
}

export function normalizeVat(vat: string | null | undefined) {
  const v = (vat ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return v.replace(/^BE/, "");
}

export const sameVat = (a: string | null | undefined, b: string | null | undefined) => {
  const x = normalizeVat(a);
  return x.length >= 6 && x === normalizeVat(b);
};

export const STAGES = [
  { key: "request", label: "Demande reçue" },
  { key: "invited", label: "Accès créé" },
  { key: "active", label: "Compte ouvert" },
  { key: "selling", label: "Premier devis signé" },
] as const;
export type Stage = (typeof STAGES)[number]["key"];

export function stageOf(f: {
  hasAccount: boolean;
  ready: boolean;
  sales: number;
}): Stage {
  if (!f.hasAccount) return "request";
  if (!f.ready) return "invited";
  return f.sales > 0 ? "selling" : "active";
}

export const stageIndex = (s: Stage) => STAGES.findIndex((x) => x.key === s);

export type Totals = { earned: number; pending: number; volume: number };
export function totalsOf(lines: CommissionLine[]): Totals {
  return lines.reduce(
    (t, l) => ({
      earned: t.earned + (l.state === "earned" ? l.commission : 0),
      pending: t.pending + (l.state === "pending" ? l.commission : 0),
      volume: t.volume + l.base,
    }),
    { earned: 0, pending: 0, volume: 0 },
  );
}

export const simulate = (cabinets: number, yearly: number) =>
  commissionOf(Math.max(0, cabinets) * Math.max(0, yearly));
