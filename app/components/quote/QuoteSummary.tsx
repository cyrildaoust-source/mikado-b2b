import {
  fiscalTotals,
  franchiseView,
  costBreakdown,
  money,
  type QuoteState,
} from "../../domain/quote";
import { billingMilestones } from "../../domain/billing";
import { proBilling, publicMerchandise } from "../../domain/pro";
import { usePresentation, useProPricing } from "../ProPrice";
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

/**
 * Constat 17 : prix pro et marge réunis une seule fois, hors des lignes.
 * Privé : ni dans le PDF ni sur la page du client, rien en mode présentation.
 */
export function Financier({ state }: { state: QuoteState }) {
  const { t } = useT();
  const pro = useProPricing();
  const presenting = usePresentation();
  if (!pro || presenting) return null;
  const sale = publicMerchandise(state);
  if (sale === 0) return null;
  const privateNote = t("Privé : jamais dans le PDF ni chez le client.");
  return (
    <div className="financier">
      <h3 className="financier-title">
        {t("Financier")}
        <span className="financier-lock" title={privateNote} role="img" aria-label={privateNote}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v7h-9z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            />
          </svg>
        </span>
      </h3>
      <div className="sumrow">
        <span>{t("Produits du catalogue, prix public HTVA")}</span>
        <span>{money(sale)}</span>
      </div>
      <div className="sumrow">
        <span>{t("Votre prix pro HTVA")}</span>
        <strong>
          {pro.discount === null
            ? t("Prix pro à confirmer")
            : money(proBilling(state, pro.discount).merchandisePro)}
        </strong>
      </div>
      <ProjectMargin state={state} />
    </div>
  );
}
