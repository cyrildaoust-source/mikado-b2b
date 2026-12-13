import {
  fiscalTotals,
  franchiseView,
  costBreakdown,
  money,
  type QuoteState,
} from "../../domain/quote";
import { billingMilestones } from "../../domain/billing";
import { proBilling, publicMerchandise } from "../../domain/pro";
import { ProPrice } from "../ProPrice";
import { ProjectMargin } from "./Margin";
import { useT } from "../../i18n/react";
export function QuoteSummary({ state: real }: { state: QuoteState }) {
  const { t, tx } = useT();
  // Bureau en franchise : montants au client TVAC, sans TVA séparée.
  const s = franchiseView(real);
  const f = fiscalTotals(s),
    breakdown = costBreakdown(s),
    schedule = f.complete ? billingMilestones(s) : [];
  return (
    <div className="quote-summary">
      <div className="total-hero">
        <span>{t("Total HTVA")}</span>
        <strong>{money(breakdown.total)}</strong>
      </div>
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
      {/* Vue privée de l'architecte : jamais reprise dans le PDF. */}
      <ProPrice
        always
        cents={publicMerchandise(real)}
              compute={(d) => proBilling(real, d).merchandisePro}
        label={t("Marchandise au prix pro, HTVA :")}
        className="summary-pro"
      />
      <ProjectMargin state={real} />
      {schedule.length > 0 && (
        <div className="payment-summary">
          {schedule.map((stage, index) => (
            <div className="sumrow" key={stage.label}>
              <span>{stage.label}</span>
              {index === 0 ? (
                <strong>{money(stage.amount)}</strong>
              ) : (
                <span>{money(stage.amount)}</span>
              )}
            </div>
          ))}
          <small>{s.vatFranchise ? t("Montants de paiement") : t("Montants de paiement TVAC")}</small>
        </div>
      )}
    </div>
  );
}
