import { useRouteLoaderData } from "react-router";
import { money } from "../domain/format";
import {
  proPrice,
  viewPrice,
  type PriceView,
  type ProPricing,
} from "../domain/pro";
import { useT } from "../i18n/react";

type AppData =
  | { pro?: ProPricing | null; view?: PriceView; presentation?: boolean }
  | undefined;

export function usePresentation(): boolean {
  const data = useRouteLoaderData("routes/app") as AppData;
  return !!data?.presentation;
}

export function useProPricing(): ProPricing | null {
  const data = useRouteLoaderData("routes/app") as AppData;
  return data?.pro ?? null;
}

export function usePriceView(): PriceView {
  const data = useRouteLoaderData("routes/app") as AppData;
  return data?.view ?? "htva";
}

export function CataloguePrice({
  cents,
  from = false,
  className = "",
}: {
  cents: number;
  from?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const shown = viewPrice(cents, usePriceView(), useProPricing());
  return (
    <span className={`shown-price ${className}`}>
      <span className="shown-price-amount">
        {from ? t("dès ") : ""}
        {money(shown.cents)}
      </span>
      <small className={`shown-price-kind${shown.pending ? " pending" : ""}`}>
        {t(shown.kind)}
      </small>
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
