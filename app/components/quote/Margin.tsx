// Constat 17 (15/12/2026) : marge privée de l'architecte, dans le volet
// « Financier » du devis. Rien sans remise pro connue, rien en mode présentation
// (useProPricing est alors null), jamais au PDF.
import type { QuoteState } from "../../domain/quote";
import { marginWarning, projectMargin } from "../../domain/margin";
import { INTL } from "../../i18n/core";
import { useProPricing } from "../ProPrice";
import { createContext } from "react";
import { useT } from "../../i18n/react";

export const FranchiseContext = createContext(false);

export function ProjectMargin({ state }: { state: QuoteState }) {
  const { t, tx, lang, money } = useT();
  const pro = useProPricing();
  if (!pro || pro.discount === null) return null;
  const m = projectMargin(state, pro.discount);
  if (m.sale === 0) return null;
  const warn = marginWarning(m, pro.marginAlert ?? null);
  return (
    <div className={`project-margin${warn ? " is-low" : ""}`} role={warn ? "status" : undefined}>
      <div className="sumrow">
        <span>{t("Votre marge sur le catalogue")}</span>
        <strong>
          {money(m.margin)}
          {m.percent !== null && ` (${m.percent.toLocaleString(INTL[lang])} %)`}
        </strong>
      </div>
      {warn && <p className="margin-warning">{warn}</p>}
      {m.outside > 0 && (
        <small className="muted">
          {(m.outside > 1 ? tx("Hors calcul : {outside} lignes sans prix catalogue ({v2}).", { outside: m.outside, v2: money(m.outsideAmount) }) : tx("Hors calcul : {outside} ligne sans prix catalogue ({v2}).", { outside: m.outside, v2: money(m.outsideAmount) }))}
        </small>
      )}
    </div>
  );
}
