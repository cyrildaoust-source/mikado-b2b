// Vérification bornée des montants : chaque combinaison d'une grille finie
// passe par les vraies fonctions de app/domain. Une règle cassée arrête la
// commande avec le premier contre-exemple, en centimes.
// node --import tsx verification/devis/montants.check.ts
import { emptyQuote, fiscalTotals, lineSchema, type QuoteState } from "../../app/domain/quote";
import { invoiceBalance } from "../../app/domain/invoice-balance";
import { proDeposit, PRO_SMALL_PROJECT_MAX } from "../../app/domain/pro-deposit";

let checked = 0;
function rule(name: string, ok: boolean, example: () => unknown) {
  checked++;
  if (ok) return;
  console.error(`Règle cassée : ${name}`);
  console.error(JSON.stringify(example(), null, 2));
  process.exit(1);
}

// 1. Devis du client (fiscalTotals) : lignes du catalogue au prix TVAC de la
// boutique (exactGross) ou saisies HTVA, taux belges, remises, acompte.
const SHOP_PRICES = [1, 99, 5000, 4133, 124999]; // centimes TVAC
const RATES = [6, 21];
const QTYS = [1, 2, 3];
const DISCOUNTS = [0, 7, 33, 100];
const DEPOSITS = [null, 0, 30, 40, 100];

const catalogueLine = (id: string, gross: number, rate: number, qty: number, discount: number, exact: boolean) =>
  lineSchema.parse({
    id,
    name: id,
    qty,
    discount,
    vatRate: rate,
    sourcePrice: gross,
    sourceIncludesTax: true,
    sourceVatRate: rate,
    price: Math.round(gross / (1 + rate / 100)),
    exactGross: exact,
  });

function quote(lines: ReturnType<typeof catalogueLine>[], depositPercent: number | null): QuoteState {
  return {
    ...emptyQuote(),
    depositPercent,
    groups: lines.map((l, i) => ({
      id: `g${i}`,
      section: "Salon",
      sectionId: "s",
      selected: l.id,
      syncQty: true,
      items: [l],
    })),
  };
}

const singles = SHOP_PRICES.flatMap((gross) =>
  RATES.flatMap((rate) =>
    QTYS.flatMap((qty) =>
      DISCOUNTS.flatMap((discount) =>
        [true, false].map((exact) => ({ gross, rate, qty, discount, exact })),
      ),
    ),
  ),
);
for (const a of singles)
  for (const b of singles.filter((_, i) => i % 7 === 0))
    for (const dep of DEPOSITS) {
      const lines = [
        catalogueLine("a", a.gross, a.rate, a.qty, a.discount, a.exact),
        catalogueLine("b", b.gross, b.rate, b.qty, b.discount, b.exact),
      ];
      const f = fiscalTotals(quote(lines, dep));
      const ex = () => ({ a, b, depositPercent: dep, totals: f });
      rule("TVAC = HTVA + TVA de chaque taux", f.gross === f.net + f.taxLines.reduce((n, t) => n + t.amount, 0), ex);
      rule("acompte + solde = TVAC", f.deposit === null || f.deposit + f.balance! === f.gross, ex);
      rule("acompte entre 0 et le TVAC", f.deposit === null || (f.deposit >= 0 && f.deposit <= f.gross), ex);
      // Constat du 27/11/2026 : deux chaises à 50 € font 100,00 € TVAC, le
      // total de Shopify pour les mêmes lignes.
      const shop = [a, b].every((x) => x.exact)
        ? [a, b].reduce((n, x) => n + Math.round((x.gross * x.qty * (100 - x.discount)) / 100), 0)
        : null;
      rule("prix de la boutique : TVAC du devis = total Shopify", shop === null || f.gross === shop, ex);
    }

// 2. Facture de Mikado Deco à l'architecte (invoiceBalance) : marchandise au
// prix pro, livraison en %, avoirs, crédit de parrainage, acompte pro.
const MERCH = [1, 999, 100000, PRO_SMALL_PROJECT_MAX - 1, PRO_SMALL_PROJECT_MAX, 2_500_001];
const DELIVERY = [0, 5, 7];
for (const merch of MERCH)
  for (const pct of DELIVERY) {
    const net = merch + Math.round((merch * pct) / 100);
    const credits = [0, 1, Math.floor(merch / 3), merch - 1, merch].filter((c) => c >= 0 && c <= merch);
    const referrals = [0, 1, Math.floor(net / 2), net, net + 500];
    for (const credited of credits)
      for (const referralCredit of referrals)
        for (const deposit of [null, proDeposit(net, PRO_SMALL_PROJECT_MAX)]) {
          const b = invoiceBalance({ net, merchandisePro: merch, credited, referralCredit, deposit });
          const ex = () => ({ merch, deliveryPercent: pct, net, credited, referralCredit, deposit, balance: b });
          rule("avoirs + parrainage + dû = montant facturé", b.creditNotes + b.referral + b.due === net, ex);
          rule("rien de négatif à payer", b.due >= 0 && b.afterDeposit >= 0 && b.creditNotes >= 0 && b.referral >= 0, ex);
          rule("acompte plafonné au dû", b.deposit === null || (b.deposit >= 0 && b.deposit <= b.due), ex);
          rule("avoir sur toute la marchandise : plus rien dû", credited !== merch || b.due === 0, ex);
        }
  }

console.log(`Montants : ${checked} contrôles, aucune règle cassée.`);
