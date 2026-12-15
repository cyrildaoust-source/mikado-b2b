import {
  fiscalTotals,
  franchiseView,
  costBreakdown,
  money,
  type QuoteState,
} from "../../domain/quote";
import { billingMilestones } from "../../domain/billing";
import { tidy } from "../../domain/typography";
import { ProjectMargin } from "./Margin";
import { useProPricing } from "../ProPrice";
import { proBilling } from "../../domain/pro";
import { useT } from "../../i18n/react";
export function QuoteSummary({ state: real }: { state: QuoteState }) {
  const { t, tx } = useT();
  const pro = useProPricing();
  // Bureau en franchise : montants au client TVAC, sans TVA séparée.
  const s = franchiseView(real);
  const f = fiscalTotals(s),
    breakdown = costBreakdown(s),
    schedule = f.complete ? billingMilestones(s) : [];
  // Les postes qui font l'écart entre les pièces et le total (livraison,
  // options) restent visibles sans déplier (relecture 4, défaut 4).
  const extras = breakdown.options !== 0 || breakdown.delivery !== 0;
  // Acompte et solde se calculent sur le TVAC (billingMilestones) : la base est dite.
  const base = s.vatFranchise ? "" : ` (${t("TVAC")})`;
  return (
    <div className="quote-summary">
      <div className="total-hero">
        <span>{t("Total HTVA")}</span>
        <strong>{money(breakdown.total)}</strong>
        {f.complete && !s.vatFranchise && (
          <p className="m-0 text-sm text-muted-foreground tabular-nums">
            {t("{montant} TVAC", { montant: money(f.gross) })}
          </p>
        )}
      </div>
      {extras && (
        <>
          <div className="sumrow">
            <span>{t("Produits retenus")}</span>
            <span>{money(breakdown.products)}</span>
          </div>
          {breakdown.options !== 0 && (
            <div className="sumrow">
              <span>{t("Options et prestations incluses")}</span>
              <span>{money(breakdown.options)}</span>
            </div>
          )}
          {breakdown.delivery !== 0 && (
            <div className="sumrow">
              <span>{breakdown.deliveryName}</span>
              <span>{money(breakdown.delivery)}</span>
            </div>
          )}
        </>
      )}
      {/* Un seul total visible, le calcul replié (audit du 14/12/2026, constat 7). */}
      <details className="summary-detail">
        <summary>{t("Détail")}</summary>
      {!extras && (
        <div className="sumrow">
          <span>{t("Produits retenus")}</span>
          <span>{money(breakdown.products)}</span>
        </div>
      )}
      {f.taxLines.map((l) => (
        <div className="sumrow" key={l.rate}>
          <span>{tx("TVA {rate} %", { rate: l.rate })}</span>
          <span>{money(l.amount)}</span>
        </div>
      ))}
      <div className="sumrow total-gross">
        <strong>{s.vatFranchise ? t("Total (TVA non applicable)") : t("Total TVAC")}</strong>
        <strong>{f.complete ? money(f.gross) : t("À vérifier")}</strong>
      </div>
      {/* Prix d'achat de l'architecte chez Mikado Deco, jamais au PDF ni chez
          le client ; il quittait la barre « Total » (relecture du 15/12/2026,
          défaut 17). Rien en mode présentation (pro est alors null). */}
      {pro && (
        <div className="sumrow">
          <span>{t("Prix pro")}</span>
          <span>{pro.discount === null ? t("Prix pro à confirmer") : money(proBilling(real, pro.discount).merchandisePro)}</span>
        </div>
      )}
      </details>
      <ProjectMargin state={real} />
      {schedule.length > 0 && (
        <div className="payment-summary" title={s.vatFranchise ? t("Montants de paiement") : t("Montants de paiement TVAC")}>
          {schedule.map((stage, index) => (
            <div className="sumrow" key={stage.label}>
              <span>
                {/* « 40 % » d'un seul tenant (relecture 7, défaut 10). */}
                {tidy(stage.label)}
                {base}
              </span>
              {index === 0 ? (
                <strong>{money(stage.amount)}</strong>
              ) : (
                <span>{money(stage.amount)}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
