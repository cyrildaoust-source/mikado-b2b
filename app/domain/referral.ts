// Parrainage entre architectes (Cyril, 27/11/2026).
//
// Une architecte partage son lien personnel. Le cabinet qui l'ouvre laisse une
// demande d'accès ; Mikado Deco crée l'accès, et le nouveau compte (le
// filleul) reste relié à sa marraine ou son parrain.
//
// Commission : 2 % de la marchandise HTVA facturée au filleul (prix pro, hors
// livraison et prestations), sur chaque devis contresigné pendant les
// 12 mois qui suivent son arrivée. Contresignée ou facturée, elle est « à
// venir » ; elle n'est « acquise » que quand le filleul a payé la facture de
// Mikado Deco (Cyril, 03/12/2026). Un avoir réduit sa base. Les commissions
// acquises passent sur un relevé figé, réglé une seule fois (crédit ou
// versement, au choix de Mikado Deco).

export const REFERRAL_RATE = 2;
export const REFERRAL_MONTHS = 12;

/** Code du lien : 8 caractères sans ambiguïté (ni 0/o, ni 1/l/i). */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function makeReferralCode(random: (n: number) => Uint8Array) {
  return [...random(8)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}
export const isReferralCode = (s: string) => /^[a-z2-9]{8}$/.test(s);

/** Fin de la période de commission d'un filleul. */
export function referralEnd(referredAt: Date) {
  const end = new Date(referredAt);
  end.setMonth(end.getMonth() + REFERRAL_MONTHS);
  return end;
}

export const commissionOf = (cents: number) =>
  Math.round((cents * REFERRAL_RATE) / 100);

/** Une vente du filleul : un devis contresigné (signed) ou facturé (invoiced). */
export type ReferralSale = {
  quoteId: number;
  /** Décision d'acceptation : la clé des relevés. */
  decisionId?: number;
  signedAt: Date;
  status: string;
  /** Marchandise HTVA facturée au filleul, en centimes. */
  merchandise: number;
  /** Facture payée par le filleul, notée par Mikado Deco. */
  paidAt?: Date | null;
  /** Avoirs sur cette marchandise, en centimes HTVA. */
  credited?: number;
};

export type CommissionLine = ReferralSale & {
  /** Base retenue : marchandise moins les avoirs. */
  base: number;
  commission: number;
  /** pending : pas encore payé ; earned : payé ; cancelled : annulé par avoir. */
  state: "pending" | "earned" | "cancelled";
};

/** Ventes qui ouvrent une commission : dans la période, contresignées ou facturées. */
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
        s.merchandise > 0,
    )
    .sort((a, b) => b.signedAt.getTime() - a.signedAt.getTime())
    .map((s) => {
      const base = Math.max(0, s.merchandise - Math.max(0, s.credited ?? 0));
      const state: CommissionLine["state"] =
        base === 0 ? "cancelled" : s.status === "invoiced" && s.paidAt ? "earned" : "pending";
      return { ...s, base, commission: state === "cancelled" ? 0 : commissionOf(base), state };
    });
}

/** Ligne d'un relevé : ce qui reste à relever pour une décision. */
export type StatementLine = {
  decisionId: number;
  quoteId: number;
  filleulId: number;
  merchandise: number;
  commission: number;
};

/**
 * Lignes d'un nouveau relevé. Une commission payée au plus tard à `until`
 * entre pour la différence entre ce qu'elle vaut aujourd'hui et ce que les
 * relevés précédents en ont déjà repris : rien deux fois, et un avoir arrivé
 * après un relevé donne une ligne négative. Une décision déjà relevée qui ne
 * compte plus (avoir total, compte exclu) est reprise pour zéro.
 */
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
        merchandise: counts ? l.base : 0,
        commission: delta,
      });
  }
  return out;
}

/** Numéro de TVA comparable : lettres et chiffres, sans le préfixe BE. */
export function normalizeVat(vat: string | null | undefined) {
  const v = (vat ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return v.replace(/^BE/, "");
}

/** Même numéro de TVA des deux côtés : ce n'est pas un parrainage. */
export const sameVat = (a: string | null | undefined, b: string | null | undefined) => {
  const x = normalizeVat(a);
  return x.length >= 6 && x === normalizeVat(b);
};

/** Étapes du filleul, de la demande à la première commission. */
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
/** Totaux affichés : les avoirs sont déjà retirés de la base. */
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

/** Simulateur : commission sur un an pour n cabinets à tel chiffre annuel HTVA (centimes). */
export const simulate = (cabinets: number, yearly: number) =>
  commissionOf(Math.max(0, cabinets) * Math.max(0, yearly));
