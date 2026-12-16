import {
  fiscalTotals,
  franchiseView,
  costBreakdown,
  type QuoteState,
} from "../../domain/quote";
import { Disclosure } from "../Disclosure";
import { billingMilestones } from "../../domain/billing";
import { proBilling, publicMerchandise } from "../../domain/pro";
import { useProPricing } from "../ProPrice";
import { ProjectMargin } from "./Margin";
import { useT } from "../../i18n/react";
export function QuoteSummary({ state: real }: { state: QuoteState }) {
  const { t, tx, money, lang } = useT();
  const s = franchiseView(real);
  const f = fiscalTotals(s),
    breakdown = costBreakdown(s),
    schedule = f.complete ? billingMilestones(s, lang) : [];
  return (
    <div className="quote-summary">
      <div className="total-hero">
        <span>{t("Total HTVA")}</span>
        <strong>{money(breakdown.total)}</strong>
      </div>
      <Disclosure title={t("Détails")} defaultOpen={!f.complete}>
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
      </Disclosure>
      <div className="sumrow total-gross">
        <strong>{s.vatFranchise ? t("Total (TVA non applicable)") : t("Total TVAC")}</strong>
        <strong>{f.complete ? money(f.gross) : t("À vérifier")}</strong>
      </div>
      {schedule.length > 0 && (
        <Disclosure title={t("Paiement")}>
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
        </Disclosure>
      )}
    </div>
  );
}

/**
 * Constat 17 : prix pro et marge réunis une seule fois, hors des lignes.
 * Privé : ni dans le PDF ni sur la page du client.
 */
export function Financier({ state, compact = false }: { state: QuoteState; compact?: boolean }) {
  const { t, money } = useT();
  const pro = useProPricing();
  if (!pro) return null;
  const sale = publicMerchandise(state);
  if (sale === 0) return null;
  const privateNote = t("Privé : jamais dans le PDF ni chez le client.");
  const title = (
      <span className="financier-title">
        {t("Financier")}
        <span className="financier-lock" title={privateNote} role="img" aria-label={privateNote}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v7h-9z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            />
          </svg>
        </span>
      </span>
  );
  const prices = (
    <>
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
    </>
  );
  return compact ? <Disclosure className="financier" title={title}>{prices}</Disclosure>
    : <div className="financier"><h2>{title}</h2>{prices}</div>;
}
