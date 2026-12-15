import { useRouteLoaderData } from "react-router";
import { money } from "../domain/format";
import {
  PRICE_VIEWS,
  proPrice,
  viewPrice,
  type PriceView,
  type ProPricing,
} from "../domain/pro";
import { useT } from "../i18n/react";

type AppLoader = typeof import("../routes/app").loader;

export function usePresentation(): boolean {
  const data = useRouteLoaderData<AppLoader>("routes/app");
  return !!data?.presentation;
}

export function useProPricing(): ProPricing | null {
  const data = useRouteLoaderData<AppLoader>("routes/app");
  return data?.pro ?? null;
}

export function usePriceView(): PriceView {
  const data = useRouteLoaderData<AppLoader>("routes/app");
  return data?.view ?? "htva";
}

export function CataloguePrice({
  cents,
  from = false,
  className = "",
  reserveViews = false,
}: {
  cents: number;
  from?: boolean;
  className?: string;
  reserveViews?: boolean;
}) {
  const { t } = useT();
  const pro = useProPricing();
  const shown = viewPrice(cents, usePriceView(), pro);
  return (
    <span className={`shown-price ${className}`}>
      <span>
        {from ? t("dès ") : ""}
        {money(shown.cents)}
      </span>
      <small className={`shown-price-kind${shown.pending ? " pending" : ""}`}>
        {t(shown.kind)}
      </small>
      {reserveViews && PRICE_VIEWS.map((view) => {
        if (view === "pro" && !pro) return null;
        const price = viewPrice(cents, view, pro);
        if (price.kind === shown.kind) return null;
        // Seul le tarif choisi figure dans la page. Les zéros de même
        // largeur réservent aussi le chiffre ajouté lors du passage en TVAC.
        return (
          <span key={view} aria-hidden="true" className="price-reserve">
            <span>{money(price.cents).replace(/\d/g, "0")}</span>
            <small className="shown-price-kind">{t(price.kind)}</small>
          </span>
        );
      })}
    </span>
  );
}

export function ProPrice({
  cents,
  from = false,
  className = "",
  label = "Pro",
  always = false,
  compute,
}: {
  cents: number;
  from?: boolean;
  className?: string;
  label?: string;
  always?: boolean;
  compute?: (discount: number) => number;
}) {
  const { t } = useT();
  const found = useProPricing();
  const pro = found && always ? { ...found, show: true } : found;
  if (!pro) return null;
  if (!pro.show)
    return (
      <small
        className={`pro-price placeholder ${className}`}
        aria-hidden="true"
      >
        {t(label)} {from ? t("dès ") : ""}
        {money(cents)}
      </small>
    );
  if (pro.discount === null)
    return (
      <small className={`pro-price pending ${className}`}>
        {t("Prix pro à confirmer")}
      </small>
    );
  return (
    <small className={`pro-price ${className}`}>
      {t(label)} {from ? t("dès ") : ""}
      {money(compute ? compute(pro.discount) : proPrice(cents, pro.discount))}
    </small>
  );
}
