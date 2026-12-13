// Constat 14 : marge privée de l'architecte. Rien sans remise pro connue,
// rien en mode présentation (useProPricing est alors null), jamais au PDF.
import { money, type Line, type QuoteState } from "../../domain/quote";
import { isCataloguePrice } from "../../domain/pro";
import { lineMargin, marginWarning, projectMargin, type Margin } from "../../domain/margin";
import { useProPricing } from "../ProPrice";
import { createContext, useContext } from "react";
import { useT } from "../../i18n/react";

/** Bureau en franchise de TVA : marge calculée TVAC des deux côtés. */
export const FranchiseContext = createContext(false);

function text(m: Pick<Margin, "margin" | "percent">) {
  return `Marge ${money(m.margin)}${m.percent === null ? "" : ` (${String(m.percent).replace(".", ",")} %)`}`;
}

export function LineMargin({ line }: { line: Line }) {
  const pro = useProPricing();
  const franchise = useContext(FranchiseContext);
  if (!pro || pro.discount === null || !isCataloguePrice(line)) return null;
  const m = lineMargin(line, pro.discount, franchise);
  const warn = marginWarning(m, pro.marginAlert ?? null);
  return (
    <small className={`line-margin${warn ? " is-low" : ""}`} title={warn ?? undefined}>
      {text(m)}
      {warn && <span className="visually-hidden"> : {warn}</span>}
    </small>
  );
}

export function ProjectMargin({ state }: { state: QuoteState }) {
  const { t, tx } = useT();
  const pro = useProPricing();
  if (!pro || pro.discount === null) return null;
  const m = projectMargin(state, pro.discount);
  if (m.sale === 0) return null;
  const warn = marginWarning(m, pro.marginAlert ?? null);
  return (
    <div className={`project-margin${warn ? " is-low" : ""}`} role={warn ? "status" : undefined}>
      <div className="sumrow">
        <span>{t("Votre marge sur le catalogue")}</span>
        {/* Le libellé dit déjà « marge » : le montant seul. */}
        <strong>{text(m).replace(/^Marge /, "")}</strong>
      </div>
      {warn && <p className="margin-warning">{warn}</p>}
      {m.outside > 0 && (
        <small className="muted">
          {(m.outside > 1 ? tx("Hors calcul : {outside} lignes sans prix catalogue ({v2}), dont le coût n'est pas connu.", { outside: m.outside, v2: money(m.outsideAmount) }) : tx("Hors calcul : {outside} ligne sans prix catalogue ({v2}), dont le coût n'est pas connu.", { outside: m.outside, v2: money(m.outsideAmount) }))}
        </small>
      )}
      <small className="muted">{t("Privé : jamais dans le PDF ni chez le client.")}</small>
    </div>
  );
}
