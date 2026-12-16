import { useCatalogueLinks } from "../catalog/QuoteDestination";
import { Link } from "react-router";
import { StatusBadge } from "~/components/StatusBadge";
import {
  BRAND_STEP_LABEL,
  PROJECT_STEP_LABEL,
  brandStep,
  projectProgress,
} from "../../domain/order-status";
import type { BrandOrderView } from "../../domain/orders";
import type { ProjectOrders } from "../../services/orders.server";
import { useT } from "../../i18n/react";
import { orderDay } from "./order-day";
import { BrandControls, DeliveredControl, ReceivedInput } from "./TeamOrderControls";
import { BrandLink } from "../catalog/BrandLink";

// Commandes par marque : l'équipe coche (TeamOrderControls), l'architecte et
// le client lisent ici, traduit (Cyril, 02/12/2026).

export { orderDay };

export function BrandLines({
  brand,
  quoteId,
  editable = false,
}: {
  brand: BrandOrderView;
  quoteId?: number;
  editable?: boolean;
}) {
  const { t } = useT();
  const keepQuote = useCatalogueLinks();
  if (!brand.lines.length)
    return <p className="muted orders-lines">{t("Retirée du devis depuis la commande.")}</p>;
  const receiving = Boolean(editable && quoteId && brand.orderedAt);
  return (
    <ul className={`orders-lines${receiving ? " is-receiving" : ""}`}>
      {brand.lines.map((l) => (
        <li key={l.key}>
          <span className="orders-line-name">
            <span className="orders-qty">{l.qty} ×</span> {l.name}
            {l.sku && <small> · <Link to={keepQuote(`/app/catalogue?marque=${encodeURIComponent(brand.vendor)}&q=${encodeURIComponent(l.sku)}`)}>{l.sku}</Link></small>}
            {!receiving && l.received > 0 && l.received < l.qty && (
              <small className="orders-partial">
                {" · "}
                {t(l.received > 1 ? "{received} reçus sur {qty}" : "{received} reçu sur {qty}", {
                  received: l.received,
                  qty: l.qty,
                })}
                {", "}
                {t(l.qty - l.received > 1 ? "{left} restants" : "{left} restant", {
                  left: l.qty - l.received,
                })}
              </small>
            )}
          </span>
          {receiving && <ReceivedInput quoteId={quoteId!} vendor={brand.vendor} line={l} />}
        </li>
      ))}
    </ul>
  );
}

export function BrandSchedule({ brand }: { brand: BrandOrderView }) {
  const { t, lang } = useT();
  if (!brand.expectedAt && !brand.revisedAt) return null;
  return (
    <p className="orders-schedule muted">
      {brand.expectedAt && t("Arrivée annoncée le {day}", { day: orderDay(lang, brand.expectedAt) })}
      {brand.revisedAt && (
        <>
          {brand.expectedAt ? " · " : ""}
          <strong>{t("révisée au {day}", { day: orderDay(lang, brand.revisedAt) })}</strong>
          {brand.delayCause && ` (${brand.delayCause})`}
        </>
      )}
    </p>
  );
}

/** Suivi d'un projet, dans le devis : par marque, puis la livraison. */
export function ProjectOrdersPanel({
  project,
  editable,
}: {
  project: ProjectOrders;
  editable: boolean;
}) {
  const { t, lang } = useT();
  const p = projectProgress(project.brands, project.deliveredAt);
  return (
    <section className="orders-panel" aria-labelledby="orders-panel-title">
      <div className="orders-panel-head">
        <h2 id="orders-panel-title">{t("Suivi de commande")}</h2>
        <StatusBadge tone={p.step === "delivered" || p.step === "arrived" ? "success" : undefined}>
          {t(PROJECT_STEP_LABEL[p.step])}
        </StatusBadge>
      </div>
      <ul className="orders-brands">
        {project.brands.map((b) => {
          const step = brandStep(b);
          return (
            <li key={b.vendor} className={`is-${step}`}>
              <div className="orders-brand">
                <strong>
                  <BrandLink vendor={b.vendor} />
                </strong>
                <BrandLines brand={b} quoteId={project.quoteId} editable={editable} />
                {!(editable && step === "ordered") && <BrandSchedule brand={b} />}
              </div>
              {editable ? (
                <BrandControls quoteId={project.quoteId} brand={b} />
              ) : (
                <span className={`orders-state${step === "arrived" ? " is-done" : ""}`}>
                  {t(BRAND_STEP_LABEL[step])}
                  {step === "ordered" && b.orderedAt && ` ${t("le {day}", { day: orderDay(lang, b.orderedAt) })}`}
                  {step === "arrived" && b.arrivedAt && ` ${t("le {day}", { day: orderDay(lang, b.arrivedAt) })}`}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="orders-delivery">
        <strong>{t("Livraison au client")}</strong>
        {editable ? (
          <DeliveredControl
            quoteId={project.quoteId}
            deliveredAt={project.deliveredAt}
            missing={project.brands.filter((b) => !b.arrivedAt).map((b) => b.vendor)}
          />
        ) : (
          <span className={`orders-state${project.deliveredAt ? " is-done" : ""}`}>
            {project.deliveredAt
              ? t("Livré le {day}", { day: orderDay(lang, project.deliveredAt) })
              : t("Mikado Pro vous contacte pour fixer la date.")}
          </span>
        )}
      </div>
    </section>
  );
}
